import { AlertDialog } from '@astryxdesign/core/AlertDialog'
import { Banner } from '@astryxdesign/core/Banner'
import { Button } from '@astryxdesign/core/Button'
import { Calendar } from '@astryxdesign/core/Calendar'
import { Card } from '@astryxdesign/core/Card'
import { Grid, GridSpan } from '@astryxdesign/core/Grid'
import { Heading } from '@astryxdesign/core/Heading'
import { HStack } from '@astryxdesign/core/HStack'
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList'
import { SelectableCard } from '@astryxdesign/core/SelectableCard'
import { Skeleton } from '@astryxdesign/core/Skeleton'
import { Tab, TabList } from '@astryxdesign/core/TabList'
import { Text } from '@astryxdesign/core/Text'
import { Token } from '@astryxdesign/core/Token'
import { useToast } from '@astryxdesign/core/Toast'
import { VStack } from '@astryxdesign/core/VStack'
import { useState } from 'react'
import { useBlocker, useNavigate, useParams } from 'react-router'
import { isInLine, lineView, PracticeLineBox, usePracticeLine } from '../features/practice-line'
import { DifficultyPicker, InProgressBanner, OpenCountdownButton, openCountdownLabel, resumePath } from '../features/practice-start'
import { isApiError } from '../shared/api/client'
import { api } from '../shared/api/endpoints'
import type { Difficulty, Performance, PracticeQueueStatus, Show } from '../shared/api/types'
import { useAsync } from '../shared/hooks/useAsync'
import { useNow } from '../shared/hooks/useNow'
import { MESSAGES } from '../shared/messages'
import { formatTime, formatWon, toIsoDate } from '../shared/time/format'
import { toClientTime } from '../shared/time/serverTime'
import { LoadFailed } from '../shared/ui/LoadFailed'
import { PosterStage } from '../shared/ui/PosterStage'
import { PageFrame } from './PageFrame'
import { expectedShowDate, SHOW_START_TIME } from './usePerformanceDate'

type CalendarDate = NonNullable<Parameters<typeof Calendar>[0]['min']>

// 회차와, 그 회차의 예매 오픈 시각을 화면 시계로 옮긴 값.
interface StartedPerformance {
  performance: Performance
  openAt: number
}

function started(performance: Performance): StartedPerformance {
  return { performance, openAt: toClientTime(performance.openAt, performance.serverNow, Date.now()) }
}

export function ShowDetailPage() {
  const showId = Number(useParams().showId)
  const detail = useAsync(async () => {
    // 줄 상태를 못 읽어도 상세는 보여 준다(줄에 서 있지 않은 것으로 둔다).
    const [show, difficulties, current, queue] = await Promise.all([
      api.getShow(showId),
      api.getDifficulties(),
      api.getCurrentPerformance(),
      api.getPracticeQueue().catch(() => null),
    ])
    return { show, difficulties, current: current ? started(current) : null, queue }
  }, [showId])

  return (
    <PageFrame>
      {detail.status === 'loading' && (
        <Grid columns={{ minWidth: 320, max: 2 }} gap={5}>
          <Skeleton height={520} />
          <Skeleton height={520} index={1} />
        </Grid>
      )}
      {detail.status === 'error' && <LoadFailed message={MESSAGES.shows.failed} onRetry={detail.reload} />}
      {detail.status === 'ready' && <ShowDetail {...detail.data} onChanged={detail.reload} />}
    </PageFrame>
  )
}

