#!/usr/bin/env bash
# 백엔드 2대(k3d)에서 파드 하나가 내려가도 다른 파드의 회차는 계속되는지 확인한다(plan-1 4-5, ADR 0008).
#   1. 두 파드가 회차를 2개 이상씩 맡을 때까지 연습을 시작한다.
#   2. 갑자기 멈춤: 한 파드의 java 프로세스를 얼린다(SIGSTOP). 살아 있다는 표시가 끊기므로 다른 파드의 정리 작업이
#      그 파드의 회차만 중단으로 끝내야 한다. 얼린 파드는 liveness 검사가 실패해 다시 뜬다.
#   3. 정상 종료: 다른 파드를 kubectl delete pod로 내린다. 내려가는 파드가 스스로 자기 회차를 끝내야 한다.
#   4. 롤링 배포: rollout restart 동안 0.2초마다 요청을 보내 실패 수를 센다.
# 먼저 띄운다: BOOKING_MAX_ACTIVE_PERFORMANCES=1000 k8s/up.sh 2x1cpu
set -euo pipefail
cd "$(dirname "$0")/.."

API=${API:-http://localhost:8090/api/v1}
NODE=k3d-fcp-server-0
WORK=$(mktemp -d)
FROZEN=""
# 도중에 실패해도 얼린 프로세스를 풀어 둔다.
trap 'rm -rf "$WORK"; [[ -n "$FROZEN" ]] && docker exec "$NODE" kill -CONT "$FROZEN" 2>/dev/null; true' EXIT

kube() { kubectl --context k3d-fcp -n first-come "$@"; }
sql() { kube exec mysql-0 -- mysql -uroot -proot -N -e "$1" firstcome 2>/dev/null; }
fail() { echo "실패: $*" >&2; exit 1; }

backend_pods() { kube get pods -l app=backend --field-selector=status.phase=Running -o jsonpath='{.items[*].metadata.name}'; }

# 닉네임을 등록하고 연습을 시작한다. 쿠키는 연습마다 따로 둔다. 닉네임은 10자까지다.
start_practice() {
  local jar="$WORK/cookie-$1"
  curl -sf -c "$jar" -b "$jar" -H 'Content-Type: application/json' -d "{\"nickname\":\"장애$1\"}" "$API/users" >/dev/null
  # 입구가 요청을 나누는 순서에 회차가 한 파드로 몰리지 않게, 가끔 요청을 하나 더 끼운다.
  if (( RANDOM % 2 == 0 )); then curl -sf "$API/shows" >/dev/null; fi
  curl -sf -c "$jar" -b "$jar" -H 'Content-Type: application/json' -d '{"showId":1,"difficulty":"EASY"}' "$API/performances" \
    | grep -o '"id":[0-9]*' | head -1 | cut -d: -f2
}

owned_by() { sql "SELECT id FROM performances WHERE owner_server = '$1' AND id IN ($IDS) ORDER BY id" | tr '\n' ' '; }
results_of() { sql "SELECT IFNULL(result, 'ACTIVE') FROM performances WHERE id IN ($1) ORDER BY id" | sort | uniq -c | tr '\n' ' ' | tr -s ' '; }
csv() { echo "$1" | xargs | tr ' ' ','; }

# 그 회차들이 모두 끝날 때까지 기다리고 걸린 초를 돌려준다. 시간을 넘기면 -1.
wait_ended() {
  local ids=$1 limit=$2 started=$SECONDS
  while (( SECONDS - started < limit )); do
    [[ "$(sql "SELECT COUNT(*) FROM performances WHERE id IN ($ids) AND status = 'ACTIVE'")" == "0" ]] && { echo $(( SECONDS - started )); return; }
    sleep 1
  done
  echo -1
}

# 파드의 java 프로세스 번호(노드에서 본 번호). 노드에서 보내야 컨테이너 안의 1번 프로세스에 신호가 닿는다.
node_pid() {
  local pod_id container_id
  pod_id=$(docker exec "$NODE" crictl pods --name "$1" -q | head -1)
  container_id=$(docker exec "$NODE" crictl ps --pod "$pod_id" --name backend -q | head -1)
  docker exec "$NODE" crictl inspect -o go-template --template '{{.info.pid}}' "$container_id"
}

read -r -a PODS <<< "$(backend_pods)"
(( ${#PODS[@]} == 2 )) || fail "백엔드 파드가 2개가 아니다: ${PODS[*]:-없음}. 먼저 k8s/up.sh 2x1cpu"
A=${PODS[0]}
B=${PODS[1]}

echo "== 1. 두 파드가 회차를 2개 이상씩 맡을 때까지 연습 시작"
ids=()
for i in $(seq 1 16); do
  ids+=("$(start_practice "f$i")")
  IDS=$(csv "${ids[*]}")
  A_IDS=$(csv "$(owned_by "$A")")
  B_IDS=$(csv "$(owned_by "$B")")
  [[ "$A_IDS" == *,* && "$B_IDS" == *,* ]] && break
done
echo "   $A 맡음: ${A_IDS:-없음} / $B 맡음: ${B_IDS:-없음}"
[[ -n "$A_IDS" && -n "$B_IDS" ]] || fail "회차가 한 파드에만 몰렸다"

echo "== 2. 갑자기 멈춤: $A 를 얼린다"
pid=$(node_pid "$A")
[[ "$pid" =~ ^[0-9]+$ ]] && (( pid > 1 )) || fail "$A 의 프로세스 번호를 찾지 못했다: ${pid:-없음}"
docker exec "$NODE" kill -STOP "$pid"
FROZEN=$pid
took=$(wait_ended "$A_IDS" 60)
echo "   $A 의 회차: $(results_of "$A_IDS")(${took}초) / $B 의 회차: $(results_of "$B_IDS")"
(( took >= 0 )) || fail "얼린 파드의 회차가 60초 안에 끝나지 않았다"
[[ "$(results_of "$A_IDS")" == *ABANDONED* && "$(results_of "$A_IDS")" != *ACTIVE* ]] || fail "얼린 파드의 회차가 중단으로 끝나지 않았다"
[[ "$(results_of "$B_IDS")" != *ABANDONED* ]] || fail "다른 파드의 회차까지 끝났다"
logs=$(kube logs "$B" --since=2m)
if [[ "$logs" == *"소식이 끊긴 서버가 맡은 회차를 중단으로 끝냄"* ]]; then echo "   끝낸 곳: $B 의 정리 작업(소식 끊김)"
else echo "   끝낸 곳: $B 의 정리 작업 기록이 없다(다시 뜬 $A 가 끝냈을 수 있다)"; fi
docker exec "$NODE" kill -CONT "$pid" 2>/dev/null || true
FROZEN=""

echo "== 3. 정상 종료: $B 를 내린다"
kube delete pod "$B" --wait=false >/dev/null
took=$(wait_ended "$B_IDS" 40)
echo "   $B 의 회차: $(results_of "$B_IDS")(${took}초)"
(( took >= 0 )) || fail "내린 파드의 회차가 40초 안에 끝나지 않았다"
[[ "$(results_of "$B_IDS")" == *ABANDONED* && "$(results_of "$B_IDS")" != *ACTIVE* ]] || fail "내린 파드의 회차가 중단으로 끝나지 않았다"
kube rollout status deployment/backend --timeout=300s >/dev/null

echo "== 4. 롤링 배포 중 요청 실패 수"
ids=()
for i in 1 2 3 4; do ids+=("$(start_practice "r$i")"); done
ROLL_IDS=$(csv "${ids[*]}")
ok=0
bad=0
kube rollout restart deployment/backend >/dev/null
started=$SECONDS
while true; do
  code=$(curl -s -o /dev/null -m 3 -w '%{http_code}' "$API/shows" || true)
  if [[ "$code" == "200" ]]; then ok=$((ok + 1)); else bad=$((bad + 1)); fi
  if (( SECONDS - started > 10 )) && kube rollout status deployment/backend --timeout=1s >/dev/null 2>&1; then break; fi
  (( SECONDS - started < 400 )) || fail "롤링 배포가 400초 안에 끝나지 않았다"
  sleep 0.2
done
took=$(wait_ended "$ROLL_IDS" 40)
echo "   요청 ${ok}건 성공, ${bad}건 실패($(( SECONDS - started ))초 동안) / 배포 전 회차: $(results_of "$ROLL_IDS")"
(( took >= 0 )) || fail "배포 전 파드의 회차가 끝나지 않았다"
# 배포가 끝났다고 나온 직후에는 입구가 아직 새 파드를 모를 수 있어 몇 번 다시 시도한다.
for attempt in 1 2 3 4 5; do
  [[ -n "$(start_practice "z$attempt" 2>/dev/null || true)" ]] && break
  (( attempt < 5 )) || fail "배포 뒤 새 연습을 시작하지 못했다"
  sleep 2
done

echo "통과: 멈추거나 내린 파드의 회차만 중단으로 끝나고, 다른 파드의 회차는 계속됐다"
