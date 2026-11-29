// 기준 부하 측정: 동시에 진행되는 연습 수를 올려 가며 처리량, 응답 시간, 먼저 막히는 곳을 본다.
// 가상 사용자 한 명이 연습 한 번을 처음부터 끝까지 한다:
//   닉네임 → 연습 시작(어려움) → 오픈까지 대기 → 입장 → 좌석 상태 → 좌석 누르기(거절되면 다른 좌석) → 선택 완료 → 가격 확인 → 금액 → 결제
// 어려움 난이도라 연습마다 가상 경쟁자 1,000명이 서버 안에서 함께 움직인다. 부하의 대부분은 그쪽에서 나온다.
// 읽을 때 주의: 연습마다 처음 10초(오픈 대기)에는 가상 경쟁자가 움직이지 않고, 사용자가 예매에 성공하면 그 연습의 가상 경쟁자는 멈춘다.
// 그래서 같은 순간에 실제로 겹치는 부하는 "동시 연습 N개"보다 낮다.
//
// 실행은 load/run-baseline.sh 가 한다(동시 연습 수마다 한 번씩).
import { check, sleep } from 'k6'
import http from 'k6/http'
import { Counter, Trend } from 'k6/metrics'

const BASE = __ENV.BASE_URL || 'http://host.docker.internal:8080'
const API = `${BASE}/api/v1`
const VUS = Number(__ENV.VUS || 1)
const DURATION = __ENV.DURATION || '2m'
const DIFFICULTY = __ENV.DIFFICULTY || 'HARD'
// 입장한 뒤 좌석을 누르기 전에 쉬는 초. 0이면 기계처럼 곧바로 누른다.
// 사람은 좌석을 고르는 데 시간이 걸리고, 그동안 그 회차의 가상 경쟁자가 모두 움직인다.
const THINK_SECONDS = Number(__ENV.THINK_SECONDS || 0)
// 좌석 화면의 자동 갱신 간격(규칙 18, 약 3.7초). 0이면 자동 갱신 없이 쉬고 난 뒤 한 번만 받는다(2026-11-25 기준 측정과 같다).
// 켜면 들어오자마자 받고, 쉬는 동안 이 간격마다 다시 받은 뒤, 쉬고 나서 한 번 더 받는다(누를 좌석은 그 마지막 응답으로 고른다).
const POLL_SECONDS = Number(__ENV.POLL_SECONDS || 0)
// 1이면 연습 하나를 "재는 회차"로 쓴다. 예매하지 않고 좌석 상태만 보며 그 회차의 좌석이 모두 잡힌 시각과 매진된 시각을 잰다.
// 동시 연습 수는 그대로다(예매하는 가상 사용자가 하나 줄어든다). 매진은 측정 시간보다 늦을 수 있어 재는 회차만 PROBE_MAX까지 더 돈다.
const PROBE = __ENV.PROBE === '1'
const PROBE_MAX = __ENV.PROBE_MAX || '5m'
const PROBE_POLL_SECONDS = 0.5
// PROBE_MAX(초 또는 분, 예: 150s, 5m)보다 20초 일찍 그만둔다(오픈 대기 10초와 정리할 여유).
const PROBE_GIVE_UP_SECONDS = (PROBE_MAX.endsWith('m') ? parseFloat(PROBE_MAX) * 60 : parseFloat(PROBE_MAX)) - 20
const WANTED_SEATS = 2
const MAX_PRESSES = 12

const REQUEST_NAMES = [
  'POST /users',
  'POST /performances',
  'POST /booking/enter',
  'GET /booking/queue',
  'GET /booking/seats',
  'POST /booking/seats/{id}/preselect',
  'POST /booking/hold',
  'POST /booking/prices/validate',
  'GET /reservations/quote',
  'POST /reservations',
  'GET /records',
]