function ShowDetail({
  show,
  difficulties,
  current: initialCurrent,
  queue: initialQueue,
  onChanged,
}: {
  show: Show
  difficulties: Awaited<ReturnType<typeof api.getDifficulties>>
  current: StartedPerformance | null
  queue: PracticeQueueStatus | null
  onChanged: () => void
}) {
  const navigate = useNavigate()
  const showToast = useToast()
  const now = useNow()
  const [current, setCurrent] = useState(initialCurrent)
  const line = usePracticeLine(initialQueue)
  const [difficulty, setDifficulty] = useState<Difficulty>(initialCurrent?.performance.difficulty ?? initialQueue?.difficulty ?? 'NORMAL')
  const [isCreating, setIsCreating] = useState(false)
  const [isAskingToLeave, setIsAskingToLeave] = useState(false)
  const [isLeaving, setIsLeaving] = useState(false)

  // 연습 시작 줄: 이 공연의 줄 상자(대기·차례·놓침·빠짐)와, 다른 공연의 줄에 서 있는지.
  const lineHere = line.queue && line.queue.status !== 'NONE' && line.queue.showId === show.id ? line.queue : null
  const lineElsewhere = isInLine(line.queue) && line.queue?.showId !== show.id ? line.queue : null
  const isInLineHere = isInLine(lineHere)
  // 화면이 보여 주는 상태 기준: 화면 시계로 차례가 끝나 "차례 놓침"을 보이면 확인 없이 떠난다.
  const lineHereView = lineHere ? lineView(lineHere, line.turnEndsAt, now) : null
  const isHoldingPlace = lineHereView?.kind === 'waiting' || lineHereView?.kind === 'next' || lineHereView?.kind === 'turn'
  // 줄에 선 채 다른 화면으로 가려 하면 확인을 받는다(design L6).
  const blocker = useBlocker(({ currentLocation, nextLocation }) => isHoldingPlace && currentLocation.pathname !== nextLocation.pathname)

  // 이 공연에서 막 시작해 아직 입장하지 않은 회차만 카운트다운으로 이어 보여 준다. 그 밖의 진행 중 회차는 띠로 알린다.
  const mine = current && current.performance.showId === show.id && current.performance.enteredAt === null ? current : null
  const other = current && !mine ? current : null
  const showDate = mine ? toIsoDate(mine.performance.startAt) : expectedShowDate()
  const showTime = mine ? formatTime(mine.performance.startAt) : SHOW_START_TIME
  // 공연일 하나만 고를 수 있고 이미 골라져 있다.
  const calendarDate = showDate as CalendarDate

  // 연습 시작·차례에서 연습 시작·다시 줄 서기가 모두 이 요청 하나다. 자리가 없으면 서버가 줄에 세운다.
  async function start() {
    setIsCreating(true)
    try {
      const result = await api.startPractice(show.id, lineHere?.difficulty ?? difficulty)
      if (result.kind === 'created') {
        line.setQueue(null)
        setCurrent(started(result.performance))
      } else {
        line.setQueue(result.queue)
        if (result.queue.difficulty) setDifficulty(result.queue.difficulty)
      }
    } catch (error) {
      if (isApiError(error, 'ALREADY_IN_PROGRESS')) onChanged()
      else showToast({ body: MESSAGES.generalError, type: 'error' })
    } finally {
      setIsCreating(false)
    }
  }

  async function confirmLeave() {
    setIsLeaving(true)
    try {
      await api.leavePracticeQueue()
      line.setQueue(null)
      setIsAskingToLeave(false)
      if (blocker.state === 'blocked') blocker.proceed()
    } catch {
      showToast({ body: MESSAGES.generalError, type: 'error' })
    } finally {
      setIsLeaving(false)
    }
  }

  async function leaveOtherLine() {
    try {
      await api.leavePracticeQueue()
      line.setQueue(null)
    } catch {
      showToast({ body: MESSAGES.generalError, type: 'error' })
    }
  }

  async function restart() {
    try {
      await api.abandonCurrentPerformance()
      setCurrent(null)
    } catch {
      showToast({ body: MESSAGES.generalError, type: 'error' })
    }
  }

  return (
    <Grid columns={{ minWidth: 340, max: 3 }} gap={6} align="start">
      <GridSpan columns={2}>
        <ShowInfo show={show} showDate={showDate} showTime={showTime} openAt={mine?.openAt ?? null} />
      </GridSpan>
      <GridSpan style={{ position: 'sticky', top: 'var(--spacing-4)' }}>
        <Card padding={5}>
          <VStack gap={4}>
            {other && <InProgressBanner onResume={() => navigate(resumePath(other.performance))} onRestart={restart} />}
            {lineElsewhere && (
              <Banner
                status="info"
                title={MESSAGES.practiceLine.otherShow}
                collapsible={false}
                endContent={
                  <HStack gap={2}>
                    <Button label={MESSAGES.buttons.goToLine} size="sm" variant="primary" onClick={() => navigate(`/shows/${lineElsewhere.showId}`)} />
                    <Button label={MESSAGES.buttons.leaveLine} size="sm" onClick={leaveOtherLine} />
                  </HStack>
                }
              />
            )}
            <Calendar mode="single" value={calendarDate} min={calendarDate} max={calendarDate} focusDate={calendarDate} />
            <SelectableCard label={showTime} isSelected onChange={() => undefined} padding={2}>
              <Text weight="semibold">{showTime}</Text>
            </SelectableCard>
            <Text color="secondary">{MESSAGES.noSeatCount}</Text>
            <DifficultyPicker
              difficulties={difficulties}
              value={lineHere?.difficulty ?? difficulty}
              isLocked={isCreating || current !== null || isInLineHere}
              onChange={setDifficulty}
            />
            {lineHere ? (
              <PracticeLineBox
                view={lineHereView}
                isUnstable={line.isUnstable}
                isStarting={isCreating}
                onStart={start}
                onRejoin={start}
                onLeave={() => setIsAskingToLeave(true)}
              />
            ) : (
              <OpenCountdownButton
                openAt={mine?.openAt ?? null}
                isCreating={isCreating}
                isDisabled={other !== null || lineElsewhere !== null}
                onStart={start}
                onBook={() => mine && navigate(`/practice/${mine.performance.id}/waiting`)}
              />
            )}
          </VStack>
        </Card>
      </GridSpan>
      <AlertDialog
        isOpen={isAskingToLeave || blocker.state === 'blocked'}
        onOpenChange={(isOpen) => {
          if (isOpen) return
          setIsAskingToLeave(false)
          if (blocker.state === 'blocked') blocker.reset()
        }}
        title={MESSAGES.practiceLine.leave.title}
        description={MESSAGES.practiceLine.leave.description}
        cancelLabel={MESSAGES.practiceLine.leave.cancel}
        actionLabel={MESSAGES.practiceLine.leave.action}
        isActionLoading={isLeaving}
        onAction={confirmLeave}
      />
    </Grid>
  )
}

