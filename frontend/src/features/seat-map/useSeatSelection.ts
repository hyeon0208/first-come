import { useCallback, useEffect, useRef, useState } from 'react'
import { isApiError } from '../../shared/api/client'
import { api } from '../../shared/api/endpoints'
import type { BookingState, Seat, SeatStatuses } from '../../shared/api/types'
import { MESSAGES } from '../../shared/messages'

// 한 회차에서 한 참가자가 가져갈 수 있는 매수
export const MAX_SEATS = 4
// 좌석 상태를 자동으로 다시 받는 간격(규칙 18: 관측 3~4초, 약 3.7초)
export const SEAT_POLL_MS = 3_700

interface Options {
  runId: number
  mySeatIds: number[]
  // 화면 시계 기준 가선점이 끝나는 시각(밀리초). 고른 좌석이 없으면 null
  preselectEndsAt: number | null
  applyState: (state: BookingState) => void
  notify: (message: string, type?: 'info' | 'error') => void
  reportError: (error: unknown, fallbackMessage: string) => void
  onSoldOut: () => void
  // 누른 좌석이 이미 잡혔을 때의 대화상자(규칙 19)
  alert: (message: string) => void
  // 좌석 단계(선택 완료 전)에만 좌석 상태를 자동으로 다시 받는다
  isPolling: boolean
}