export const options = {
  scenarios: Object.assign(
    PROBE && VUS === 1 ? {} : { practice: { executor: 'constant-vus', vus: PROBE ? VUS - 1 : VUS, duration: DURATION, gracefulStop: '40s', exec: 'practice' } },
    PROBE ? { probe: { executor: 'per-vu-iterations', vus: 1, iterations: 1, maxDuration: PROBE_MAX, exec: 'probe' } } : {},
  ),
  summaryTrendStats: ['avg', 'med', 'p(95)', 'p(99)', 'max'],
  // 요청 종류별 응답 시간을 요약에 따로 내려고 둔다(늘 통과하는 조건이다).
  thresholds: Object.fromEntries(REQUEST_NAMES.map((name) => [`http_req_duration{name:${name}}`, ['max>=0']])),
}

// 연습이 끝난 방식별 횟수
const outcomes = {
  success: new Counter('practice_success'),
  soldOut: new Counter('practice_sold_out'),
  full: new Counter('practice_rejected_full'),
  // 들어가 보니 선택 가능한 좌석이 없었거나 누른 좌석이 모두 거절됐다(좌석이 모두 잡힘). 실패가 아니다.
  allTaken: new Counter('practice_all_taken'),
  failed: new Counter('practice_failed'),
}
// 재는 회차에서 오픈 뒤 좌석이 모두 잡히기까지, 매진(모든 좌석 판매)되기까지 걸린 초
const allTakenSeconds = new Trend('all_taken_seconds')
const soldOutSeconds = new Trend('sold_out_seconds')
const seatRejected = new Counter('seat_rejected')
// 연습 한 번에서 좌석을 누르기 시작해 결제가 끝날 때까지
const bookingDuration = new Trend('booking_duration', true)

function json(response) {
  try {
    return response.json()
  } catch (_) {
    return null
  }
}

function post(path, body, headers, name) {
  return http.post(`${API}${path}`, body === null ? null : JSON.stringify(body), {
    headers: Object.assign({ 'Content-Type': 'application/json' }, headers),
    tags: { name },
  })
}

function get(path, headers, name) {
  return http.get(`${API}${path}`, { headers, tags: { name } })
}

// 서버가 준 두 시각(시간대 표기 없음)의 차이(초)
function secondsBetween(from, to) {
  return (Date.parse(`${to.slice(0, 23)}Z`) - Date.parse(`${from.slice(0, 23)}Z`)) / 1000
}

export function setup() {
  const seatMap = json(http.get(`${API}/shows/1/seat-map`))
  if (!seatMap) throw new Error(`서버에 닿지 못했다: ${API}`)
  return { gradeBySeatId: Object.fromEntries(seatMap.seats.map((seat) => [seat.seatId, seat.grade])) }
}

// 닉네임 → 연습 시작 → 오픈까지 대기 → 줄 서기 → 입장. 입장하면 회차 헤더를, 아니면 null을 돌려준다(결과는 여기서 센다).
function enterPractice(nickname) {
  // 가상 사용자마다, 연습마다 새 닉네임으로 시작한다(쿠키는 k6가 가상 사용자별로 들고 있다).
  http.cookieJar().clear(BASE)
  const user = post('/users', { nickname }, {}, 'POST /users')
  if (!check(user, { '닉네임 등록 201': (r) => r.status === 201 })) return fail()

  const created = post('/performances', { showId: 1, difficulty: DIFFICULTY }, {}, 'POST /performances')
  if (created.status === 503) {
    outcomes.full.add(1)
    sleep(1)
    return null
  }
  if (!check(created, { '연습 시작 201': (r) => r.status === 201 })) return fail()
  const performance = json(created)
  const run = { 'X-Practice-Run': String(performance.id) }

  // 예매 오픈 시각까지 기다린다.
  const untilOpen = Math.max(0, secondsBetween(performance.serverNow, performance.openAt))
  const openedAt = Date.now() + untilOpen * 1000
  sleep(untilOpen + 0.1)
  const entered = post('/booking/enter', null, run, 'POST /booking/enter')
  if (!check(entered, { '줄 서기 200': (r) => r.status === 200 })) return abandon()
  // 회차 안 대기열: 대기순서가 0이 될 때까지 화면처럼 1초마다 묻는다. 그사이 매진되면 409 SOLD_OUT이다.
  let queue = json(entered)
  while (queue.status !== 'ENTERED') {
    sleep(1)
    const polled = get('/booking/queue', run, 'GET /booking/queue')
    if (polled.status === 409 && json(polled)?.code === 'SOLD_OUT') return soldOut()
    if (polled.status !== 200) return abandon()
    queue = json(polled)
  }
  return { run, openedAt }
}

