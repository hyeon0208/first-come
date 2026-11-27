#!/usr/bin/env bash
# 결제 응답 대기(5초)가 실제 결제 클라이언트에 걸리는지 compose로 띄운 실제 서버에서 확인한다(followup B5).
# 모의 결제 서버를 "승인하고 응답하지 않음"으로 바꾼 뒤 사용자 한 명이 결제까지 간다. 기대:
#   1. 결제 요청이 약 5초 뒤 502 PAYMENT_UNAVAILABLE로 끝난다(모의 결제 서버는 30초를 붙잡는다).
#   2. 응답을 받지 못한 결제는 승인됐을 수 있으므로 백엔드가 그 예매 번호로 취소를 보낸다.
# 먼저 서버를 띄운다: scripts/check-compose.sh. 끝나면 고장 주입을 끄고 모의 결제 서버를 원래대로 다시 띄운다.
set -euo pipefail
cd "$(dirname "$0")/.."

API=localhost:8080/api/v1
PAY=localhost:8081
JAR=$(mktemp)

fail() {
  echo "실패: $1" >&2
  exit 1
}

restore() {
  curl -s -m 2 -X PUT "$PAY/test/faults" -H 'Content-Type: application/json' -d '{"mode":"NONE","delayMs":0}' >/dev/null || true
  curl -s -m 5 -b "$JAR" -X POST "$API/performances/current/abandon" >/dev/null || true
  rm -f "$JAR"
  if ! PAYMENT_FAULT_INJECTION=false docker compose up -d payment-mock >/dev/null 2>&1 \
    || [[ "$(docker compose exec -T payment-mock printenv PAYMENTMOCK_FAULTINJECTION_ENABLED 2>/dev/null)" != "false" ]]; then
    echo "경고: 모의 결제 서버의 고장 주입을 끄지 못했다. 직접 다시 띄운다: docker compose up -d payment-mock" >&2
    exit 1
  fi
}
trap restore EXIT

json() { python3 -c "import json,sys; d=json.load(sys.stdin); print($1)"; }

wait_for() {
  for _ in $(seq 1 60); do
    curl -s -m 2 -o /dev/null "$1" && return 0
    sleep 1
  done
  fail "$1 에 닿지 않는다"
}

echo "모의 결제 서버를 고장 주입을 켠 채 다시 띄운다"
PAYMENT_FAULT_INJECTION=true docker compose up -d payment-mock >/dev/null 2>&1
wait_for "$PAY/test/faults"
for _ in $(seq 1 30); do
  code=$(curl -s -o /dev/null -w '%{http_code}' -m 2 -X PUT "$PAY/test/faults" -H 'Content-Type: application/json' -d '{"mode":"NO_RESPONSE","delayMs":0}' || true)
  [[ "$code" == "200" ]] && break
  sleep 1
done
[[ "$code" == "200" ]] || fail "무응답을 주입하지 못했다(HTTP $code)"

echo "사용자가 좌석을 선점하고 결제 직전까지 간다"
curl -s -f -c "$JAR" -X POST "$API/users" -H 'Content-Type: application/json' -d '{"nickname":"응답대기확인"}' >/dev/null || fail "닉네임 등록"
created=$(curl -s -f -b "$JAR" -X POST "$API/performances" -H 'Content-Type: application/json' -d '{"showId":1,"difficulty":"EASY"}') || fail "연습 시작"
run=$(echo "$created" | json "d['id']")
wait_seconds=$(echo "$created" | json "max(0, (__import__('datetime').datetime.fromisoformat(d['openAt'][:23]) - __import__('datetime').datetime.fromisoformat(d['serverNow'][:23])).total_seconds())")
sleep "$(python3 -c "print($wait_seconds + 0.3)")"
H="X-Practice-Run: $run"
curl -s -f -b "$JAR" -H "$H" -X POST "$API/booking/enter" >/dev/null || fail "입장"
seat=$(curl -s -f -b "$JAR" -H "$H" "$API/booking/seats" | json "next(i for i in range(1, 1009) if i not in set(d['unavailableSeatIds']))")
grade=$(curl -s -f "$API/shows/1/seat-map" | json "next(s['grade'] for s in d['seats'] if s['seatId'] == $seat)")
curl -s -f -b "$JAR" -H "$H" -X POST "$API/booking/seats/$seat/preselect" >/dev/null || fail "가선점"
curl -s -f -b "$JAR" -H "$H" -X POST "$API/booking/hold" >/dev/null || fail "선택 완료"
curl -s -f -b "$JAR" -H "$H" -X POST "$API/booking/prices/validate" -H 'Content-Type: application/json' -d "{\"quantities\":[{\"grade\":\"$grade\",\"quantity\":1}]}" >/dev/null || fail "가격 확인"

echo "결제를 보낸다(모의 결제 서버는 승인하고 30초 동안 응답하지 않는다)"
since=$(date -u +%Y-%m-%dT%H:%M:%SZ)
started=$(python3 -c 'import time; print(time.time())')
body=$(curl -s -m 40 -b "$JAR" -H "$H" -H "Idempotency-Key: timeout-check-$run" -X POST "$API/reservations" -w '\n%{http_code}')
elapsed=$(python3 -c "import time; print(round(time.time() - $started, 1))")
status=$(echo "$body" | tail -1)
code=$(echo "$body" | sed '$d' | json "d.get('code')")
echo "응답: HTTP $status $code, ${elapsed}초"
[[ "$status" == "502" && "$code" == "PAYMENT_UNAVAILABLE" ]] || fail "502 PAYMENT_UNAVAILABLE이 아니다"
python3 -c "import sys; sys.exit(0 if 4.5 <= $elapsed <= 9 else 1)" || fail "응답 시간이 약 5초가 아니다(${elapsed}초). 응답 대기 설정이 걸리지 않았다"

# 백엔드가 응답을 포기한 뒤 보낸 취소가 모의 결제 서버에 닿았는지 본다(승인된 결제였으므로 cancelled=true).
cancelled=""
for _ in $(seq 1 10); do
  cancelled=$(docker compose logs payment-mock --since "$since" 2>/dev/null | grep -c "결제 취소 orderId=.* cancelled=true" || true)
  [[ "$cancelled" -ge 1 ]] && break
  sleep 1
done
[[ "$cancelled" -ge 1 ]] || fail "모의 결제 서버에 취소가 들어오지 않았다"
echo "통과: 결제 응답 대기 5초가 걸리고, 응답을 받지 못한 결제를 취소했다"
