import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../../shared/api/endpoints'
import type { PracticeQueueStatus } from '../../shared/api/types'
import { toClientTimeOrNull } from '../../shared/time/serverTime'
import { isInLine } from './lineState'

const POLL_MS = 3_000
const UNSTABLE_AFTER_FAILURES = 3

// 연습 시작 줄의 내 상태를 붙들고 있는다.
// - 줄에 서 있는 동안 3초마다 묻는다(design L8). 숨긴 탭에서도 멈추지 않는다(브라우저가 늦출 뿐이다). 이 조회가 살아 있다는 신호다.
// - 차례 알림(SSE)에 붙어, 차례가 오면 바로 다시 묻는다. 숨긴 탭은 조회가 1분에 한 번으로 늦춰질 수 있어서다(spec Q6).
// - 3번 연속 실패하면 연결 불안정. 마지막 값은 그대로 둔다.
export function usePracticeLine(initial: PracticeQueueStatus | null) {
  const [queue, setQueueState] = useState(initial)
  const [turnEndsAt, setTurnEndsAt] = useState<number | null>(() => turnEndsAtOf(initial))
  const [failures, setFailures] = useState(0)
  const inLine = isInLine(queue)
  const inLineRef = useRef(inLine)
  useEffect(() => {
    inLineRef.current = inLine
  }, [inLine])

  const setQueue = useCallback((next: PracticeQueueStatus | null) => {
    setQueueState(next)
    setTurnEndsAt(turnEndsAtOf(next))
    // 줄을 나가거나 새로 서면 이전 연결 실패는 잊는다.
    if (!isInLine(next)) setFailures(0)
  }, [])

  const refresh = useCallback(async () => {
    try {
      const next = await api.getPracticeQueue()
      setFailures(0)
      // 줄을 나가는 사이에 온 늦은 응답이 줄 상자를 되살리지 않게 한다.
      if (inLineRef.current) setQueue(next)
    } catch {
      setFailures((count) => count + 1)
    }
  }, [setQueue])

  useEffect(() => {
    if (!inLine) return
    const timer = window.setInterval(refresh, POLL_MS)
    return () => window.clearInterval(timer)
  }, [inLine, refresh])

  useEffect(() => {
    if (!inLine || typeof EventSource === 'undefined') return
    const source = new EventSource('/api/v1/practice-queue/events')
    source.addEventListener('turn', () => void refresh())
    return () => source.close()
  }, [inLine, refresh])

  return { queue, turnEndsAt, setQueue, refresh, isUnstable: failures >= UNSTABLE_AFTER_FAILURES }
}

function turnEndsAtOf(queue: PracticeQueueStatus | null): number | null {
  return queue?.turnExpiresAt ? toClientTimeOrNull(queue.turnExpiresAt, queue.serverNow, Date.now()) : null
}