export function practice(data) {
  const entered = enterPractice(`부하${__VU}`)
  if (!entered) return
  const run = entered.run

  if (POLL_SECONDS > 0) {
    get('/booking/seats', run, 'GET /booking/seats')
    let waited = 0
    while (THINK_SECONDS - waited >= POLL_SECONDS) {
      sleep(POLL_SECONDS)
      waited += POLL_SECONDS
      get('/booking/seats', run, 'GET /booking/seats')
    }
    sleep(THINK_SECONDS - waited)
  } else {
    sleep(THINK_SECONDS)
  }
  const startedAt = Date.now()
  const statuses = json(get('/booking/seats', run, 'GET /booking/seats'))
  if (!statuses) return abandon()
  if (statuses.soldOut) return soldOut()

  // 선택 가능으로 보이는 좌석을 무작위로 누른다. 가상 경쟁자가 먼저 잡았으면 서버가 거절한다.
  const taken = new Set(statuses.unavailableSeatIds)
  const candidates = Object.keys(data.gradeBySeatId)
    .map(Number)
    .filter((seatId) => !taken.has(seatId))
  const mine = []
  for (let press = 0; press < MAX_PRESSES && mine.length < WANTED_SEATS && candidates.length > 0; press++) {
    const seatId = candidates.splice(Math.floor(Math.random() * candidates.length), 1)[0]
    const pressed = post(`/booking/seats/${seatId}/preselect`, null, run, 'POST /booking/seats/{id}/preselect')
    if (pressed.status === 200) {
      mine.push(seatId)
    } else if (pressed.status === 409) {
      seatRejected.add(1)
      if (json(pressed)?.code === 'SOLD_OUT') return soldOut()
    } else {
      return abandon()
    }
  }
  if (mine.length === 0) return allTaken()

  const held = post('/booking/hold', null, run, 'POST /booking/hold')
  if (!check(held, { '선택 완료 200': (r) => r.status === 200 && json(r).unselectableSeatIds.length === 0 })) return abandon()

  const quantities = {}
  for (const seatId of mine) quantities[data.gradeBySeatId[seatId]] = (quantities[data.gradeBySeatId[seatId]] || 0) + 1
  const priced = post(
    '/booking/prices/validate',
    { quantities: Object.keys(quantities).map((grade) => ({ grade, quantity: quantities[grade] })) },
    run,
    'POST /booking/prices/validate',
  )
  if (!check(priced, { '가격 확인 204': (r) => r.status === 204 })) return abandon()
  get('/reservations/quote', run, 'GET /reservations/quote')

  // 모의 결제 서버가 1~3초 뒤 승인한다.
  const reserved = post('/reservations', null, Object.assign({ 'Idempotency-Key': `${__VU}-${__ITER}` }, run), 'POST /reservations')
  if (!check(reserved, { '결제와 확정 201': (r) => r.status === 201 })) return abandon()
  bookingDuration.add(Date.now() - startedAt)
  outcomes.success.add(1)
  get('/records', {}, 'GET /records')
}