// 좌석 단계의 동작: 좌석을 누르면 서버에 가선점을 요청하고, 거절되면 그 좌석을 선택 불가로 바꾼다.
// 좌석 상태는 들어올 때 받고, 그 뒤로 약 3.7초마다 자동으로 다시 받는다. 새로고침 버튼은 바로 받기다.
export function useSeatSelection({ runId, mySeatIds, preselectEndsAt, applyState, notify, reportError, onSoldOut, alert, isPolling }: Options) {
  const [unavailableSeatIds, setUnavailableSeatIds] = useState<ReadonlySet<number>>(new Set())
  const [pendingSeatId, setPendingSeatId] = useState<number | null>(null)
  // 들어올 때 한 번 받으므로 처음에는 받는 중이다.
  const [isRefreshing, setIsRefreshing] = useState(true)
  const [hasLoaded, setHasLoaded] = useState(false)
  const [hasLoadFailed, setHasLoadFailed] = useState(false)
  // 요청을 보내는 중인지. 상태 갱신보다 먼저 확인해야 해서 ref로도 둔다.
  const busy = useRef(false)
  // 화면이 직접 좌석을 회색으로 바꾼 횟수. 그 전에 보낸 좌석 상태 응답은 낡았으므로 버린다.
  const localMarks = useRef(0)
  // 새로고침 버튼 요청이 진행 중인지. 그동안 도착한 자동 갱신 응답은 버린다(버튼 상태와 더 새 결과를 덮지 않게).
  const isManualRefreshing = useRef(false)

  // 매진은 모든 좌석이 판매됐을 때다. 선택 가능한 좌석이 없어도 누가 쥐고 있는 좌석이 있으면 매진이 아니고,
  // 그때는 안내 없이 자동 갱신을 계속한다(놓인 좌석이 다음 갱신에서 선택 가능으로 돌아온다).
  // 매진 신호는 낡은 응답이어도 버리지 않는다. 서버는 마지막 좌석이 확정된 순간 회차를 매진으로 끝내고,
  // 그 뒤의 요청은 SOLD_OUT으로 거절한다.
  const latestSoldOut = useRef(onSoldOut)
  useEffect(() => {
    latestSoldOut.current = onSoldOut
  }, [onSoldOut])
  const noticeSoldOut = useCallback((statuses: SeatStatuses) => {
    if (statuses.soldOut) latestSoldOut.current()
  }, [])

  const applyStatuses = useCallback(
    (statuses: SeatStatuses) => {
      setUnavailableSeatIds(new Set(statuses.unavailableSeatIds))
      setHasLoaded(true)
      setHasLoadFailed(false)
      setIsRefreshing(false)
      noticeSoldOut(statuses)
    },
    [noticeSoldOut],
  )

  const failStatuses = useCallback(
    (error: unknown) => {
      setIsRefreshing(false)
      if (isApiError(error, 'TIME_OVER', 'SESSION_EXPIRED', 'SOLD_OUT')) reportError(error, MESSAGES.seat.loadFailed)
      else if (hasLoaded) notify(MESSAGES.generalError, 'error')
      else setHasLoadFailed(true)
    },
    [hasLoaded, notify, reportError],
  )

  const refresh = useCallback(() => {
    const marks = localMarks.current
    isManualRefreshing.current = true
    setIsRefreshing(true)
    return api
      .getSeatStatuses(runId)
      .then((statuses) => {
        if (marks === localMarks.current) return applyStatuses(statuses)
        setIsRefreshing(false)
        noticeSoldOut(statuses)
      }, failStatuses)
      .finally(() => {
        isManualRefreshing.current = false
      })
  }, [runId, applyStatuses, failStatuses, noticeSoldOut])

  // 들어올 때 한 번 받는다.
  useEffect(() => {
    api.getSeatStatuses(runId).then(applyStatuses, failStatuses)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runId])

  // 자동 갱신. 응답을 받은 뒤에 다음 차례를 잡아 요청이 겹치지 않는다. 로딩 표시 없이 색만 바꾸고, 실패하면 조용히 다음 차례에 다시 받는다.
  const latestApply = useRef(applyStatuses)
  useEffect(() => {
    latestApply.current = applyStatuses
  }, [applyStatuses])
  useEffect(() => {
    if (!isPolling || !hasLoaded) return
    let cancelled = false
    let timer = 0
    const tick = async () => {
      const marks = localMarks.current
      try {
        const statuses = await api.getSeatStatuses(runId)
        if (cancelled) return
        if (marks === localMarks.current && !isManualRefreshing.current) latestApply.current(statuses)
        else noticeSoldOut(statuses)
      } catch (error) {
        // 매진으로 끝난 회차면 알린다. 그 밖의 실패는 다음 차례에 다시 받는다(시간 종료·세션 만료는 타이머와 다른 요청이 알린다).
        if (!cancelled && isApiError(error, 'SOLD_OUT')) latestSoldOut.current()
      }
      if (!cancelled) timer = window.setTimeout(tick, SEAT_POLL_MS)
    }
    timer = window.setTimeout(tick, SEAT_POLL_MS)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [isPolling, hasLoaded, runId, noticeSoldOut])

  const pressSeat = useCallback(
    async (seat: Seat) => {
      if (busy.current) {
        notify(MESSAGES.busy)
        return
      }
      const isMine = mySeatIds.includes(seat.seatId)
      if (!isMine) {
        if (unavailableSeatIds.has(seat.seatId)) return
        // 5번째 좌석은 서버에 보내지 않는다.
        if (mySeatIds.length >= MAX_SEATS) {
          notify(MESSAGES.seat.limit)
          return
        }
      }
      busy.current = true
      setPendingSeatId(seat.seatId)
      try {
        applyState(isMine ? await api.unpreselect(runId, seat.seatId) : await api.preselect(runId, seat.seatId))
      } catch (error) {
        if (isMine) {
          reportError(error, MESSAGES.seat.releaseFailed)
        } else if (isApiError(error, 'SEAT_TAKEN')) {
          // 화면에는 선택 가능으로 보였지만 이미 잡힌 좌석이다. 그 좌석만 바로 회색으로 바꾼다.
          localMarks.current += 1
          setUnavailableSeatIds((current) => new Set(current).add(seat.seatId))
          alert(MESSAGES.seat.taken)
        } else if (isApiError(error, 'SOLD_OUT')) {
          localMarks.current += 1
          setUnavailableSeatIds((current) => new Set(current).add(seat.seatId))
          onSoldOut()
        } else if (isApiError(error, 'SEAT_LIMIT_EXCEEDED')) {
          notify(MESSAGES.seat.limit)
        } else {
          reportError(error, MESSAGES.seat.selectFailed)
        }
      } finally {
        busy.current = false
        setPendingSeatId(null)
      }
    },
    [runId, mySeatIds, unavailableSeatIds, applyState, notify, reportError, onSoldOut, alert],
  )

  const clearAll = useCallback(async () => {
    if (busy.current) {
      notify(MESSAGES.busy)
      return
    }
    busy.current = true
    try {
      applyState(await api.unpreselectAll(runId))
    } catch (error) {
      reportError(error, MESSAGES.seat.releaseFailed)
    } finally {
      busy.current = false
    }
  }, [runId, applyState, notify, reportError])

  // 가선점 시간이 끝나면 고른 좌석이 모두 풀린다. 그 좌석들만 선택 가능으로 되돌리고, 전체 좌석 상태는 다음 자동 갱신에서 함께 바뀐다.
  useEffect(() => {
    if (preselectEndsAt === null || mySeatIds.length === 0) return
    const timer = window.setTimeout(
      async () => {
        notify(MESSAGES.seat.released)
        try {
          applyState(await api.getBookingState(runId))
        } catch (error) {
          reportError(error, MESSAGES.generalError)
        }
      },
      Math.max(0, preselectEndsAt - Date.now()) + 300,
    )
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preselectEndsAt, mySeatIds.length > 0, runId])

  return { unavailableSeatIds, pendingSeatId, isRefreshing, hasLoaded, hasLoadFailed, refresh, pressSeat, clearAll }
}
