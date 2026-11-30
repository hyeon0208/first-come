import type { PracticeQueueStatus } from '../../shared/api/types'

// 줄 상자가 보여 줄 상태(design 3장 "상태"). 서버 상태에 "다음 차례"와, 화면 시계로 끝난 차례를 더한다.
export type LineView =
  | { kind: 'waiting'; position: number; aheadCount: number; initialPosition: number; estimatedWaitSeconds: number | null }
  | { kind: 'next' }
  | { kind: 'turn'; endsAt: number }
  | { kind: 'missed' }
  | { kind: 'removed' }

// turnEndsAt: 화면 시계로 옮긴 차례 끝 시각. now가 지나면 서버가 아직 정리하지 않았어도 차례 놓침으로 본다.
export function lineView(queue: PracticeQueueStatus, turnEndsAt: number | null, now: number): LineView | null {
  switch (queue.status) {
    case 'WAITING':
      if (queue.aheadCount === 0) return { kind: 'next' }
      return {
        kind: 'waiting',
        position: queue.position ?? 0,
        aheadCount: queue.aheadCount ?? 0,
        initialPosition: queue.initialPosition ?? queue.position ?? 0,
        estimatedWaitSeconds: queue.estimatedWaitSeconds,
      }
    case 'TURN':
      return turnEndsAt !== null && now < turnEndsAt ? { kind: 'turn', endsAt: turnEndsAt } : { kind: 'missed' }
    case 'MISSED':
      return { kind: 'missed' }
    case 'REMOVED':
      return { kind: 'removed' }
    case 'NONE':
      return null
  }
}

// 처음 섰을 때 순서에서 얼마나 왔는지(0~100). 처음부터 1번이면 가득 찬다.
export function lineProgress(initialPosition: number, position: number): number {
  if (initialPosition <= 1) return 100
  return Math.min(100, Math.max(0, ((initialPosition - position) / (initialPosition - 1)) * 100))
}

// 줄에 서 있는 것(대기·차례)인가. 이때만 다른 화면으로 갈 때 확인을 받는다.
export function isInLine(queue: PracticeQueueStatus | null): boolean {
  return queue !== null && (queue.status === 'WAITING' || queue.status === 'TURN')
}