// 재는 회차: 입장한 뒤 좌석 상태만 본다. 좌석이 모두 잡히기 전에는 0.5초마다, 그 뒤 매진까지는 화면처럼 3.7초마다 받는다.
// 시각은 오픈부터 이 스크립트의 시계로 잰다(연습 시작 응답의 서버 시각과 오픈 시각의 차이로 오픈 순간을 잡는다).
export function probe(data) {
  const entered = enterPractice('재는회차')
  if (!entered) return
  const run = entered.run
  const sinceOpen = () => (Date.now() - entered.openedAt) / 1000
  const total = Object.keys(data.gradeBySeatId).length
  let isAllTaken = false
  for (;;) {
    const response = get('/booking/seats', run, 'GET /booking/seats')
    const statuses = json(response)
    if (response.status === 409 && statuses?.code === 'SOLD_OUT') {
      soldOutSeconds.add(sinceOpen())
      return
    }
    if (response.status !== 200) return abandon()
    if (statuses.soldOut) {
      soldOutSeconds.add(sinceOpen())
      return
    }
    if (!isAllTaken && statuses.unavailableSeatIds.length >= total) {
      isAllTaken = true
      allTakenSeconds.add(sinceOpen())
    }
    // 재는 시간이 다 되면 회차를 중단으로 끝낸다. 그대로 두면 가상 경쟁자가 다음 측정까지 남아 부하를 더한다.
    if (sinceOpen() > PROBE_GIVE_UP_SECONDS) {
      post('/performances/current/abandon', null, {}, 'POST /performances/current/abandon')
      return
    }
    sleep(isAllTaken ? 3.7 : PROBE_POLL_SECONDS)
  }
}

function allTaken() {
  outcomes.allTaken.add(1)
  post('/performances/current/abandon', null, {}, 'POST /performances/current/abandon')
}

function soldOut() {
  outcomes.soldOut.add(1)
}

function fail() {
  outcomes.failed.add(1)
  sleep(1)
}

// 중간에 실패하면 회차를 중단으로 끝내 자리를 비운다.
function abandon() {
  outcomes.failed.add(1)
  post('/performances/current/abandon', null, {}, 'POST /performances/current/abandon')
}

export function handleSummary(data) {
  const out = __ENV.SUMMARY_PATH
  const result = { stdout: summaryText(data) }
  if (out) result[out] = JSON.stringify(data, null, 1)
  return result
}

function summaryText(data) {
  const metric = (name) => data.metrics[name]
  const count = (name) => (metric(name) ? metric(name).values.count : 0)
  const lines = [`동시 연습 ${VUS}개, ${DURATION}, 난이도 ${DIFFICULTY}, 입장 뒤 쉬는 시간 ${THINK_SECONDS}초, 자동 갱신 ${POLL_SECONDS > 0 ? `${POLL_SECONDS}초` : '없음'}`]
  lines.push(`연습 결과: 성공 ${count('practice_success')}, 좌석이 모두 잡힘 ${count('practice_all_taken')}, 매진 ${count('practice_sold_out')}, 자리 없음 ${count('practice_rejected_full')}, 실패 ${count('practice_failed')}`)
  lines.push(`요청: ${count('http_reqs')}건 (${metric('http_reqs').values.rate.toFixed(1)}건/초), 실패율 ${(metric('http_req_failed').values.rate * 100).toFixed(2)}%`)
  const duration = metric('http_req_duration').values
  lines.push(`응답 시간(ms): 중간 ${duration.med.toFixed(0)}, p95 ${duration['p(95)'].toFixed(0)}, p99 ${duration['p(99)'].toFixed(0)}, 최대 ${duration.max.toFixed(0)}`)
  lines.push('요청별 응답 시간(ms): 중간 / p95 / p99 / 최대')
  for (const name of REQUEST_NAMES) {
    const values = metric(`http_req_duration{name:${name}}`)?.values
    if (values) lines.push(`  ${name.padEnd(36)} ${values.med.toFixed(0)} / ${values['p(95)'].toFixed(0)} / ${values['p(99)'].toFixed(0)} / ${values.max.toFixed(0)}`)
  }
  const booking = metric('booking_duration')?.values
  if (booking) lines.push(`좌석 누르기부터 결제까지(ms): 중간 ${booking.med.toFixed(0)}, p95 ${booking['p(95)'].toFixed(0)}`)
  if (PROBE) {
    const seconds = (name) => (metric(name) ? `${metric(name).values.max.toFixed(1)}초` : '못 잼')
    lines.push(`재는 회차: 좌석이 모두 잡힘 ${seconds('all_taken_seconds')}, 매진 ${seconds('sold_out_seconds')}`)
  }
  lines.push(`좌석 거절(가상 경쟁자가 먼저 잡음): ${count('seat_rejected')}건`)
  return lines.join('\n') + '\n'
}
