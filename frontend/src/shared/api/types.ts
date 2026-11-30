// 서버 응답의 모양. 시각은 시간대 표기가 없는 서버 시각 문자열이다(shared/time으로 다룬다).

export type SeatGrade = 'R' | 'S'
export type Difficulty = 'EASY' | 'NORMAL' | 'HARD'
export type PerformanceResult = 'SUCCESS' | 'SOLD_OUT' | 'TIMEOUT' | 'ABANDONED'
export type BookingPhase = 'SELECTING' | 'HELD' | 'PAYING' | 'RESERVED'

export interface User {
  id: number
  nickname: string
}

export interface SeatPrice {
  grade: SeatGrade
  name: string
  price: number
}

export interface Show {
  id: number
  title: string
  venueName: string
  runningMinutes: number
  ageLimit: string
  seatPrices: SeatPrice[]
}

export interface Seat {
  seatId: number
  floor: number
  block: string
  rowNo: number
  seatNo: number
  name: string
  grade: SeatGrade
  gradeName: string
  price: number
}

export interface SeatMapData {
  showId: number
  venueName: string
  seats: Seat[]
}

export interface DifficultyInfo {
  difficulty: Difficulty
  competitorCount: number
  arrivalSeconds: number
  // 회차 안 대기열에 모두 서면 몇 명인가. 입장 풀보다 짧으면 기다리지 않는다(queueWaits가 거짓).
  queueLength: number
  queueWaits: boolean
}

// 회차 안 대기열에서의 내 상태. ENTERED면 좌석 화면으로 간다.
export interface QueueState {
  status: 'WAITING' | 'ENTERED'
  // 나의 대기순서
  position: number
  // 현재 대기인원(내 뒤 포함)
  waitingCount: number
  // 줄에 선 순간의 대기순서(진행 막대의 기준)
  initialPosition: number
  // 몇 번째로 눌렀는가
  lineNumber: number
  // 예매 오픈 뒤 몇 초에 눌렀는가
  pressedSeconds: number
}

export interface Performance {
  id: number
  showId: number
  difficulty: Difficulty
  openAt: string
  startAt: string
  enteredAt: string | null
  seatSelectionExpiresAt: string | null
  active: boolean
  serverNow: string
}

// 연습 시작 줄에서의 내 상태. position·aheadCount는 대기일 때만, turnExpiresAt은 차례일 때만 있다.
export interface PracticeQueueStatus {
  status: 'WAITING' | 'TURN' | 'MISSED' | 'REMOVED' | 'NONE'
  position: number | null
  aheadCount: number | null
  initialPosition: number | null
  // 모르면 null
  estimatedWaitSeconds: number | null
  turnExpiresAt: string | null
  serverNow: string
  showId: number | null
  difficulty: Difficulty | null
}

// 연습 시작의 결과: 회차를 만들었거나(201) 줄에 섰거나(202)
export type StartPracticeResult = { kind: 'created'; performance: Performance } | { kind: 'queued'; queue: PracticeQueueStatus }

export interface BookingState {
  performanceId: number
  showId: number
  phase: BookingPhase
  mySeatIds: number[]
  seatSelectionExpiresAt: string | null
  preselectExpiresAt: string | null
  holdExpiresAt: string | null
  serverNow: string
}

export interface SeatStatuses {
  unavailableSeatIds: number[]
  mySeatIds: number[]
  soldOut: boolean
}

export interface HoldResult {
  unselectableSeatIds: number[]
  state: BookingState
}

export interface ReservationSeat {
  seatId: number
  name: string
  gradeName: string
  price: number
}

export interface Quote {
  seats: ReservationSeat[]
  ticketAmount: number
  feeAmount: number
  amount: number
}

export interface Reservation {
  reservationId: number
  reservationNo: string
  performanceId: number
  status: 'PENDING' | 'CONFIRMED' | 'FAILED'
  seats: ReservationSeat[]
  ticketAmount: number
  feeAmount: number
  amount: number
  confirmedAt: string | null
}

// 표 컴포넌트에 넘기려면 인덱스로 읽을 수 있는 모양이어야 해서 type으로 둔다.
export type PracticeRecord = {
  id: number
  performanceId: number
  showTitle: string
  difficulty: Difficulty
  result: PerformanceResult
  elapsedSeconds: number
  // 예매하기를 누른 시각(오픈 뒤 초)과 줄 번호. 줄에 선 적이 없는 회차는 둘 다 null이다.
  pressedSeconds: number | null
  lineNumber: number | null
  endedAt: string
}
