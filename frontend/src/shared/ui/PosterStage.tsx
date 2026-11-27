import { useId } from 'react'
import { FakePoster } from './FakePoster'
import { posterColors } from './posterDesigns'

interface PosterProps {
  showId: number
  title: string
  dateText: string
  venueName: string
}

// 포스터를 그 포스터의 바탕색을 밝게 푼 판 위에 얹는다(design 8장).
// 상세: 높이 330px, 모서리 16px. 목록 썸네일: 4:4.4 비율, 모서리 12px.
export function PosterStage({ variant, ...poster }: PosterProps & { variant: 'detail' | 'thumbnail' }) {
  const { stage } = posterColors(poster.showId)
  if (variant === 'detail') {
    return (
      <svg width="100%" height="330" style={{ display: 'block' }}>
        <rect width="100%" height="100%" rx="16" fill={stage} />
        <svg y="24" width="100%" height="282" viewBox="0 0 300 400" preserveAspectRatio="xMidYMid meet">
          <FakePoster {...poster} />
        </svg>
      </svg>
    )
  }
  return (
    // 카드에 공연 이름이 글자로 있으므로 썸네일은 장식이다.
    <svg width="100%" viewBox="0 0 400 440" aria-hidden="true" style={{ display: 'block' }}>
      <rect width="400" height="440" rx="12" fill={stage} />
      <svg x="65" y="40" width="270" height="360" viewBox="0 0 300 400">
        <FakePoster {...poster} />
      </svg>
    </svg>
  )
}

// 목록 위 배너: 포스터 주색에서 어두운 쪽으로 가는 그라데이션, 왼쪽 흰 글자, 오른쪽 포스터. 가로 400 기준 높이 240(폭에 맞춰 줄어든다), 모서리 16px.
export function PosterBanner(poster: PosterProps) {
  const { base, deep } = posterColors(poster.showId)
  const gradientId = useId()
  return (
    // 배너 카드가 이름("… 배너")을 가지므로 그림은 장식이다.
    <svg width="100%" viewBox="0 0 400 240" aria-hidden="true" style={{ display: 'block', fontFamily: 'inherit' }}>
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={base} />
          <stop offset="1" stopColor={deep} />
        </linearGradient>
      </defs>
      <rect width="400" height="240" rx="16" fill={`url(#${gradientId})`} />
      {splitTitle(poster.title).map((line, index) => (
        <text key={line} x="24" y={64 + index * 30} fontSize="24" fontWeight="700" fill="#FFFFFF">
          {line}
        </text>
      ))}
      <text x="24" y="200" fontSize="14" fill="#FFFFFF" opacity="0.85">
        {poster.venueName}
      </text>
      <text x="24" y="220" fontSize="14" fill="#FFFFFF" opacity="0.85">
        {poster.dateText}
      </text>
      <svg x="252" y="28" width="132" height="176" viewBox="0 0 300 400">
        <FakePoster {...poster} />
      </svg>
    </svg>
  )
}

// 배너 왼쪽 칸(약 220px)에 한 줄 8자쯤 들어간다. 띄어쓰기에서 나눈다.
function splitTitle(title: string): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of title.split(' ')) {
    if (line && (line + ' ' + word).length > 8) {
      lines.push(line)
      line = word
    } else {
      line = line ? `${line} ${word}` : word
    }
  }
  if (line) lines.push(line)
  return lines.slice(0, 4)
}
