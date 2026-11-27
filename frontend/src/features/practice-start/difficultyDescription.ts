import type { DifficultyInfo } from '../../shared/api/types'

// "가상 경쟁자 700명 · 약 1분 40초에 좌석이 모두 잡혀요"
export function difficultyDescription(info: DifficultyInfo): string {
  const count = `가상 경쟁자 ${info.competitorCount.toLocaleString('ko-KR')}명`
  if (info.allTakenSeconds === null) return `${count} · 매진되지 않아요`
  const minutes = Math.floor(info.allTakenSeconds / 60)
  const seconds = info.allTakenSeconds % 60
  const time = [minutes > 0 ? `${minutes}분` : '', seconds > 0 ? `${seconds}초` : ''].filter(Boolean).join(' ')
  return `${count} · 약 ${time}에 좌석이 모두 잡혀요`
}
