import type { ReactNode } from 'react'

// 공연마다 다른 가짜 포스터의 그림과 색(design 8장). 목록 배너와 포스터 판이 바탕색을 함께 쓴다.

export interface PosterColors {
  base: string // 포스터 바탕의 주색. 목록 배너 그라데이션의 시작
  deep: string // 배너 그라데이션의 끝(어두운 쪽)
  stage: string // 포스터 판 바탕(바탕색을 밝게 푼 색)
}

interface PosterDesign {
  colors: PosterColors
  kicker: string
  titleLines: string[]
  background: (id: string) => ReactNode
  symbol: ReactNode
  ink: string
}

const SNOW = [
  [62, 128], [104, 150], [196, 136], [238, 160], [82, 196], [220, 210], [130, 120], [176, 176], [250, 240], [52, 250],
]

const POSTERS: Record<number, PosterDesign> = {
  1: {
    colors: { base: '#1B3A78', deep: '#0E1E42', stage: '#E3ECF8' },
    kicker: '2026 WINTER CONCERT',
    titleLines: ['모래시계 밴드', '첫눈'],
    ink: '#FFFFFF',
    background: (id) => (
      <>
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#13234B" />
            <stop offset="1" stopColor="#8EC5E8" />
          </linearGradient>
        </defs>
        <rect width="300" height="400" fill={`url(#${id})`} />
      </>
    ),
    symbol: (
      <g>
        <path d="M108 168 H192 M108 312 H192 M116 168 C116 214 150 228 150 240 C150 252 116 266 116 312 M184 168 C184 214 150 228 150 240 C150 252 184 266 184 312" fill="none" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" />
        <path d="M136 296 L164 296 L150 270 Z" fill="#FFFFFF" opacity="0.8" />
        {SNOW.map(([cx, cy]) => (
          <circle key={`${cx}-${cy}`} cx={cx} cy={cy + 30} r="2.6" fill="#FFFFFF" opacity="0.9" />
        ))}
      </g>
    ),
  },
  2: {
    colors: { base: '#1F5A3F', deep: '#0C2A1D', stage: '#E4F0E8' },
    kicker: 'GLASSHOUSE 3RD ALBUM',
    titleLines: ['유리온실', '3집 콘서트'],
    ink: '#F2F8E9',
    background: () => <rect width="300" height="400" fill="#12392B" />,
    symbol: (
      <g>
        <path d="M70 312 V218 L150 164 L230 218 V312 Z" fill="none" stroke="#A9D86E" strokeWidth="2.5" strokeLinejoin="round" />
        {[110, 150, 190].map((x) => (
          <line key={x} x1={x} y1={x === 150 ? 164 : 191} x2={x} y2="312" stroke="#A9D86E" strokeWidth="1.5" />
        ))}
        {[240, 276].map((y) => (
          <line key={y} x1="70" y1={y} x2="230" y2={y} stroke="#A9D86E" strokeWidth="1.5" />
        ))}
        <ellipse cx="124" cy="292" rx="16" ry="10" fill="#6DBE5A" transform="rotate(-30 124 292)" />
        <ellipse cx="164" cy="284" rx="18" ry="11" fill="#8FD46B" transform="rotate(25 164 284)" />
        <ellipse cx="146" cy="258" rx="13" ry="8" fill="#5FAF50" transform="rotate(-60 146 258)" />
      </g>
    ),
  },
  3: {
    colors: { base: '#1A2240', deep: '#070A16', stage: '#E6E8F0' },
    kicker: 'LIVE RADIO SHOW',
    titleLines: ['새벽 네 시', '라디오 공개방송'],
    ink: '#FFFFFF',
    background: () => <rect width="300" height="400" fill="#0B1020" />,
    symbol: (
      <g>
        <text x="150" y="262" textAnchor="middle" fontSize="64" fontWeight="800" fill="#FF8A3D" style={{ fontFamily: 'inherit' }}>
          04:00
        </text>
        <line x1="40" y1="296" x2="260" y2="296" stroke="#FFFFFF" strokeWidth="1" opacity="0.6" />
        {Array.from({ length: 23 }, (_, index) => (
          <line key={index} x1={40 + index * 10} y1="296" x2={40 + index * 10} y2={index % 5 === 0 ? 282 : 289} stroke="#FFFFFF" strokeWidth="1" opacity="0.6" />
        ))}
        <rect x="148" y="276" width="3" height="28" fill="#FF8A3D" />
      </g>
    ),
  },
}

export function designOf(showId: number): PosterDesign {
  return POSTERS[showId] ?? POSTERS[((showId - 1) % 3) + 1] ?? POSTERS[1]
}

export function posterColors(showId: number): PosterColors {
  return designOf(showId).colors
}

