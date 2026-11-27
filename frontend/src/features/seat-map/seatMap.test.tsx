import userEvent from '@testing-library/user-event'
import { act, renderHook, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../shared/api/client'
import { api } from '../../shared/api/endpoints'
import type { BookingState, Seat } from '../../shared/api/types'
import { renderWithTheme } from '../../test/renderWithTheme'
import { SeatMap } from './SeatMap'
import { useSeatSelection } from './useSeatSelection'

function seat(seatId: number): Seat {
  return { seatId, floor: 1, block: 'B', rowNo: 3, seatNo: seatId, name: `1층 B구역 3열 ${seatId}번`, grade: 'R', gradeName: 'R석', price: 132_000 }
}

function state(mySeatIds: number[]): BookingState {
  return {
    performanceId: 1,
    showId: 1,
    phase: 'SELECTING',
    mySeatIds,
    seatSelectionExpiresAt: null,
    preselectExpiresAt: null,
    holdExpiresAt: null,
    serverNow: '2026-12-01T10:00:00',
  }
}

describe('SeatMap', () => {
  const seats = [seat(1), seat(2), seat(3)]
  const prices = [{ grade: 'R' as const, name: 'R석', price: 132_000 }]

  it('좌석마다 button 역할과 이름(위치, 등급, 상태)을 갖고, 누르면 그 좌석을 알린다', () => {
    const onSeatPress = vi.fn()
    renderWithTheme(
      <SeatMap
        seats={seats}
        prices={prices}
        unavailableSeatIds={new Set([2])}
        mySeatIds={new Set([3])}
        pendingSeatId={null}
        isInteractive
        isRefreshing={false}
        onSeatPress={onSeatPress}
        onRefresh={vi.fn()}
      />,
    )

    const unavailable = screen.getByRole('button', { name: '1층 B구역 3열 2번, R석, 선택 불가' })
    expect(unavailable).toHaveAttribute('aria-disabled', 'true')
    expect(unavailable).toHaveAttribute('tabindex', '-1')
    expect(screen.getByRole('button', { name: '1층 B구역 3열 3번, R석, 내 선택' })).toHaveAttribute('aria-pressed', 'true')
    screen.getByRole('button', { name: '1층 B구역 3열 1번, R석, 선택 가능' }).dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(onSeatPress).toHaveBeenCalledWith(seats[0])
  })

  it('범례에 등급 이름과 가격, 선택 불가를 보여 주고, 지도 버튼 넷이 있다', () => {
    renderWithTheme(
      <SeatMap
        seats={seats}
        prices={prices}
        unavailableSeatIds={new Set()}
        mySeatIds={new Set()}
        pendingSeatId={null}
        isInteractive
        isRefreshing={false}
        onSeatPress={vi.fn()}
        onRefresh={vi.fn()}
      />,
    )
    expect(screen.getByText('R석 132,000원')).toBeInTheDocument()
    expect(screen.getByText('선택 불가')).toBeInTheDocument()
    for (const name of ['좌석 상태 새로고침', '좌석도 확대', '좌석도 축소', '좌석도 전체보기']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument()
    }
  })
})

describe('SeatMap 키보드', () => {
  const seats = [seat(1), seat(2), seat(3)]
  const prices = [{ grade: 'R' as const, name: 'R석', price: 132_000 }]

  it('배치도 전체가 Tab 정지점 하나이고, 방향키로 선택 불가 좌석을 건너뛰어 옆 좌석으로 간다', async () => {
    const user = userEvent.setup()
    const onSeatPress = vi.fn()
    renderWithTheme(
      <SeatMap
        seats={seats}
        prices={prices}
        unavailableSeatIds={new Set([2])}
        mySeatIds={new Set()}
        pendingSeatId={null}
        isInteractive
        isRefreshing={false}
        onSeatPress={onSeatPress}
        onRefresh={vi.fn()}
      />,
    )
    const first = screen.getByRole('button', { name: '1층 B구역 3열 1번, R석, 선택 가능' })
    const third = screen.getByRole('button', { name: '1층 B구역 3열 3번, R석, 선택 가능' })
    expect(first).toHaveAttribute('tabindex', '0')
    expect(third).toHaveAttribute('tabindex', '-1')

    first.focus()
    await user.keyboard('{ArrowRight}')
    expect(third).toHaveFocus()
    expect(third).toHaveAttribute('tabindex', '0')
    expect(first).toHaveAttribute('tabindex', '-1')

    await user.keyboard('{Enter}')
    expect(onSeatPress).toHaveBeenCalledWith(seats[2])
  })
})

describe('좌석 단계의 동작', () => {
  const notify = vi.fn()
  const applyState = vi.fn()
  const reportError = vi.fn()
  const onSoldOut = vi.fn()
  const alert = vi.fn()

  beforeEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
    alert.mockReset()
    reportError.mockReset()
    notify.mockReset()
    applyState.mockReset()
    onSoldOut.mockReset()
    vi.spyOn(api, 'getSeatStatuses').mockResolvedValue({ unavailableSeatIds: [9], mySeatIds: [], soldOut: false })
  })

  function render(mySeatIds: number[], isPolling = false) {
    return renderHook(() =>
      useSeatSelection({ runId: 1, mySeatIds, preselectEndsAt: null, applyState, notify, reportError, onSoldOut, alert, isPolling }),
    )
  }

  it('들어올 때 좌석 상태를 한 번 받는다', async () => {
    const { result } = render([])
    await waitFor(() => expect(result.current.hasLoaded).toBe(true))
    expect(api.getSeatStatuses).toHaveBeenCalledOnce()
    expect(result.current.unavailableSeatIds.has(9)).toBe(true)
  })

  it('좌석을 누르면 서버에 가선점을 요청하고 받은 상태를 반영한다', async () => {
    const preselect = vi.spyOn(api, 'preselect').mockResolvedValue(state([1]))
    const { result } = render([])
    await waitFor(() => expect(result.current.hasLoaded).toBe(true))

    await act(() => result.current.pressSeat(seat(1)))

    expect(preselect).toHaveBeenCalledWith(1, 1)
    expect(applyState).toHaveBeenCalledWith(state([1]))
  })

  it('5번째 좌석은 서버에 보내지 않고 매수 초과를 알린다', async () => {
    const preselect = vi.spyOn(api, 'preselect')
    const { result } = render([1, 2, 3, 4])
    await waitFor(() => expect(result.current.hasLoaded).toBe(true))

    await act(() => result.current.pressSeat(seat(5)))

    expect(preselect).not.toHaveBeenCalled()
    expect(notify).toHaveBeenCalledWith('선택 가능한 매수를 초과했어요.')
  })

  it('이미 잡힌 좌석이면 대화상자로 알리고, 그 좌석을 바로 선택 불가로 바꾼다', async () => {
    vi.spyOn(api, 'preselect').mockRejectedValue(new ApiError(409, 'SEAT_TAKEN', ''))
    const { result } = render([])
    await waitFor(() => expect(result.current.hasLoaded).toBe(true))

    await act(() => result.current.pressSeat(seat(1)))

    expect(alert).toHaveBeenCalledWith('선택하신 좌석이 이미 선점되었습니다. 다른 좌석을 선택해주세요.')
    expect(notify).not.toHaveBeenCalled()
    expect(result.current.unavailableSeatIds.has(1)).toBe(true)
  })

  it('좌석 단계에서는 약 3.7초마다 좌석 상태를 자동으로 다시 받아 색을 바꾼다', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { result } = render([], true)
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(api.getSeatStatuses).toHaveBeenCalledTimes(1)

    vi.mocked(api.getSeatStatuses).mockClear().mockResolvedValue({ unavailableSeatIds: [9, 10], mySeatIds: [], soldOut: false })
    await act(() => vi.advanceTimersByTimeAsync(3_699))
    expect(api.getSeatStatuses).not.toHaveBeenCalled()
    await act(() => vi.advanceTimersByTimeAsync(1))
    expect(api.getSeatStatuses).toHaveBeenCalledTimes(1)
    expect(result.current.unavailableSeatIds.has(10)).toBe(true)
    expect(result.current.isRefreshing).toBe(false)

    await act(() => vi.advanceTimersByTimeAsync(3_700))
    expect(api.getSeatStatuses).toHaveBeenCalledTimes(2)
  })

  it('자동 갱신이 실패해도 알리지 않고 다음 차례에 다시 받는다', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    render([], true)
    await act(() => vi.advanceTimersByTimeAsync(0))
    const statuses = vi.mocked(api.getSeatStatuses).mockClear().mockRejectedValueOnce(new ApiError(500, 'INTERNAL', ''))

    await act(() => vi.advanceTimersByTimeAsync(3_700))
    expect(notify).not.toHaveBeenCalled()
    expect(reportError).not.toHaveBeenCalled()
    await act(() => vi.advanceTimersByTimeAsync(3_700))
    expect(statuses).toHaveBeenCalledTimes(2)
  })

  it('새로고침 중에 누른 좌석이 거절되면, 그 전에 보낸 새로고침 응답으로 좌석을 되돌리지 않는다', async () => {
    const { result } = render([])
    await waitFor(() => expect(result.current.hasLoaded).toBe(true))
    let answer: (value: { unavailableSeatIds: number[]; mySeatIds: number[]; soldOut: boolean }) => void = () => undefined
    vi.mocked(api.getSeatStatuses).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    vi.spyOn(api, 'preselect').mockRejectedValue(new ApiError(409, 'SEAT_TAKEN', ''))

    let refreshing: Promise<unknown> = Promise.resolve()
    act(() => void (refreshing = result.current.refresh()))
    await act(() => result.current.pressSeat(seat(1)))
    await act(async () => {
      answer({ unavailableSeatIds: [9], mySeatIds: [], soldOut: false })
      await refreshing
    })

    expect(result.current.unavailableSeatIds.has(1)).toBe(true)
    expect(result.current.isRefreshing).toBe(false)
  })

  it('새로고침 중에 도착한 자동 갱신 응답이 매진을 알리면, 낡은 응답이어도 매진은 알린다', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { result } = render([], true)
    await act(() => vi.advanceTimersByTimeAsync(0))
    // 새로고침은 응답을 늦게 받는다(그사이 서버는 매진으로 회차를 끝낸다).
    vi.mocked(api.getSeatStatuses)
      .mockClear()
      .mockReturnValueOnce(new Promise(() => undefined))
      .mockResolvedValueOnce({ unavailableSeatIds: [1, 2, 9], mySeatIds: [], soldOut: true })
    act(() => void result.current.refresh())

    await act(() => vi.advanceTimersByTimeAsync(3_700))

    expect(onSoldOut).toHaveBeenCalledOnce()
  })

  it('가격 단계부터는(자동 갱신을 끄면) 다시 받지 않는다', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    render([], false)
    await act(() => vi.advanceTimersByTimeAsync(10_000))
    expect(api.getSeatStatuses).toHaveBeenCalledOnce()
  })

  it('내 좌석을 다시 누르면 가선점을 푼다', async () => {
    const unpreselect = vi.spyOn(api, 'unpreselect').mockResolvedValue(state([]))
    const { result } = render([1])
    await waitFor(() => expect(result.current.hasLoaded).toBe(true))

    await act(() => result.current.pressSeat(seat(1)))

    expect(unpreselect).toHaveBeenCalledWith(1, 1)
  })

  it('요청을 처리하는 동안 다른 좌석을 누르면 보내지 않고 알린다', async () => {
    let finish: (value: BookingState) => void = () => undefined
    const preselect = vi.spyOn(api, 'preselect').mockReturnValue(new Promise((resolve) => (finish = resolve)))
    const { result } = render([])
    await waitFor(() => expect(result.current.hasLoaded).toBe(true))

    act(() => void result.current.pressSeat(seat(1)))
    await act(() => result.current.pressSeat(seat(2)))

    expect(preselect).toHaveBeenCalledOnce()
    expect(notify).toHaveBeenCalledWith('이전 요청을 처리 중이에요. 잠시 후 다시 시도해 주세요.')
    await act(async () => finish(state([1])))
  })

  it('매진(모든 좌석 판매)이면 매진을 알린다', async () => {
    vi.spyOn(api, 'getSeatStatuses').mockResolvedValue({ unavailableSeatIds: [1, 2], mySeatIds: [], soldOut: true })
    render([])
    await waitFor(() => expect(onSoldOut).toHaveBeenCalledOnce())
  })

  it('좌석이 모두 잡혔어도 매진이 아니면 알리지 않고 자동 갱신을 계속해, 놓인 좌석이 다시 선택 가능으로 돌아온다', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    vi.mocked(api.getSeatStatuses)
      .mockReset()
      .mockResolvedValueOnce({ unavailableSeatIds: [1, 2], mySeatIds: [], soldOut: false })
      .mockResolvedValueOnce({ unavailableSeatIds: [2], mySeatIds: [], soldOut: false })
    const { result } = render([], true)
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(result.current.unavailableSeatIds).toEqual(new Set([1, 2]))

    await act(() => vi.advanceTimersByTimeAsync(3_700))

    expect(result.current.unavailableSeatIds).toEqual(new Set([2]))
    expect(onSoldOut).not.toHaveBeenCalled()
  })

  it('자동 갱신이 SOLD_OUT으로 거절되면(서버가 회차를 매진으로 끝냄) 매진을 알린다', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { result } = render([], true)
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(result.current.hasLoaded).toBe(true)
    vi.mocked(api.getSeatStatuses).mockRejectedValueOnce(new ApiError(409, 'SOLD_OUT', ''))

    await act(() => vi.advanceTimersByTimeAsync(3_700))

    expect(onSoldOut).toHaveBeenCalledOnce()
  })
})
