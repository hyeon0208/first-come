import { useId } from 'react'
import { MESSAGES } from '../messages'

// 가짜 로고: 티켓 기호(주색) + "선착순 연습장"(기본 글자색). 크기는 높이로만 받는다(design 8장).
export function BrandLogo({ height = 24 }: { height?: number }) {
  const maskId = useId()
  return (
    <svg height={height} viewBox="0 0 150 24" role="img" aria-label={MESSAGES.appName}>
      <TicketMark maskId={maskId} />
      <text x="34" y="18.5" fontSize="18" fontWeight="700" fill="var(--color-text-primary)" style={{ fontFamily: 'inherit' }}>
        {MESSAGES.appName}
      </text>
    </svg>
  )
}

// 가로 26 × 세로 18, 모서리 4의 사각형 양옆 가운데에 반원 홈, 가운데 세로 점선.
function TicketMark({ maskId }: { maskId: string }) {
  return (
    <g>
      <mask id={maskId}>
        <rect x="0" y="3" width="26" height="18" rx="4" fill="white" />
        <circle cx="0" cy="12" r="3.5" fill="black" />
        <circle cx="26" cy="12" r="3.5" fill="black" />
        <line x1="13" y1="5.5" x2="13" y2="18.5" stroke="black" strokeWidth="1.6" strokeDasharray="2.2 2" />
      </mask>
      <rect x="0" y="3" width="26" height="18" rx="4" fill="var(--color-accent)" mask={`url(#${maskId})`} />
    </g>
  )
}
