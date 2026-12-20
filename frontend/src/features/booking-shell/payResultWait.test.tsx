import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { PayPage } from '../../pages/PayPage'
import { ApiError, NetworkError } from '../../shared/api/client'
import { api } from '../../shared/api/endpoints'
import type { BookingPhase, BookingState, Reservation } from '../../shared/api/types'
import { MESSAGES } from '../../shared/messages'
import { renderWithTheme } from '../../test/renderWithTheme'
import { SessionContext } from '../session/sessionContext'
import { BookingShell } from './BookingShell'

// 서버에서 결제가 진행 중이면 예매 가능 시간이 끝나도 화면이 먼저 시간 종료를 알리지 않고 서버가 정한 결과를 기다린다(ADR 0011).
// 시간은 기다리지 않고 Date.now를 앞으로 옮겨 보낸다. 결과를 묻는 간격(1초)만 실제로 기다린다.

const RUN_ID = 7
const HOLD_MS = 5 * 60_000
const realNow = Date.now.bind(Date)
let offset = 0
let holdEndsAt = 0

const iso = (time: number) => new Date(time).toISOString().slice(0, 23)

function passHoldTime() {
  offset = HOLD_MS + 1_000
}

function bookingState(phase: BookingPhase): BookingState {
  return {
    performanceId: RUN_ID,
    showId: 1,
    phase,
    mySeatIds: [1],
    seatSelectionExpiresAt: iso(holdEndsAt + HOLD_MS),
    preselectExpiresAt: null,
    holdExpiresAt: iso(holdEndsAt),
    serverNow: iso(Date.now()),
  }
}

let getState: MockInstance<typeof api.getBookingState>
let getReservation: MockInstance<typeof api.getReservation>

function serverIs(phase: BookingPhase) {
  getState.mockImplementation(async () => bookingState(phase))
}

function serverConfirms() {
  getState.mockRejectedValue(new ApiError(410, 'SESSION_EXPIRED', ''))
  getReservation.mockResolvedValue({ status: 'CONFIRMED' } as Reservation)
}

// 화면이 서버에 결과를 두 번 더 물을 때까지 기다린다.
async function waitForTwoPolls() {
  const before = getState.mock.calls.length
  await waitFor(() => expect(getState.mock.calls.length).toBeGreaterThanOrEqual(before + 2), { timeout: 5_000 })
}

// 닫힌 대화상자도 글자는 문서에 있으므로, 떠 있는지는 open 속성으로 본다.
function isTimeOverOpen(): boolean {
  return screen.queryByText(MESSAGES.bookingTimeOver.title)?.closest('dialog')?.hasAttribute('open') ?? false
}

function expectNoVerdict() {
  expect(isTimeOverOpen()).toBe(false)
  expect(screen.queryByText(MESSAGES.pay.failed)).not.toBeInTheDocument()
}

async function openPayPage() {
  const router = createMemoryRouter(
    [
      { path: '/practice/:runId', element: <BookingShell />, children: [{ path: 'pay', element: <PayPage /> }] },
      { path: '/practice/:runId/complete', element: <p>완료 화면</p> },
    ],
    { initialEntries: [`/practice/${RUN_ID}/pay`] },
  )
  renderWithTheme(
    <SessionContext.Provider value={{ session: { status: 'ready', user: { id: 1, nickname: '연습생' } }, setUser: () => undefined }}>
      <RouterProvider router={router} />
    </SessionContext.Provider>,
  )
  await screen.findByText(MESSAGES.payment.method)
}

// 결제를 누른다. 서버가 답하기 전에 예매 가능 시간이 끝나고, 서버는 결제 중인 상태에서 error로 답한다.
async function payAndFailWith(error: Error) {
  const user = userEvent.setup()
  const reserve = vi.spyOn(api, 'reserve').mockImplementation(async () => {
    passHoldTime()
    serverIs('PAYING')
    throw error
  })
  await user.click(await screen.findByRole('radio', { name: '카드' }))
  await user.click(screen.getByRole('button', { name: /결제하기$/ }))
  await waitFor(() => expect(reserve).toHaveBeenCalledOnce())
}

beforeEach(() => {
  vi.restoreAllMocks()
  offset = 0
  vi.spyOn(Date, 'now').mockImplementation(() => realNow() + offset)
  holdEndsAt = Date.now() + HOLD_MS
  getState = vi.spyOn(api, 'getBookingState')
  serverIs('HELD')
  getReservation = vi.spyOn(api, 'getReservation').mockRejectedValue(new ApiError(404, 'RESERVATION_NOT_FOUND', ''))
  vi.spyOn(api, 'getShow').mockResolvedValue({ id: 1, title: '첫눈 공연', venueName: '연습장 홀', runningMinutes: 120, ageLimit: '전체', seatPrices: [] })
  vi.spyOn(api, 'getSeatMap').mockResolvedValue({ showId: 1, venueName: '연습장 홀', seats: [] })
  vi.spyOn(api, 'getCurrentPerformance').mockResolvedValue(null)
  vi.spyOn(api, 'getQuote').mockResolvedValue({
    seats: [{ seatId: 1, name: '1층 A구역 1열 1번', gradeName: 'R석', price: 121_000 }],
    ticketAmount: 121_000,
    feeAmount: 2_000,
    amount: 123_000,
  })
})

