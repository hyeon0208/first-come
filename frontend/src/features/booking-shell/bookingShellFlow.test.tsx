import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PayPage } from '../../pages/PayPage'
import { ApiError } from '../../shared/api/client'
import { api } from '../../shared/api/endpoints'
import type { BookingState, PracticeRecord, Quote, Reservation } from '../../shared/api/types'
import { findOpenDialog } from '../../test/findOpenDialog'
import { renderWithTheme } from '../../test/renderWithTheme'
import { SessionContext } from '../session/sessionContext'
import { BookingShell } from './BookingShell'

// 예매 화면 틀(BookingShell)과 결제 화면을 실제 라우터에 올려, 화면 단위로 확인한다.
// 서버 대신 api를 바꿔 끼운다. 시간은 넉넉히 남은 상태로 둔다.

const RUN_ID = 7

function future(minutes: number): string {
  return new Date(Date.now() + minutes * 60_000).toISOString().slice(0, 23)
}

function heldState(): BookingState {
  return {
    performanceId: RUN_ID,
    showId: 1,
    phase: 'HELD',
    mySeatIds: [1],
    seatSelectionExpiresAt: future(9),
    preselectExpiresAt: null,
    holdExpiresAt: future(6),
    serverNow: new Date().toISOString().slice(0, 23),
  }
}

const QUOTE: Quote = {
  seats: [{ seatId: 1, name: '1층 A구역 1열 1번', gradeName: 'R석', price: 121_000 }],
  ticketAmount: 121_000,
  feeAmount: 2_000,
  amount: 123_000,
}

function renderAt(path: string) {
  const router = createMemoryRouter(
    [
      {
        path: '/practice/:runId',
        element: <BookingShell />,
        children: [{ path: 'pay', element: <PayPage /> }],
      },
      { path: '/practice/:runId/complete', element: <p>완료 화면</p> },
      { path: '/me', element: <p>내 예매 화면</p> },
    ],
    { initialEntries: [path] },
  )
  renderWithTheme(
    <SessionContext.Provider value={{ session: { status: 'ready', user: { id: 1, nickname: '연습생' } }, setUser: () => undefined }}>
      <RouterProvider router={router} />
    </SessionContext.Provider>,
  )
  return router
}

beforeEach(() => {
  vi.restoreAllMocks()
  vi.spyOn(api, 'getBookingState').mockResolvedValue(heldState())
  vi.spyOn(api, 'getShow').mockResolvedValue({ id: 1, title: '첫눈 공연', venueName: '연습장 홀', runningMinutes: 120, ageLimit: '전체', seatPrices: [] })
  vi.spyOn(api, 'getSeatMap').mockResolvedValue({ showId: 1, venueName: '연습장 홀', seats: [] })
  vi.spyOn(api, 'getCurrentPerformance').mockResolvedValue(null)
  vi.spyOn(api, 'getQuote').mockResolvedValue(QUOTE)
})

describe('예매 화면 틀: 나가기 확인', () => {
  it('머리의 "내 예매"를 누르면 예매를 종료할지 묻고, "아니요"를 누르면 그 화면에 머문다', async () => {
    const user = userEvent.setup()
    const router = renderAt(`/practice/${RUN_ID}/pay`)
    await screen.findByRole('heading', { name: '티켓 결제' })

    // '내 예매' 버튼은 한 번만 찾고, 대화상자 안 버튼은 대화상자 안에서 찾는다. 화면 전체 역할 질의 한 번이 약 145ms라 되풀이하면 느린 CI에서 한도에 가까워진다.
    const myBookings = screen.getByRole('button', { name: '내 예매' })
    await user.click(myBookings)
    expect(await screen.findByText('예매를 종료할까요?')).toBeInTheDocument()
    const abandon = vi.spyOn(api, 'abandonCurrentPerformance')
    await user.click(within(await findOpenDialog()).getByRole('button', { name: '아니요' }))

    await waitFor(() => expect(myBookings).toBeEnabled())
    expect(router.state.location.pathname).toBe(`/practice/${RUN_ID}/pay`)
    expect(abandon).not.toHaveBeenCalled()
  })

  it('"예매 종료하기"를 누르면 회차를 중단으로 끝내고 누른 곳으로 간다', async () => {
    const user = userEvent.setup()
    const abandon = vi.spyOn(api, 'abandonCurrentPerformance').mockResolvedValue(undefined)
    renderAt(`/practice/${RUN_ID}/pay`)
    await screen.findByRole('heading', { name: '티켓 결제' })

    await user.click(screen.getByRole('button', { name: '내 예매' }))
    await user.click(within(await findOpenDialog()).getByRole('button', { name: '예매 종료하기' }))

    expect(await screen.findByText('내 예매 화면')).toBeInTheDocument()
    expect(abandon).toHaveBeenCalledOnce()
  })
})

