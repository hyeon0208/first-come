import userEvent from '@testing-library/user-event'
import { act, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../shared/api/client'
import { api } from '../shared/api/endpoints'
import type { QueueState } from '../shared/api/types'
import { findOpenDialog } from '../test/findOpenDialog'
import { renderWithTheme } from '../test/renderWithTheme'
import { WaitingPage } from './WaitingPage'

function renderWaiting() {
  const router = createMemoryRouter(
    [
      { path: '/practice/:runId/waiting', element: <WaitingPage /> },
      { path: '/practice/:runId/seat', element: <p>좌석 화면</p> },
      { path: '/shows/:showId', element: <p>상세 화면</p> },
      { path: '/', element: <p>목록 화면</p> },
    ],
    { initialEntries: ['/practice/7/waiting'] },
  )
  renderWithTheme(<RouterProvider router={router} />)
  return router
}

const waiting = (position: number, overrides: Partial<QueueState> = {}): QueueState => ({
  status: 'WAITING',
  position,
  waitingCount: 41_870,
  initialPosition: 10_080,
  lineNumber: 12_340,
  pressedSeconds: 0.42,
  ...overrides,
})
const entered: QueueState = { status: 'ENTERED', position: 0, waitingCount: 0, initialPosition: 0, lineNumber: 1, pressedSeconds: 0.01 }

describe('대기열 화면', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    window.sessionStorage.clear()
    vi.spyOn(api, 'getCurrentPerformance').mockResolvedValue({ id: 7, showId: 1 } as Awaited<ReturnType<typeof api.getCurrentPerformance>>)
    vi.spyOn(api, 'getShow').mockResolvedValue({ id: 1, title: '첫눈 공연' } as Awaited<ReturnType<typeof api.getShow>>)
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('줄에 서는 응답을 받기 전에는 확인 중을 보인다', () => {
    vi.spyOn(api, 'enter').mockReturnValue(new Promise(() => undefined))
    renderWaiting()
    expect(screen.getByRole('heading', { name: '대기 순서를 확인 중이에요.' })).toBeInTheDocument()
  })

  it('줄 번호가 입장 풀 밖이면 대기순서, 현재 대기인원, 누른 시각과 줄 번호를 보인다', async () => {
    vi.spyOn(api, 'enter').mockResolvedValue(waiting(10_080))
    vi.spyOn(api, 'getQueue').mockReturnValue(new Promise(() => undefined))
    renderWaiting()

    expect(await screen.findByRole('heading', { name: '접속 인원이 많아 대기 중입니다. 조금만 기다려주세요.' })).toBeInTheDocument()
    expect(screen.getByText('10,080')).toBeInTheDocument()
    expect(screen.getByText('현재 대기인원 41,870명')).toBeInTheDocument()
    expect(screen.getByText('오픈 뒤 0.42초에 12,340번째로 눌렀어요.')).toBeInTheDocument()
    expect(await screen.findByText('첫눈 공연')).toBeInTheDocument()
  })

  it('같은 탭에서 다시 들어와 줄을 서면(새로고침) 다시 섰다고 알린다', async () => {
    window.sessionStorage.setItem('queue-joined-7', '1')
    vi.spyOn(api, 'enter').mockResolvedValue(waiting(102_000, { lineNumber: 291_121, pressedSeconds: 35.2 }))
    vi.spyOn(api, 'getQueue').mockReturnValue(new Promise(() => undefined))
    renderWaiting()

    expect(await screen.findByText('오픈 뒤 35.20초에 291,121번째로 다시 줄을 섰어요.')).toBeInTheDocument()
  })

  it('1초마다 대기순서를 물어 받은 값으로 바꾸고, 입장하면 좌석 화면으로 넘어간다', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    vi.spyOn(api, 'enter').mockResolvedValue(waiting(10_080))
    const getQueue = vi.spyOn(api, 'getQueue').mockResolvedValueOnce(waiting(6_090)).mockResolvedValueOnce(entered)
    const router = renderWaiting()
    await act(() => vi.advanceTimersByTimeAsync(0))

    await act(() => vi.advanceTimersByTimeAsync(1_000))
    expect(screen.getByText('6,090')).toBeInTheDocument()

    await act(() => vi.advanceTimersByTimeAsync(1_000))
    expect(getQueue).toHaveBeenCalledTimes(2)
    expect(router.state.location.pathname).toBe('/practice/7/seat')
  })

  it('줄 번호가 입장 풀 안이면 대기 화면을 거치지 않고 바로 좌석 화면으로 넘어간다', async () => {
    vi.spyOn(api, 'enter').mockResolvedValue(entered)
    const getQueue = vi.spyOn(api, 'getQueue')
    const router = renderWaiting()

    await waitFor(() => expect(router.state.location.pathname).toBe('/practice/7/seat'))
    expect(getQueue).not.toHaveBeenCalled()
  })

  it('이미 매진된 회차에서 누르면(입장이 SOLD_OUT으로 거절됨) 매진 안내를 띄운다', async () => {
    vi.spyOn(api, 'enter').mockRejectedValue(new ApiError(409, 'SOLD_OUT', ''))
    renderWaiting()

    // 닫힌 대화상자도 글자는 문서에 있다. 열렸는지는 버튼이 보이는지로 확인한다.
    expect(within(await findOpenDialog()).getByRole('button', { name: '결과 보기' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '처음부터 다시' })).toBeInTheDocument()
  })

  it('줄에서 기다리는 사이 매진되면 매진 안내를 띄우고 더 묻지 않는다', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    vi.spyOn(api, 'enter').mockResolvedValue(waiting(10_080))
    const getQueue = vi.spyOn(api, 'getQueue').mockRejectedValue(new ApiError(409, 'SOLD_OUT', ''))
    renderWaiting()
    await act(() => vi.advanceTimersByTimeAsync(0))

    await act(() => vi.advanceTimersByTimeAsync(1_000))
    expect(screen.getByRole('button', { name: '결과 보기' })).toBeInTheDocument()

    await act(() => vi.advanceTimersByTimeAsync(5_000))
    expect(getQueue).toHaveBeenCalledOnce()
  })

  it('줄에서 기다리다 매진되면 매진 안내의 기록 줄이 대기 화면의 반응 시간 줄과 같은 숫자다', async () => {
    vi.spyOn(api, 'enter').mockResolvedValue(waiting(10_080, { lineNumber: 16_963, pressedSeconds: 25.004 }))
    vi.spyOn(api, 'getQueue').mockRejectedValue(new ApiError(409, 'SOLD_OUT', ''))
    vi.spyOn(api, 'getRecord').mockResolvedValue({ pressedSeconds: 25.004, lineNumber: 16_963 } as Awaited<ReturnType<typeof api.getRecord>>)
    renderWaiting()

    expect(await screen.findByText('오픈 뒤 25.00초에 16,963번째로 눌렀어요.')).toBeInTheDocument()
    expect(await screen.findByText('누른 시각 오픈 뒤 25.00초 · 줄 번호 16,963번', undefined, { timeout: 3_000 })).toBeInTheDocument()
  })

  it('이미 매진된 회차에서 눌렀으면(줄에 서지 않음) 매진 안내에 기록 줄이 없다', async () => {
    vi.spyOn(api, 'enter').mockRejectedValue(new ApiError(409, 'SOLD_OUT', ''))
    const getRecord = vi.spyOn(api, 'getRecord').mockResolvedValue({ pressedSeconds: null, lineNumber: null } as Awaited<ReturnType<typeof api.getRecord>>)
    renderWaiting()

    expect(within(await findOpenDialog()).getByRole('button', { name: '결과 보기' })).toBeInTheDocument()
    await waitFor(() => expect(getRecord).toHaveBeenCalledWith(7))
    expect(screen.queryByText(/누른 시각/)).not.toBeInTheDocument()
  })

  it('대기순서 조회가 3번 이어서 실패하면 마지막 값을 둔 채 연결 불안정을 알리고, 다시 성공하면 지운다', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    vi.spyOn(api, 'enter').mockResolvedValue(waiting(10_080))
    vi.spyOn(api, 'getQueue')
      .mockRejectedValueOnce(new Error('network'))
      .mockRejectedValueOnce(new Error('network'))
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValue(waiting(3_000))
    renderWaiting()
    await act(() => vi.advanceTimersByTimeAsync(0))

    await act(() => vi.advanceTimersByTimeAsync(2_000))
    expect(screen.queryByText('현재 접속이 원활하지 않습니다. 다시 연결하는 중…')).not.toBeInTheDocument()

    await act(() => vi.advanceTimersByTimeAsync(1_000))
    expect(screen.getByText('현재 접속이 원활하지 않습니다. 다시 연결하는 중…')).toBeInTheDocument()
    expect(screen.getByText('10,080')).toBeInTheDocument()

    await act(() => vi.advanceTimersByTimeAsync(1_000))
    expect(screen.queryByText('현재 접속이 원활하지 않습니다. 다시 연결하는 중…')).not.toBeInTheDocument()
    expect(screen.getByText('3,000')).toBeInTheDocument()
  })

  it('줄에 서는 요청이 실패하면 다시 시도를 보이고, 누르면 다시 줄에 선다', async () => {
    const enter = vi.spyOn(api, 'enter').mockRejectedValueOnce(new Error('network')).mockResolvedValue(waiting(500))
    vi.spyOn(api, 'getQueue').mockReturnValue(new Promise(() => undefined))
    renderWaiting()

    await userEvent.click(await screen.findByRole('button', { name: '다시 시도' }))

    expect(await screen.findByText('500')).toBeInTheDocument()
    expect(enter).toHaveBeenCalledTimes(2)
  })

  it('끝난 회차면 세션 만료를 알리고, 확인을 누르면 상세로 간다', async () => {
    vi.spyOn(api, 'enter').mockRejectedValue(new ApiError(410, 'SESSION_EXPIRED', ''))
    const router = renderWaiting()

    await userEvent.click(within(await findOpenDialog()).getByRole('button', { name: '확인' }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/shows/1'))
  })

  it('로고를 누르면 예매를 종료할지 묻고, "예매 종료하기"를 누르면 회차를 중단으로 끝내고 상세로 간다', async () => {
    vi.spyOn(api, 'enter').mockResolvedValue(waiting(10_080))
    vi.spyOn(api, 'getQueue').mockReturnValue(new Promise(() => undefined))
    const abandon = vi.spyOn(api, 'abandonCurrentPerformance').mockResolvedValue(undefined)
    const router = renderWaiting()
    await screen.findByText('첫눈 공연')

    await userEvent.click(screen.getByRole('button', { name: '예매 종료하기' }))
    expect(await screen.findByText('예매를 종료할까요?')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/practice/7/waiting')

    const buttons = screen.getAllByRole('button', { name: '예매 종료하기' })
    await userEvent.click(buttons[buttons.length - 1])

    await waitFor(() => expect(router.state.location.pathname).toBe('/shows/1'))
    expect(abandon).toHaveBeenCalledOnce()
  })

  it('줄에 서는 응답을 기다리다 "예매 종료하기"를 누르면, 늦게 온 입장 응답은 버리고 상세로 간다', async () => {
    let respondEnter!: (state: QueueState) => void
    let finishAbandon!: () => void
    vi.spyOn(api, 'enter').mockReturnValue(new Promise((resolve) => (respondEnter = resolve)))
    vi.spyOn(api, 'abandonCurrentPerformance').mockReturnValue(new Promise((resolve) => (finishAbandon = () => resolve(undefined))))
    const router = renderWaiting()
    await waitFor(() => expect(api.getShow).toHaveBeenCalled())

    await userEvent.click(screen.getByRole('button', { name: '예매 종료하기' }))
    await userEvent.click(within(await findOpenDialog()).getByRole('button', { name: '예매 종료하기' }))
    await act(async () => respondEnter(entered))
    expect(router.state.location.pathname).toBe('/practice/7/waiting')

    await act(async () => finishAbandon())
    await waitFor(() => expect(router.state.location.pathname).toBe('/shows/1'))
  })
})