describe('결제 결과를 기다리는 화면', () => {
  it('결제 중에 새로 연 화면은 시간이 끝나도 기다렸다가 확정되면 완료 화면으로 간다', async () => {
    serverIs('PAYING')
    await openPayPage()
    passHoldTime()

    await waitForTwoPolls()
    expectNoVerdict()

    serverConfirms()
    expect(await screen.findByText('완료 화면', {}, { timeout: 5_000 })).toBeInTheDocument()
  }, 15_000)

  it('만료 뒤 중복으로 거절된 화면은 기다렸다가 확정되면 완료 화면으로 간다', async () => {
    await openPayPage()
    await payAndFailWith(new ApiError(409, 'PAYMENT_IN_PROGRESS', ''))

    await waitForTwoPolls()
    expectNoVerdict()

    serverConfirms()
    expect(await screen.findByText('완료 화면', {}, { timeout: 5_000 })).toBeInTheDocument()
  }, 15_000)

  it('결제 응답이 끊긴 화면은 기다렸다가 확정되면 완료 화면으로 간다', async () => {
    await openPayPage()
    await payAndFailWith(new NetworkError())

    await waitForTwoPolls()
    expectNoVerdict()

    serverConfirms()
    expect(await screen.findByText('완료 화면', {}, { timeout: 5_000 })).toBeInTheDocument()
  }, 15_000)

  it('기다리던 결제를 서버가 시간 초과로 끝내면 그때 시간 종료를 알린다', async () => {
    await openPayPage()
    await payAndFailWith(new ApiError(409, 'PAYMENT_IN_PROGRESS', ''))

    await waitForTwoPolls()
    expectNoVerdict()

    getState.mockRejectedValue(new ApiError(410, 'TIME_OVER', ''))
    await waitFor(() => expect(isTimeOverOpen()).toBe(true), { timeout: 5_000 })
  }, 15_000)

  it('다른 탭에서 결제 중인데 이 탭의 시간이 끝나면, 서버에 물어 결제 중임을 알고 기다린다', async () => {
    await openPayPage()
    serverIs('PAYING')
    passHoldTime()

    await waitForTwoPolls()
    expectNoVerdict()

    serverConfirms()
    expect(await screen.findByText('완료 화면', {}, { timeout: 5_000 })).toBeInTheDocument()
  }, 15_000)

  it('다른 탭에서 이미 확정됐으면 이 탭의 시간이 끝날 때 완료 화면으로 간다', async () => {
    await openPayPage()
    serverConfirms()
    passHoldTime()

    expect(await screen.findByText('완료 화면', {}, { timeout: 5_000 })).toBeInTheDocument()
  }, 15_000)

  it('결제 요청이 프록시의 504로 끝나도 서버가 결제 중이면 기다린다', async () => {
    await openPayPage()
    await payAndFailWith(new ApiError(504, 'UNKNOWN', ''))

    await waitForTwoPolls()
    expectNoVerdict()
  }, 15_000)

  it('회차는 끝났는데 확정 여부를 묻지 못하면 시간 종료로 단정하지 않고 다시 묻는다', async () => {
    serverIs('PAYING')
    await openPayPage()
    passHoldTime()
    getState.mockRejectedValue(new ApiError(410, 'SESSION_EXPIRED', ''))
    getReservation.mockRejectedValue(new NetworkError())

    await waitForTwoPolls()
    expectNoVerdict()

    serverConfirms()
    expect(await screen.findByText('완료 화면', {}, { timeout: 5_000 })).toBeInTheDocument()
  }, 15_000)

  it('시간이 끝나는 순간 서버에 닿지 않으면 시간 종료로 단정하지 않고 다시 묻는다', async () => {
    await openPayPage()
    getState.mockRejectedValue(new NetworkError())
    passHoldTime()

    await waitForTwoPolls()
    expectNoVerdict()

    serverConfirms()
    expect(await screen.findByText('완료 화면', {}, { timeout: 5_000 })).toBeInTheDocument()
  }, 15_000)

  // 아래 둘은 토스트를 띄운다. 토스트는 화면을 지워도 잠시 문서에 남아 뒤 테스트에 보이므로 맨 뒤에 둔다.
  it('기다리던 결제가 실패해 선점으로 돌아오면 실패를 알리고 다시 결제할 수 있다', async () => {
    serverIs('PAYING')
    await openPayPage()
    await waitForTwoPolls()

    serverIs('HELD')
    expect((await screen.findAllByText(MESSAGES.pay.failed, {}, { timeout: 5_000 })).length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: /결제하기$/ })).not.toHaveAttribute('aria-disabled', 'true')
  }, 15_000)

  it('서버에 연속으로 닿지 않으면 시간 종료가 아니라 오류를 알리고 잠금을 푼다', async () => {
    serverIs('PAYING')
    await openPayPage()
    passHoldTime()
    getState.mockRejectedValue(new NetworkError())

    expect((await screen.findAllByText(MESSAGES.generalError, {}, { timeout: 10_000 })).length).toBeGreaterThan(0)
    expect(isTimeOverOpen()).toBe(false)
    expect(screen.getByRole('button', { name: /결제하기$/ })).not.toHaveAttribute('aria-disabled', 'true')
  }, 20_000)
})
