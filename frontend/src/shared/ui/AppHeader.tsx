import { Button } from '@astryxdesign/core/Button'
import { HStack } from '@astryxdesign/core/HStack'
import { Text } from '@astryxdesign/core/Text'
import { TopNav } from '@astryxdesign/core/TopNav'
import { MESSAGES } from '../messages'
import { BrandLogo } from './BrandLogo'

// 일반 화면(목록, 상세, 내 예매)의 머리: 왼쪽 가짜 로고, 오른쪽 아이콘 + 글자(공연, 닉네임, 내 예매).
export function AppHeader({ nickname, onHome, onMyBookings }: { nickname: string | null; onHome: () => void; onMyBookings: () => void }) {
  return (
    <TopNav
      heading={<BrandLogo />}
      endContent={
        nickname !== null && (
          <HStack gap={1} align="center">
            <Button label="공연" variant="ghost" icon={<ListIcon />} onClick={onHome} />
            <HStack gap={1} align="center" paddingInline={2}>
              <PersonIcon />
              <Text>{nickname}</Text>
            </HStack>
            <Button label={MESSAGES.buttons.myBookings} variant="ghost" icon={<TicketIcon />} onClick={onMyBookings} />
          </HStack>
        )
      }
    />
  )
}

function iconProps() {
  return { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true }
}

function ListIcon() {
  return (
    <svg {...iconProps()}>
      <path d="M5.5 4h8M5.5 8h8M5.5 12h8M2.5 4h.01M2.5 8h.01M2.5 12h.01" />
    </svg>
  )
}

function PersonIcon() {
  return (
    <svg {...iconProps()}>
      <circle cx="8" cy="5.5" r="2.8" />
      <path d="M2.8 14c.6-2.8 2.7-4.3 5.2-4.3s4.6 1.5 5.2 4.3" />
    </svg>
  )
}

function TicketIcon() {
  return (
    <svg {...iconProps()}>
      <path d="M2 4.5h12v2a1.5 1.5 0 0 0 0 3v2H2v-2a1.5 1.5 0 0 0 0-3z" />
      <path d="M9.5 5v6" strokeDasharray="1.4 1.4" />
    </svg>
  )
}
