import { ClickableCard } from '@astryxdesign/core/ClickableCard'
import { EmptyState } from '@astryxdesign/core/EmptyState'
import { Grid } from '@astryxdesign/core/Grid'
import { Heading } from '@astryxdesign/core/Heading'
import { HStack } from '@astryxdesign/core/HStack'
import { Skeleton } from '@astryxdesign/core/Skeleton'
import { Text } from '@astryxdesign/core/Text'
import { Token } from '@astryxdesign/core/Token'
import { VStack } from '@astryxdesign/core/VStack'
import { api } from '../../shared/api/endpoints'
import { useAsync } from '../../shared/hooks/useAsync'
import { MESSAGES } from '../../shared/messages'
import { LoadFailed } from '../../shared/ui/LoadFailed'
import { PosterBanner, PosterStage } from '../../shared/ui/PosterStage'
import { priceRange } from './priceRange'

const GRID = { minWidth: 280, max: 3 } as const

// 목록: 위 배너 3장, "연습할 수 있는 공연" 아래 썸네일 카드 3개(design 8장).
export function ShowList({ showDate, onSelect }: { showDate: string; onSelect: (showId: number) => void }) {
  const shows = useAsync(api.getShows, [])

  if (shows.status === 'loading') {
    return (
      <VStack gap={8}>
        <Grid columns={GRID} gap={4}>
          {[0, 1, 2].map((index) => (
            <Skeleton key={index} height={240} index={index} />
          ))}
        </Grid>
        <Grid columns={GRID} gap={4}>
          {[0, 1, 2].map((index) => (
            <Skeleton key={index} height={420} index={index} />
          ))}
        </Grid>
      </VStack>
    )
  }
  if (shows.status === 'error') return <LoadFailed message={MESSAGES.shows.failed} onRetry={shows.reload} />
  if (shows.data.length === 0) return <EmptyState title={MESSAGES.shows.empty} />

  return (
    <VStack gap={8}>
      <Grid columns={GRID} gap={4}>
        {shows.data.map((show) => (
          <ClickableCard key={show.id} label={`${show.title} 배너`} onClick={() => onSelect(show.id)} padding={0} variant="transparent">
            <PosterBanner showId={show.id} title={show.title} venueName={show.venueName} dateText={showDate} />
          </ClickableCard>
        ))}
      </Grid>
      <VStack gap={4}>
        <Heading level={2}>연습할 수 있는 공연</Heading>
        <Grid columns={GRID} gap={4}>
          {shows.data.map((show) => (
            <ClickableCard key={show.id} label={show.title} onClick={() => onSelect(show.id)} padding={0} variant="transparent">
              <VStack gap={2}>
                <PosterStage variant="thumbnail" showId={show.id} title={show.title} venueName={show.venueName} dateText={showDate} />
                <Text size="sm" color="accent" weight="semibold">
                  연습 시작 10초 뒤 오픈
                </Text>
                <Text size="base">{show.title}</Text>
                <Text size="sm" weight="bold">
                  {priceRange(show)}
                </Text>
                <HStack>
                  <Token label="난이도 3단계" size="sm" color="blue" />
                </HStack>
              </VStack>
            </ClickableCard>
          ))}
        </Grid>
      </VStack>
    </VStack>
  )
}
