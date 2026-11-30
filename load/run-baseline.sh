#!/usr/bin/env bash
# 기준 부하 측정을 돌린다. 동시 연습 수마다 k6를 한 번씩 돌리고, 그동안 어디가 먼저 막히는지 볼 근거를 함께 남긴다.
#   - 컨테이너의 CPU와 메모리 (docker stats)
#   - 커넥션 풀: 쓰는 중인 연결 수와 연결을 기다리는 스레드 수 (백엔드의 /actuator/metrics)
#   - MySQL: 행 잠금을 기다린 횟수와 시간, 실행 중인 스레드 수 (SHOW GLOBAL STATUS)
#
#   load/run-baseline.sh                              # 동시 연습 5, 10, 20, 40개를 2분씩
#   VUS_LIST="1" DURATION=30s load/run-baseline.sh    # 스크립트가 도는지만 확인
#   VUS_LIST="5 10 20" RUNS=5 THINK_SECONDS=10 POLL_SECONDS=3.7 load/run-baseline.sh   # 기준 측정(조건마다 5번)
#   TARGET=k3d VUS_LIST="5 10 20" RUNS=5 THINK_SECONDS=10 POLL_SECONDS=3.7 load/run-baseline.sh   # 쿠버네티스(k3d)에서
#
# 먼저 서버를 띄운다. 동시 연습 상한(기본 5)은 측정하는 동안 풀어 둔다:
#   export BOOKING_MAX_ACTIVE_PERFORMANCES=1000 && docker compose up -d --build
# (export하지 않고 scripts/check-compose.sh를 이어 부르면 서버가 기본값 5로 다시 뜬다. 2026-11-26 한 번 겪음)
set -euo pipefail
cd "$(dirname "$0")/.."

