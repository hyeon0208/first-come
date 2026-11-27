import type { DifficultyInfo } from '../../shared/api/types'

// "대기 약 3만 명 · 약 1분 40초에 좌석이 모두 잡혀요" / "대기 없음 · 매진되지 않아요"
export function difficultyDescription(info: DifficultyInfo): string {
  const queue = info.queueWaits ? `대기 약 ${roughCount(info.queueLength)} 명` : '대기 없음'
  if (info.allTakenSeconds === null) return `${queue} · 매진되지 않아요`
  const minutes = Math.floor(info.allTakenSeconds / 60)
  const seconds = info.allTakenSeconds % 60
  const time = [minutes > 0 ? `${minutes}분` : '', seconds > 0 ? `${seconds}초` : ''].filter(Boolean).join(' ')
  return `${queue} · 약 ${time}에 좌석이 모두 잡혀요`
}

// 30,000 → "3만", 300,000 → "30만", 5,000 → "5,000"
function roughCount(count: number): string {
  return count >= 10_000 ? `${Math.round(count / 10_000).toLocaleString('ko-KR')}만` : count.toLocaleString('ko-KR')
}
