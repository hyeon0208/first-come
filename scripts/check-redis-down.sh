#!/usr/bin/env bash
# 연습 시작 줄을 Redis로 둘 때, Redis가 내려가면 무슨 일이 일어나는지 실제로 내려 확인한다(spec 6장).
#   기대: 진행 중인 연습은 계속된다(좌석·회차는 MySQL). 줄 서기·순번 조회는 503. Redis가 돌아오면 다시 된다(줄은 비어 있다).
# 먼저 띄운다: PRACTICE_QUEUE_STORE=redis BOOKING_MAX_ACTIVE_PERFORMANCES=1 docker compose up -d --build
set -euo pipefail
cd "$(dirname "$0")/.."

BASE=${BASE:-http://localhost:8080/api/v1}
JAR=$(mktemp -d)
trap 'rm -rf "$JAR"; docker compose start redis >/dev/null 2>&1 || true' EXIT

fail() {
  echo "실패: $1" >&2
  exit 1
}

user() {
  curl -s -o /dev/null -w '%{http_code}' -c "$JAR/$1" -H 'Content-Type: application/json' -d "{\"nickname\":\"$1\"}" "$BASE/users"
}

start() {
  curl -s -o /dev/null -w '%{http_code}' -b "$JAR/$1" -H 'Content-Type: application/json' -d '{"showId":1,"difficulty":"EASY"}' "$BASE/performances"
}

[[ "$(user 점유)" == 201 && "$(user 대기)" == 201 && "$(user 늦게)" == 201 ]] || fail "사용자를 만들지 못함"
[[ "$(start 점유)" == 201 ]] || fail "첫 연습이 만들어지지 않음(상한 1로 띄웠나?)"
[[ "$(start 대기)" == 202 ]] || fail "둘째 사용자가 줄에 서지 않음"
echo "준비: 점유가 연습 중, 대기가 줄 1번"

docker compose stop redis >/dev/null
echo "Redis를 내림"

code=$(curl -s -o /dev/null -w '%{http_code}' -b "$JAR/점유" "$BASE/performances/current")
[[ "$code" == 200 ]] || fail "진행 중인 연습 조회가 $code"
echo "진행 중인 연습: 200 (계속된다)"

code=$(curl -s -o /dev/null -w '%{http_code}' -b "$JAR/대기" "$BASE/practice-queue/me")
[[ "$code" == 503 ]] || fail "순번 조회가 503이 아니라 $code"
echo "순번 조회: 503"

code=$(start 늦게)
[[ "$code" == 503 ]] || fail "새 줄 서기가 503이 아니라 $code"
echo "새 연습 시작(줄 서기): 503"

health=$(curl -s -m 2 localhost:8080/actuator/health)
[[ "$health" == *'"status":"UP"'* ]] || fail "서버 헬스가 UP이 아님: $health"
echo "서버 헬스: UP (파드가 빠지지 않는다)"

docker compose start redis >/dev/null
for _ in $(seq 1 20); do
  [[ "$(curl -s -o /dev/null -w '%{http_code}' -b "$JAR/대기" "$BASE/practice-queue/me")" == 200 ]] && break
  sleep 1
done
body=$(curl -s -b "$JAR/대기" "$BASE/practice-queue/me")
[[ "$body" == *'"status":"NONE"'* ]] || fail "Redis가 돌아온 뒤 줄 상태가 예상과 다름: $body"
echo "Redis를 올림: 순번 조회 200, 줄은 비어 있음(디스크에 남기지 않음). 대기는 다시 줄을 서야 한다"
[[ "$(start 대기)" == 202 ]] || fail "Redis가 돌아온 뒤 줄 서기가 되지 않음"
echo "다시 줄 서기: 202"
echo "통과"