VUS_LIST=${VUS_LIST:-"5 10 20 40"}
DURATION=${DURATION:-2m}
# 입장 뒤 좌석을 누르기 전에 쉬는 초(사람처럼). 0이면 곧바로 누른다.
THINK_SECONDS=${THINK_SECONDS:-0}
# 좌석 화면의 자동 갱신 간격(초). 0이면 끈다.
POLL_SECONDS=${POLL_SECONDS:-0}
# 같은 조건을 되풀이하는 횟수. 한 번 잰 값은 편차가 커서(같은 조건에서 p99 2.7초와 16.0초) 기준으로 쓰지 않는다.
RUNS=${RUNS:-1}
# PROBE=1이면 연습 하나를 예매하지 않는 "재는 회차"로 써서 좌석이 모두 잡힌 시각과 매진 시각을 잰다(load/baseline.js).
# 어디에 뜬 서버를 재나. compose(기본) 또는 k3d. k3d는 먼저 띄운다:
#   BOOKING_MAX_ACTIVE_PERFORMANCES=1000 k8s/up.sh 1x2cpu
TARGET=${TARGET:-compose}
# 돌릴 k6 스크립트. 연습 시작 줄 한계 실험은 practice-queue.js(그때 VUS_LIST는 대기자 수, 서버는 상한 5로 띄운다)
SCRIPT=${SCRIPT:-baseline.js}
if [[ "$TARGET" == "k3d" ]]; then
  BASE_URL=${BASE_URL:-http://host.docker.internal:8090}
else
  BASE_URL=${BASE_URL:-http://host.docker.internal:8080}
fi
NAME=${NAME:-$(date +%Y-%m-%d)-raw}
OUT=load/results/$NAME
mkdir -p "$OUT"

kube() {
  kubectl --context k3d-fcp -n first-come "$@"
}

backend_pods() {
  kube get pods -l app=backend --field-selector=status.phase=Running -o jsonpath='{.items[*].metadata.name}'
}

# 지표 하나의 값. compose는 localhost:8080, k3d는 쿠버네티스 API의 파드 프록시로 그 파드에 직접 묻는다
# (Ingress로 물으면 어느 파드의 값인지 알 수 없다). 둘째 인자는 파드 이름(k3d만).
metric() {
  if [[ "$TARGET" == "k3d" ]]; then
    kube get --raw "/api/v1/namespaces/first-come/pods/$2:8080/proxy/actuator/metrics/$1" 2>/dev/null
  else
    curl -s -m 2 "localhost:8080/actuator/metrics/$1"
  fi | grep -o '"value":[0-9.E+-]*' | head -1 | cut -d: -f2
}

# 풀 시간 초과 건수. 백엔드가 여러 대면 합친다.
pool_timeouts() {
  if [[ "$TARGET" == "k3d" ]]; then
    total=0
    for pod in $(backend_pods); do
      total=$(echo "$total + $(metric hikaricp.connections.timeout "$pod")" | bc)
    done
    echo "$total"
  else
    metric hikaricp.connections.timeout
  fi
}

mysql_status() {
  query="SHOW GLOBAL STATUS WHERE Variable_name IN ('Innodb_row_lock_waits', 'Innodb_row_lock_time', 'Innodb_deadlocks', 'Threads_running', 'Threads_connected')"
  if [[ "$TARGET" == "k3d" ]]; then
    kube exec mysql-0 -- mysql -uroot -proot -N -e "$query" 2>/dev/null
  else
    docker compose exec -T mysql mysql -uroot -proot -N -e "$query" 2>/dev/null
  fi | tr '\t' '=' | tr '\n' ' '
}

# k3d: 파드의 cgroup 값을 그대로 찍는다. CPU는 누적 값이라 요약 스크립트가 앞뒤 표본의 차이로 구한다.
# nr_throttled는 CPU 상한에 걸려 멈춘 횟수다. at은 파드 안에서 읽은 시각(나노초)이다.
cgroup() {
  kube exec "$1" -- sh -c 'echo $(cat /sys/fs/cgroup/cpu.stat) mem $(cat /sys/fs/cgroup/memory.current) at $(date +%s%N)' 2>/dev/null
}

sample() {
  while true; do
    now=$(date +%H:%M:%S)
    if [[ "$TARGET" == "k3d" ]]; then
      for pod in $(kube get pods --field-selector=status.phase=Running -o jsonpath='{.items[*].metadata.name}'); do
        echo "$now cgroup $pod $(cgroup "$pod")"
      done
      for pod in $(backend_pods); do
        echo "$now pool pod=$pod active=$(metric hikaricp.connections.active "$pod") pending=$(metric hikaricp.connections.pending "$pod") max=$(metric hikaricp.connections.max "$pod")"
      done
    else
      docker stats --no-stream --format '{{.Name}} cpu={{.CPUPerc}} mem={{.MemUsage}}' | sed "s/^/$now /"
      echo "$now pool active=$(metric hikaricp.connections.active) pending=$(metric hikaricp.connections.pending) max=$(metric hikaricp.connections.max)"
    fi
    echo "$now mysql $(mysql_status)"
    sleep 5
  done
}

for vus in $VUS_LIST; do
 for run in $(seq 1 "$RUNS"); do
  label="$vus-think$THINK_SECONDS-poll$POLL_SECONDS-run$run"
  # 단계마다 앞서 돌릴 명령(예: 연습 시작 줄 실험에서 앞 단계의 줄과 회차를 비우기)
  [[ -n "${BEFORE_RUN:-}" ]] && eval "$BEFORE_RUN"
  echo "== 동시 연습 ${vus}개, 입장 뒤 쉬는 시간 ${THINK_SECONDS}초, 자동 갱신 ${POLL_SECONDS}초, ${run}번째"
  echo "시작 mysql $(mysql_status)" > "$OUT/samples-$label.txt"
  echo "시작 pool timeout=$(pool_timeouts)" >> "$OUT/samples-$label.txt"
  sample >> "$OUT/samples-$label.txt" &
  sample_pid=$!
  docker run --rm -i -v "$PWD/load:/load" -e BASE_URL="$BASE_URL" -e VUS="$vus" -e DURATION="$DURATION" -e THINK_SECONDS="$THINK_SECONDS" -e POLL_SECONDS="$POLL_SECONDS" -e JOIN_SECONDS="${JOIN_SECONDS:-60}" -e PROBE="${PROBE:-0}" -e PROBE_MAX="${PROBE_MAX:-5m}" -e DIFFICULTY="${DIFFICULTY:-HARD}" -e SUMMARY_PATH="/load/results/$NAME/summary-$label.json" \
    grafana/k6 run --quiet "/load/$SCRIPT" | tee "$OUT/summary-$label.txt"
  kill "$sample_pid" 2>/dev/null || true
  wait "$sample_pid" 2>/dev/null || true
  echo "끝 mysql $(mysql_status)" >> "$OUT/samples-$label.txt"
  echo "끝 pool timeout=$(pool_timeouts)" >> "$OUT/samples-$label.txt"
  # 다음 단계 전에 남은 회차가 끝나기를 기다린다.
  sleep 20
 done
done
echo "결과: $OUT"
