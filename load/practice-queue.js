// 연습 시작 줄의 한계 실험(plan-3 5단계). 연습 자리를 모두 채운 뒤 대기자 WAITERS명을 줄에 세우고, 모두 3초마다 순번을 묻게 한다.
// 화면과 같은 일이다(design L8: 3초 조회가 곧 살아 있다는 신호). 순번 조회는 내 앞 인원을 세므로 줄이 길수록 한 번이 무거워진다.
//
// 대기자 1만 명을 k6 가상 사용자 1만 개로 띄우면 이 컴퓨터의 메모리가 모자라다. 그래서 가상 사용자 하나가 대기자 여럿의 세션을 들고
// 차례로 묻는다(가상 사용자 MAX_VUS개 이하). 대기자 한 명이 묻는 간격은 3초 그대로라 서버가 받는 초당 요청 수는 1만 명일 때와 같다.
//
//   load/run-baseline.sh 로 돌린다: SCRIPT=practice-queue.js VUS_LIST="1000 5000 10000" RUNS=3 POLL_SECONDS=3 load/run-baseline.sh
//   (여기서 VUS는 대기자 수다. 서버는 동시 연습 상한 5로 띄운다. 상한을 풀면 줄이 생기지 않는다)
import { check, sleep } from 'k6'
import exec from 'k6/execution'
import http from 'k6/http'
import { Counter, Trend } from 'k6/metrics'

const BASE_URL = `${__ENV.BASE_URL}/api/v1`
const WAITERS = Number(__ENV.VUS || 1000)
const MAX_VUS = Number(__ENV.MAX_VUS || 500)
const POLL_SECONDS = Number(__ENV.POLL_SECONDS || 3)
// 줄 서기가 끝나기를 기다리는 시간과, 그 뒤 모두가 순번을 묻는 시간.
// 줄 선 뒤 90초 동안 묻지 않으면 서버가 떠난 것으로 보고 뺀다(practice-queue.silent-after). 그래서 60초를 넘기지 않는다.
const JOIN_SECONDS = Math.min(Number(__ENV.JOIN_SECONDS || 60), 60)
const POLL_DURATION_SECONDS = Number(__ENV.POLL_DURATION_SECONDS || 120)
const SLOTS = Number(__ENV.SLOTS || 5)
const VUS = Math.min(WAITERS, MAX_VUS)

// 실패: 줄 서기가 202가 아니거나, 순번 조회가 실패했거나, 대기가 아닌 상태가 나옴(정리 작업이 뺐다는 뜻)
const failed = new Counter('practice_failed')
const joined = new Counter('queue_joined')
const lateStart = new Counter('queue_poll_late_start')
const joinDuration = new Trend('queue_join_duration', true)
// 줄 서기 실패를 응답 코드별로(0은 응답을 받지 못함: 연결 실패·시간 초과)
const joinFailedByStatus = new Counter('queue_join_failed')

export const options = {
  scenarios: {
    occupy: { executor: 'per-vu-iterations', vus: 1, iterations: 1, exec: 'occupy' },
    waiters: {
      executor: 'per-vu-iterations',
      vus: VUS,
      iterations: 1,
      startTime: '5s',
      maxDuration: `${JOIN_SECONDS + POLL_DURATION_SECONDS + 30}s`,
      exec: 'waiter',
    },
  },
  summaryTrendStats: ['med', 'p(95)', 'p(99)', 'max'],
  // 요청 이름별 응답 시간을 요약에 남기려면 그 이름의 기준이 있어야 한다(판정에는 쓰지 않는다).
  thresholds: Object.fromEntries(
    ['GET /practice-queue/me', 'POST /performances', 'POST /users']
      .map((name) => [`http_req_duration{name:${name}}`, ['max>=0']])
      .concat(['0', '500', '502', '503', '504'].map((code) => [`queue_join_failed{status:${code}}`, ['count>=0']])),
  ),
}

function signUp(nickname) {
  const response = http.post(`${BASE_URL}/users`, JSON.stringify({ nickname }), { headers: { 'Content-Type': 'application/json' }, tags: { name: 'POST /users' } })
  const cookie = response.cookies.fc_session?.[0]?.value
  // 세션은 아래에서 직접 붙인다. 가상 사용자의 쿠키 통에 남기면 다음 대기자의 요청에도 붙는다.
  http.cookieJar().clear(BASE_URL)
  return cookie
}

