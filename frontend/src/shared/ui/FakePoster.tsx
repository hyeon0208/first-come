import { useId } from 'react'
import { designOf } from './posterDesigns'

// 사진을 쓰지 않고 실제 포스터의 정보 배치(머리글 → 큰 제목 → 상징 그림 → 날짜·공연장)를 따라 그린 가짜 포스터(design 8장).
// 포스터 글자는 장식이다. 공연 이름은 화면에 따로 있으므로 이름은 aria-label로만 준다.
export function FakePoster({ showId, title, dateText, venueName }: { showId: number; title: string; dateText: string; venueName: string }) {
  const poster = designOf(showId)
  const gradientId = useId()
  return (
    <svg viewBox="0 0 300 400" role="img" aria-label={`${title} 포스터`} width="100%" height="100%" style={{ fontFamily: 'inherit', display: 'block' }}>
      {poster.background(gradientId)}
      <text x="24" y="38" fontSize="11" letterSpacing="2.4" fill={poster.ink} opacity="0.85">
        {poster.kicker}
      </text>
      {poster.titleLines.map((line, index) => (
        <text key={line} x="24" y={82 + index * 38} fontSize="28" fontWeight="800" fill={poster.ink}>
          {line}
        </text>
      ))}
      {poster.symbol}
      <line x1="24" y1="352" x2="276" y2="352" stroke={poster.ink} strokeWidth="0.8" opacity="0.7" />
      <text x="24" y="370" fontSize="10" fill={poster.ink} opacity="0.9">
        {dateText}
      </text>
      <text x="24" y="385" fontSize="10" fill={poster.ink} opacity="0.9">
        {venueName}
      </text>
    </svg>
  )
}