function ShowInfo({ show, showDate, showTime, openAt }: { show: Show; showDate: string; showTime: string; openAt: number | null }) {
  const [tab, setTab] = useState('info')
  return (
    <VStack gap={4}>
      <PosterStage variant="detail" showId={show.id} title={show.title} venueName={show.venueName} dateText={`${showDate.replaceAll('-', '.')} ${showTime}`} />
      <VStack gap={1}>
        <Heading level={1}>{show.title}</Heading>
        <Text color="secondary">{show.venueName}</Text>
      </VStack>
      <TabList value={tab} onChange={setTab} size="sm">
        <Tab value="info" label="공연 정보" />
        <Tab value="price" label="가격" />
        <Tab value="guide" label="예매 안내" />
      </TabList>
      <OpenNotice openAt={openAt} />
      {tab === 'info' && (
        <MetadataList columns="single">
          <MetadataListItem label="장소">{show.venueName}</MetadataListItem>
          <MetadataListItem label="기간">{showDate.replaceAll('-', '.')}</MetadataListItem>
          <MetadataListItem label="시간">{`${showTime} (${show.runningMinutes}분)`}</MetadataListItem>
          <MetadataListItem label="연령">{show.ageLimit}</MetadataListItem>
        </MetadataList>
      )}
      {tab === 'price' && (
        <MetadataList columns="single">
          {uniquePrices(show).map((price) => (
            <MetadataListItem key={price.name} label={price.name}>
              {formatWon(price.price)}
            </MetadataListItem>
          ))}
        </MetadataList>
      )}
      {tab === 'guide' && (
        <MetadataList columns="single">
          <MetadataListItem label="좌석 선택 시간">10분</MetadataListItem>
          <MetadataListItem label="가선점">7분 (좌석은 누르는 순간 가선점)</MetadataListItem>
          <MetadataListItem label="예매 가능 시간">7분</MetadataListItem>
          <MetadataListItem label="매수 제한">1인 4매</MetadataListItem>
          <MetadataListItem label="동시 연습">{MESSAGES.guide.limit}</MetadataListItem>
          <MetadataListItem label="대기순서">{MESSAGES.guide.queue}</MetadataListItem>
          <MetadataListItem label="매진">{MESSAGES.guide.soldOut}</MetadataListItem>
        </MetadataList>
      )}
    </VStack>
  )
}

// 예매 오픈 칸: "일반 예매 / 연습 시작 10초 뒤". 카운트다운 중에는 버튼과 같은 숫자를 보여 준다.
function OpenNotice({ openAt }: { openAt: number | null }) {
  const now = useNow()
  const text = openAt === null ? '연습 시작 10초 뒤' : now < openAt ? openCountdownLabel(openAt - now) : '예매 오픈'
  return (
    <Card padding={4}>
      <VStack gap={1}>
        <Text size="sm" color="secondary">
          일반 예매
        </Text>
        <HStack gap={2} align="center">
          <Text size="base" weight="bold" color="accent" hasTabularNumbers>
            {text}
          </Text>
          {openAt !== null && now < openAt && <Token label="오픈 임박" size="sm" color="gray" />}
        </HStack>
      </VStack>
    </Card>
  )
}

// 전석 공연은 두 등급의 이름과 가격이 같다. 같은 이름은 한 줄로 보여 준다.
function uniquePrices(show: Show) {
  return show.seatPrices.filter((price, index, prices) => prices.findIndex((other) => other.name === price.name) === index)
}
