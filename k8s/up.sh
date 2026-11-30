#!/usr/bin/env bash
# k3d 클러스터에 한 조건을 띄운다. 사용: k8s/up.sh [조건]   (기본 1x2cpu, 조건은 k8s/overlays의 폴더 이름)
# 띄운 뒤 주소: http://localhost:8090 (화면), http://localhost:8090/api, /actuator (백엔드)
# 이미지를 다시 만들지 않으려면: SKIP_BUILD=1 k8s/up.sh
# 측정할 때 동시 연습 상한을 풀려면: BOOKING_MAX_ACTIVE_PERFORMANCES=1000 k8s/up.sh
# 연습 시작 줄을 Redis로: PRACTICE_QUEUE_STORE=redis k8s/up.sh
# 스키마(V1__init.sql)를 고친 뒤에는 DB를 지우고 띄운다: RESET_DB=1 k8s/up.sh
# 지우기: k3d cluster delete fcp
set -euo pipefail
cd "$(dirname "$0")/.."

CONDITION=${1:-1x2cpu}
CLUSTER=fcp
IMAGES="first-come-practice-backend:latest first-come-practice-payment-mock:latest first-come-practice-frontend:latest"

[[ -d "k8s/overlays/$CONDITION" ]] || { echo "실패: k8s/overlays/$CONDITION 이 없다" >&2; exit 1; }

if ! k3d cluster list "$CLUSTER" >/dev/null 2>&1; then
  # 호스트 8090 → 클러스터 입구(Traefik) 80. compose의 8080·3000과 겹치지 않게 다른 포트를 쓴다.
  k3d cluster create "$CLUSTER" -p "8090:80@loadbalancer" --wait
fi

[[ "${SKIP_BUILD:-}" == "1" ]] || docker compose build backend payment-mock frontend
# shellcheck disable=SC2086
k3d image import $IMAGES -c "$CLUSTER"

if [[ "${RESET_DB:-}" == "1" ]]; then
  # StatefulSet을 지워도 디스크(PVC)는 남는다. 둘 다 지워야 MySQL이 빈 디스크로 뜬다.
  kubectl --context "k3d-$CLUSTER" -n first-come delete statefulset mysql --ignore-not-found
  kubectl --context "k3d-$CLUSTER" -n first-come delete pvc data-mysql-0 --ignore-not-found
fi

kubectl --context "k3d-$CLUSTER" apply -k "k8s/overlays/$CONDITION"
if [[ -n "${BOOKING_MAX_ACTIVE_PERFORMANCES:-}" ]]; then
  kubectl --context "k3d-$CLUSTER" -n first-come set env deployment/backend "BOOKING_MAX_ACTIVE_PERFORMANCES=$BOOKING_MAX_ACTIVE_PERFORMANCES"
fi
if [[ -n "${PRACTICE_QUEUE_STORE:-}" ]]; then
  kubectl --context "k3d-$CLUSTER" -n first-come set env deployment/backend "PRACTICE_QUEUE_STORE=$PRACTICE_QUEUE_STORE"
fi
# 같은 태그(latest)로 이미지를 바꿔 넣으면 파드가 스스로 바뀌지 않으므로 다시 띄운다.
kubectl --context "k3d-$CLUSTER" -n first-come rollout restart deployment/backend deployment/payment-mock deployment/frontend
for target in statefulset/mysql deployment/redis deployment/payment-mock deployment/backend deployment/frontend; do
  kubectl --context "k3d-$CLUSTER" -n first-come rollout status "$target" --timeout=300s
done

# 내려가는 중인 옛 파드가 사라지고, 입구(Traefik)가 새 파드를 알 때까지 기다린다.
# 바로 재면 옛 파드가 표본에 섞이거나 502가 난다(2026-11-27 겪음).
health=""
for _ in $(seq 1 60); do
  pods=$(kubectl --context "k3d-$CLUSTER" -n first-come get pods -l app=backend --no-headers | wc -l | tr -d ' ')
  want=$(kubectl --context "k3d-$CLUSTER" -n first-come get deployment backend -o jsonpath='{.spec.replicas}')
  health=$(curl -s -m 2 localhost:8090/actuator/health || true)
  [[ "$pods" == "$want" && "$health" == *'"status":"UP"'* ]] && break
  sleep 2
done
[[ "$health" == *'"status":"UP"'* ]] || { echo "실패: 백엔드 헬스가 UP이 아니다: $health" >&2; exit 1; }
echo "준비됨: 백엔드 파드 ${pods}개, 헬스 UP"