describe('예매 화면 틀: 끝난 회차에 다시 들어올 때', () => {
  it('예매를 마친 회차면(브라우저 뒤로 가기) 세션 만료 대신 완료 화면으로 보낸다', async () => {
    vi.spyOn(api, 'getBookingState').mockRejectedValue(new ApiError(410, 'SESSION_EXPIRED', ''))
    vi.spyOn(api, 'getReservation').mockResolvedValue({ status: 'CONFIRMED' } as Reservation)
    renderAt(`/practice/${RUN_ID}/pay`)

    expect(await screen.findByText('완료 화면')).toBeInTheDocument()
    expect(screen.queryByText('세션이 만료되었습니다.')).not.toBeInTheDocument()
  })

  it('예매가 없는 끝난 회차면 세션 만료를 알린다', async () => {
    vi.spyOn(api, 'getBookingState').mockRejectedValue(new ApiError(410, 'SESSION_EXPIRED', ''))
    vi.spyOn(api, 'getReservation').mockRejectedValue(new ApiError(404, 'RESERVATION_NOT_FOUND', ''))
    renderAt(`/practice/${RUN_ID}/pay`)

    expect(await screen.findByText('세션이 만료되었습니다.')).toBeInTheDocument()
  })
})

// 결과에 남은 누른 시각과 줄 번호를 매진 안내에 한 줄로 보인다. 줄에 선 적이 없거나 값을 못 받으면 줄 없이 뜬다.
describe('예매 화면 틀: 매진 안내의 기록 줄', () => {
  const record = (pressedSeconds: number | null, lineNumber: number | null): PracticeRecord => ({
    id: 1,
    performanceId: RUN_ID,
    showTitle: '첫눈 공연',
    difficulty: 'HARD',
    result: 'SOLD_OUT',
    elapsedSeconds: 161,
    pressedSeconds,
    lineNumber,
    endedAt: '2026-11-28T14:02:00',
  })

  it('줄에 섰던 회차면 결과를 불러 누른 시각과 줄 번호를 본문 다음 줄에 보인다', async () => {
    vi.spyOn(api, 'getBookingState').mockRejectedValue(new ApiError(409, 'SOLD_OUT', ''))
    const getRecord = vi.spyOn(api, 'getRecord').mockResolvedValue(record(2.1, 56_825))
    renderAt(`/practice/${RUN_ID}/pay`)

    const line = await screen.findByText('누른 시각 오픈 뒤 2.10초 · 줄 번호 56,825번')
    expect(getRecord).toHaveBeenCalledWith(RUN_ID)
    // 본문과 다른 문단이다(줄이 바뀐다).
    expect(line.closest('p')).not.toHaveTextContent('아쉽게도')
    expect(screen.getByRole('button', { name: '결과 보기' })).toBeInTheDocument()
  })

  it('줄에 선 적이 없는 회차면 기록 줄을 넣지 않는다', async () => {
    vi.spyOn(api, 'getBookingState').mockRejectedValue(new ApiError(409, 'SOLD_OUT', ''))
    const getRecord = vi.spyOn(api, 'getRecord').mockResolvedValue(record(null, null))
    renderAt(`/practice/${RUN_ID}/pay`)

    expect(within(await findOpenDialog()).getByRole('button', { name: '결과 보기' })).toBeInTheDocument()
    await waitFor(() => expect(getRecord).toHaveBeenCalled())
    expect(screen.queryByText(/누른 시각/)).not.toBeInTheDocument()
  })

  it('결과를 받지 못해도 매진 안내는 기록 줄 없이 뜬다', async () => {
    vi.spyOn(api, 'getBookingState').mockRejectedValue(new ApiError(409, 'SOLD_OUT', ''))
    const getRecord = vi.spyOn(api, 'getRecord').mockRejectedValue(new ApiError(500, 'INTERNAL_ERROR', ''))
    renderAt(`/practice/${RUN_ID}/pay`)

    expect(within(await findOpenDialog()).getByRole('button', { name: '결과 보기' })).toBeInTheDocument()
    await waitFor(() => expect(getRecord).toHaveBeenCalled())
    expect(screen.queryByText(/누른 시각/)).not.toBeInTheDocument()
  })

  it('예매 화면을 열 때(새로고침 포함) 줄을 다시 서지 않는다: 입장 요청을 보내지 않아 누른 시각과 줄 번호가 그대로다', async () => {
    const enter = vi.spyOn(api, 'enter')
    renderAt(`/practice/${RUN_ID}/pay`)

    await screen.findByRole('heading', { name: '티켓 결제' })
    expect(enter).not.toHaveBeenCalled()
  })
})