function startPractice(session) {
  return http.post(`${BASE_URL}/performances`, JSON.stringify({ showId: 1, difficulty: 'EASY' }), {
    headers: { 'Content-Type': 'application/json', Cookie: `fc_session=${session}` },
    tags: { name: 'POST /performances' },
  })
}

// 연습 자리를 모두 채운다. 쉬움 회차는 실험 시간(4분 안) 동안 끝나지 않으므로 줄이 앞으로 가지 않는다.
export function occupy() {
  for (let i = 0; i < SLOTS; i++) {
    const response = startPractice(signUp(`점유${i}`))
    if (!check(response, { '자리를 채움(201)': (r) => r.status === 201 })) failed.add(1)
  }
}

export function waiter() {
  // 가상 사용자 번호는 occupy와 섞여 있으므로, 이 시나리오 안에서의 반복 번호(0부터, 가상 사용자마다 하나)를 쓴다.
  const index = exec.scenario.iterationInTest
  const sessions = []
  for (let n = index; n < WAITERS; n += VUS) {
    const session = signUp(`대기${n}`)
    const started = Date.now()
    const response = startPractice(session)
    joinDuration.add(Date.now() - started)
    if (check(response, { '줄에 섬(202)': (r) => r.status === 202 })) {
      joined.add(1)
      sessions.push(session)
    } else {
      failed.add(1)
      joinFailedByStatus.add(1, { status: String(response.status) })
    }
  }

  // 모두 줄에 선 뒤 같은 시각부터 묻는다. 줄 서기가 그때까지 끝나지 않은 가상 사용자는 늦게 시작한 것으로 센다.
  const pollFrom = exec.scenario.startTime + JOIN_SECONDS * 1000
  const pollUntil = pollFrom + POLL_DURATION_SECONDS * 1000
  if (Date.now() > pollFrom) lateStart.add(1)
  else sleep((pollFrom - Date.now()) / 1000 + Math.random() * POLL_SECONDS)
  if (sessions.length === 0) return

  const gap = POLL_SECONDS / sessions.length
  while (Date.now() < pollUntil) {
    for (const session of sessions) {
      const response = http.get(`${BASE_URL}/practice-queue/me`, { headers: { Cookie: `fc_session=${session}` }, tags: { name: 'GET /practice-queue/me' } })
      const ok = check(response, { '대기 중': (r) => r.status === 200 && r.json('status') === 'WAITING' })
      if (!ok) failed.add(1)
      sleep(gap)
    }
  }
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
  const timing = (name) => {
    const values = metric(name)?.values
    return values ? `${values.med.toFixed(0)} / ${values['p(95)'].toFixed(0)} / ${values['p(99)'].toFixed(0)} / ${values.max.toFixed(0)}` : '없음'
  }
  const lines = [`대기자 ${WAITERS}명(가상 사용자 ${VUS}개), 순번 조회 ${POLL_SECONDS}초마다 ${POLL_DURATION_SECONDS}초, 자리 ${SLOTS}개 채움`]
  lines.push(`줄에 섬 ${count('queue_joined')}명, 실패 ${count('practice_failed')}건, 줄 서기가 늦어 조회를 늦게 시작한 가상 사용자 ${count('queue_poll_late_start')}개`)
  const byStatus = Object.keys(data.metrics).filter((name) => name.startsWith('queue_join_failed{')).map((name) => `${name.slice(18, -1)} ${data.metrics[name].values.count}건`)
  if (byStatus.length) lines.push(`줄 서기 실패 응답: ${byStatus.join(', ')}`)
  lines.push(`요청: ${count('http_reqs')}건 (${metric('http_reqs').values.rate.toFixed(1)}건/초), 실패율 ${(metric('http_req_failed').values.rate * 100).toFixed(2)}%`)
  lines.push(`응답 시간(ms) 전체: 중간 / p95 / p99 / 최대 = ${timing('http_req_duration')}`)
  lines.push(`  순번 조회 GET /practice-queue/me      ${timing('http_req_duration{name:GET /practice-queue/me}')}`)
  lines.push(`  줄 서기 POST /performances            ${timing('http_req_duration{name:POST /performances}')}`)
  lines.push(`  닉네임 POST /users                    ${timing('http_req_duration{name:POST /users}')}`)
  return lines.join('\n') + '\n'
}
