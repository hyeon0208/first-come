import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { ProgressBar } from '@astryxdesign/core/ProgressBar'
import { Skeleton } from '@astryxdesign/core/Skeleton'
import { Text } from '@astryxdesign/core/Text'
import { VStack } from '@astryxdesign/core/VStack'
import { useEffect } from 'react'
import { useNow } from '../../shared/hooks/useNow'
import { MESSAGES } from '../../shared/messages'
import { formatRemaining } from '../../shared/time/format'
import { lineProgress, type LineView } from './lineState'

const TEXT = MESSAGES.practiceLine
const TEN_SECONDS_MS = 10_000

// 상세 예매 칸 안의 줄 상자(design 3장). 난이도 아래, "연습 시작" 버튼 자리에 놓인다.
// view가 null이면 첫 응답을 기다리는 중이다(확인 중).
export function PracticeLineBox({
  view,
  isUnstable,
  isStarting,
  onStart,
  onRejoin,
  onLeave,
}: {
  view: LineView | null
  isUnstable: boolean
  isStarting: boolean
  onStart: () => void
  onRejoin: () => void
  onLeave: () => void
}) {
  const isOut = view?.kind === 'missed' || view?.kind === 'removed'
  return (
    <VStack gap={3}>
      <Card variant="muted" padding={5} style={view?.kind === 'turn' ? { outline: '2px solid var(--color-accent)' } : undefined}>
        <LineBody view={view} />
      </Card>
      {isUnstable && (
        <Text size="sm" color="secondary" role="status">
          {TEXT.unstable}
        </Text>
      )}
      {!isOut && (
        <Text size="sm" color="secondary">
          {TEXT.notice}
        </Text>
      )}
      {view?.kind === 'turn' && <Button label={MESSAGES.buttons.startPractice} variant="primary" size="lg" isLoading={isStarting} onClick={onStart} />}
      {isOut ? (
        <Button label={MESSAGES.buttons.rejoinLine} variant="primary" size="lg" isLoading={isStarting} onClick={onRejoin} />
      ) : (
        <Button label={MESSAGES.buttons.leaveLine} size="lg" onClick={onLeave} />
      )}
    </VStack>
  )
}

function LineBody({ view }: { view: LineView | null }) {
  if (view === null) {
    return (
      <VStack gap={3}>
        <Text weight="semibold">{TEXT.waitingTitle}</Text>
        <Skeleton height={40} />
        <ProgressBar label={TEXT.progressLabel} isLabelHidden isIndeterminate />
        <Text size="sm" color="secondary">
          {TEXT.checking}
        </Text>
      </VStack>
    )
  }
  switch (view.kind) {
    case 'waiting':
    case 'next':
      return (
        <VStack gap={3}>
          <Text weight="semibold">{TEXT.waitingTitle}</Text>
          <VStack gap={1}>
            <Text size="sm" color="secondary">
              {TEXT.position}
            </Text>
            <Text weight="bold" color="accent" hasTabularNumbers style={{ fontSize: 32, lineHeight: 1.2 }}>
              {(view.kind === 'next' ? 1 : view.position).toLocaleString('ko-KR')}
            </Text>
          </VStack>
          <ProgressBar label={TEXT.progressLabel} isLabelHidden value={view.kind === 'next' ? 100 : lineProgress(view.initialPosition, view.position)} />
          <Text size="sm" color="secondary">
            {view.kind === 'next' ? TEXT.next : TEXT.ahead(view.aheadCount, view.estimatedWaitSeconds)}
          </Text>
        </VStack>
      )
    case 'turn':
      return <TurnBody endsAt={view.endsAt} />
    case 'missed':
      return <OutBody title={TEXT.missedTitle} description={TEXT.missedDescription} />
    case 'removed':
      return <OutBody title={TEXT.removedTitle} description={TEXT.removedDescription} />
  }
}

// 차례: 30초 카운트다운. 숫자는 읽지 않고, 10초 남았을 때 한 번 읽는다. 탭 제목 앞에 "(차례)"를 붙인다.
function TurnBody({ endsAt }: { endsAt: number }) {
  const now = useNow()
  const remaining = endsAt - now
  useEffect(() => {
    const original = document.title
    document.title = TEXT.tabTitle(original)
    return () => {
      document.title = original
    }
  }, [])
  return (
    <VStack gap={1}>
      <div aria-live="assertive">
        <Text weight="semibold">{TEXT.turnTitle}</Text>
      </div>
      <Text color="secondary" hasTabularNumbers aria-hidden>
        {TEXT.turnDescription(formatRemaining(remaining))}
      </Text>
      <span role="status" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>
        {remaining <= TEN_SECONDS_MS && remaining > 0 ? TEXT.turnTenSeconds : ''}
      </span>
    </VStack>
  )
}

function OutBody({ title, description }: { title: string; description: string }) {
  return (
    <VStack gap={1}>
      <div role="status">
        <Text weight="semibold">{title}</Text>
      </div>
      <Text size="sm" color="secondary">
        {description}
      </Text>
    </VStack>
  )
}
