import type { DifficultyInfo } from '../../shared/api/types'

// "대기 약 3만 명" / "대기 없음". 좌석이 언제 모두 잡히는지는 회차마다 달라 적지 않는다.
export function difficultyDescription(info: DifficultyInfo): string {
  return info.queueWaits ? `대기 약 ${roughCount(info.queueLength)} 명` : '대기 없음'
}

// 30,000 → "3만", 300,000 → "30만", 5,000 → "5,000"
function roughCount(count: number): string {
  return count >= 10_000 ? `${Math.round(count / 10_000).toLocaleString('ko-KR')}만` : count.toLocaleString('ko-KR')
}