describe('결제 화면: 멱등 키', () => {
  async function payOnce(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole('button', { name: /^총 [\d,]+원 결제하기$/ }))
  }

  it('응답을 받지 못해 다시 누르면 같은 키를, 서버가 거절한 뒤 다시 누르면 새 키를 쓴다', async () => {
    const user = userEvent.setup()
    vi.spyOn(api, 'getReservation').mockRejectedValue(new ApiError(404, 'RESERVATION_NOT_FOUND', ''))
    const reserve = vi
      .spyOn(api, 'reserve')
      .mockRejectedValueOnce(new TypeError('network'))
      .mockRejectedValueOnce(new ApiError(502, 'PAYMENT_UNAVAILABLE', ''))
      .mockRejectedValueOnce(new ApiError(502, 'PAYMENT_UNAVAILABLE', ''))
    renderAt(`/practice/${RUN_ID}/pay`)
    await screen.findByRole('heading', { name: '티켓 결제' })
    await user.click(await screen.findByRole('radio', { name: '카드' }))
    // 이 화면은 역할 질의 한 번이 무겁다(로컬 100~250ms). 결제 버튼은 한 번만 찾아 같은 요소로 누르고 기다린다.
    const pay = screen.getByRole('button', { name: /^총 [\d,]+원 결제하기$/ })

    await user.click(pay)
    await waitFor(() => expect(reserve).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(pay).not.toHaveAttribute('aria-disabled', 'true'))
    await user.click(pay)
    await waitFor(() => expect(reserve).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(pay).not.toHaveAttribute('aria-disabled', 'true'))
    await user.click(pay)
    await waitFor(() => expect(reserve).toHaveBeenCalledTimes(3))

    const keys = reserve.mock.calls.map(([, key]) => key)
    expect(keys[1]).toBe(keys[0])
    expect(keys[2]).not.toBe(keys[1])
  }, 15_000) // 결제를 세 번 도는 무거운 화면이다. CI verify는 Gradle과 함께 돌아 로컬보다 4배쯤 느려 기본 5초가 빠듯하다.

  it('결제가 실패로 보여도 서버에 확정된 예매가 있으면 완료 화면으로 간다', async () => {
    const user = userEvent.setup()
    vi.spyOn(api, 'reserve').mockRejectedValue(new TypeError('network'))
    vi.spyOn(api, 'getReservation').mockResolvedValue({ status: 'CONFIRMED' } as Reservation)
    renderAt(`/practice/${RUN_ID}/pay`)
    await screen.findByRole('heading', { name: '티켓 결제' })
    await user.click(await screen.findByRole('radio', { name: '카드' }))

    await payOnce(user)

    expect(await screen.findByText('완료 화면')).toBeInTheDocument()
  })
})
