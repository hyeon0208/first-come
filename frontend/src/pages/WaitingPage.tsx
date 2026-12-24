import { AlertDialog } from '@astryxdesign/core/AlertDialog'
import { Card } from '@astryxdesign/core/Card'
import { Center } from '@astryxdesign/core/Center'
import { Heading } from '@astryxdesign/core/Heading'
import { ProgressBar } from '@astryxdesign/core/ProgressBar'
import { Text } from '@astryxdesign/core/Text'
import { useToast } from '@astryxdesign/core/Toast'
import { VStack } from '@astryxdesign/core/VStack'
import { useEffect, useRef, useState } from 'react'
import { useBlocker, useNavigate, useParams } from 'react-router'
import { isApiError } from '../shared/api/client'
import { api } from '../shared/api/endpoints'
import type { QueueState } from '../shared/api/types'
import { MESSAGES } from '../shared/messages'
import { useAsync } from '../shared/hooks/useAsync'
import { useSoldOutRecordLine } from '../shared/hooks/useSoldOutRecordLine'
import { BrandLogo } from '../shared/ui/BrandLogo'
import { LoadFailed } from '../shared/ui/LoadFailed'
import { NoticeDialog } from '../shared/ui/NoticeDialog'

// 대기순서를 다시 묻는 간격. 응답을 받은 뒤에 다음 차례를 잡아 요청이 겹치지 않는다.
const QUEUE_POLL_MS = 1000
// 조회가 이만큼 이어서 실패하면 연결 불안정을 알린다.
const UNSTABLE_AFTER_FAILURES = 3

type Ended = 'soldOut' | 'sessionExpired' | null

// 회차 안 대기열. 들어오자마자 줄에 서고(예매하기를 누른 것), 대기순서가 0이 되면 좌석 화면으로 넘어간다.
// 새로고침하거나 다시 들어오면 줄 맨 뒤로 간다. 숫자는 서버가 준 값을 그대로 보여 주고 사이를 꾸며 채우지 않는다.
export function WaitingPage() {
  const runId = Number(useParams().runId)
  const navigate = useNavigate()
  const showToast = useToast()
  const [queue, setQueue] = useState<QueueState | null>(null)
  const [hasFailed, setHasFailed] = useState(false)
  const [isUnstable, setIsUnstable] = useState(false)
  const [ended, setEnded] = useState<Ended>(null)
  const soldOutRecordLine = useSoldOutRecordLine(runId, ended === 'soldOut')
  const [attempt, setAttempt] = useState(0)
  const [isLeaving, setIsLeaving] = useState(false)
  // 이 탭에서 이 회차의 줄에 선 적이 있는가(새로고침·재접속으로 다시 선 것인가).
  const [isRejoined, setIsRejoined] = useState(false)
  // 좌석 화면으로 넘어가거나 회차가 끝난 뒤에는 나가기를 묻지 않는다.
  const canLeave = useRef(false)
  // "예매 종료하기"를 누른 뒤에는 대기순서 응답을 버린다(그사이 입장 응답이 와도 좌석 화면으로 가지 않는다).
  const leaving = useRef(false)
  // 공연 이름은 꾸밈이다. 못 받아도 대기 순서 화면은 그대로 보인다(이름 줄만 빠진다).
  const show = useAsync(async () => {
    const current = await api.getCurrentPerformance()
    return current && current.id === runId ? api.getShow(current.showId) : null
  }, [runId])
  const showTitle = show.status === 'ready' ? show.data?.title : undefined
  const detailPath = show.status === 'ready' && show.data ? `/shows/${show.data.id}` : '/'

  useEffect(() => {
    let cancelled = false
    let timer = 0
    let failures = 0

    const goToSeat = () => {
      canLeave.current = true
      navigate(`/practice/${runId}/seat`, { replace: true })
    }
    const end = (kind: Exclude<Ended, null>) => {
      canLeave.current = true
      setEnded(kind)
    }
    // 회차가 끝났으면 알리고 참을 돌려준다.
    const endIfOver = (error: unknown): boolean => {
      if (isApiError(error, 'SOLD_OUT')) end('soldOut')
      else if (isApiError(error, 'SESSION_EXPIRED', 'TIME_OVER')) end('sessionExpired')
      else return false
      return true
    }
    const apply = (state: QueueState) => {
      setQueue(state)
      if (state.status === 'ENTERED') goToSeat()
      else timer = window.setTimeout(poll, QUEUE_POLL_MS)
    }
    const poll = async () => {
      try {
        const state = await api.getQueue(runId)
        if (cancelled || leaving.current) return
        failures = 0
        setIsUnstable(false)
        apply(state)
      } catch (error) {
        if (cancelled || leaving.current || endIfOver(error)) return
        failures += 1
        if (failures >= UNSTABLE_AFTER_FAILURES) setIsUnstable(true)
        timer = window.setTimeout(poll, QUEUE_POLL_MS)
      }
    }
    const join = async () => {
      try {
        const state = await api.enter(runId)
        if (cancelled || leaving.current) return
        setIsRejoined(markJoined(runId))
        apply(state)
      } catch (error) {
        if (cancelled || leaving.current || endIfOver(error)) return
        if (isApiError(error, 'NOT_OPEN_YET')) {
          // 화면 시계가 서버보다 빨랐다. 알리고 상세의 카운트다운으로 돌아간다.
          showToast({ body: MESSAGES.notOpenYet })
          const current = await api.getCurrentPerformance().catch(() => null)
          if (cancelled) return
          canLeave.current = true
          navigate(current ? `/shows/${current.showId}` : '/', { replace: true })
        } else {
          setHasFailed(true)
        }
      }
    }
    void join()
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [runId, attempt, navigate, showToast])

  // 로고를 누르거나 브라우저 뒤로 가기를 하면 예매를 종료할지 묻는다.
  const blocker = useBlocker(() => !canLeave.current)
  const isAskingToLeave = blocker.state === 'blocked'

  async function confirmLeave() {
    leaving.current = true
    setIsLeaving(true)
    await api.abandonCurrentPerformance().catch(() => undefined)
    canLeave.current = true
    if (blocker.state === 'blocked') blocker.proceed()
  }

  const leaveEnded = (to: string) => navigate(to, { replace: true })
  const isWaiting = queue?.status === 'WAITING'
  const progress = queue && queue.initialPosition > 0 ? ((queue.initialPosition - queue.position) / queue.initialPosition) * 100 : 100

  return (
    <Center minHeight="100dvh" padding={4}>
      <Card maxWidth={480} width="100%" padding={6}>
        <VStack gap={5}>
          <button type="button" onClick={() => navigate(detailPath)} aria-label={MESSAGES.exit.action} style={{ all: 'unset', cursor: 'pointer' }}>
            <BrandLogo height={20} />
          </button>
          {hasFailed ? (
            <LoadFailed
              message={MESSAGES.waiting.failed}
              onRetry={() => {
                setHasFailed(false)
                setAttempt((value) => value + 1)
              }}
            />
          ) : queue === null ? (
            <VStack gap={1}>
              <Heading level={1}>{MESSAGES.waiting.checkingTitle}</Heading>
              <Text color="secondary">{MESSAGES.waiting.checkingDescription}</Text>
            </VStack>
          ) : (
            <VStack gap={5}>
              <VStack gap={1}>
                <Heading level={1}>{isWaiting ? MESSAGES.waiting.waitingTitle : MESSAGES.waiting.turnTitle}</Heading>
                {showTitle && <Text color="secondary">{showTitle}</Text>}
              </VStack>
              <Card variant="muted" padding={5}>
                <VStack gap={3} hAlign="center">
                  <Text color="secondary">{MESSAGES.waiting.rank}</Text>
                  <Text type="display-1" color="accent" weight="bold" hasTabularNumbers>
                    {Math.max(queue.position, 0).toLocaleString('ko-KR')}
                  </Text>
                  {/* 매진으로 줄에서 빠지면 숫자와 막대는 멈추고 막대가 회색이 된다. */}
                  <ProgressBar label={MESSAGES.waiting.progressLabel} isLabelHidden value={progress} variant={ended === 'soldOut' ? 'neutral' : undefined} />
                  <Text color="secondary">{MESSAGES.waiting.waitingCount(queue.waitingCount)}</Text>
                </VStack>
              </Card>
              {isUnstable && (
                <Text size="sm" color="secondary" role="status">
                  {MESSAGES.waiting.unstable}
                </Text>
              )}
              <VStack gap={1}>
                {isWaiting && (
                  <Text size="sm" color="secondary">
                    {(isRejoined ? MESSAGES.waiting.rejoined : MESSAGES.waiting.pressed)(queue.pressedSeconds, queue.lineNumber)}
                  </Text>
                )}
                {MESSAGES.waiting.notices.map((notice) => (
                  <Text key={notice} size="sm" color="secondary">
                    {`· ${notice}`}
                  </Text>
                ))}
              </VStack>
            </VStack>
          )}
        </VStack>
      </Card>
      <AlertDialog
        isOpen={isAskingToLeave}
        onOpenChange={(isOpen) => !isOpen && blocker.state === 'blocked' && blocker.reset()}
        title={MESSAGES.exit.title}
        description={MESSAGES.exit.description}
        cancelLabel={MESSAGES.exit.cancel}
        actionLabel={MESSAGES.exit.action}
        isActionLoading={isLeaving}
        onAction={confirmLeave}
      />
      <NoticeDialog
        isOpen={ended === 'soldOut'}
        title={MESSAGES.soldOut.title}
        lines={soldOutRecordLine ? [MESSAGES.soldOut.description, soldOutRecordLine] : [MESSAGES.soldOut.description]}
        actions={[
          { label: MESSAGES.buttons.result, variant: 'secondary', onClick: () => leaveEnded('/me') },
          { label: MESSAGES.buttons.restart, onClick: () => leaveEnded(detailPath) },
        ]}
      />
      <NoticeDialog
        isOpen={ended === 'sessionExpired'}
        title={MESSAGES.sessionExpired}
        actions={[{ label: MESSAGES.buttons.confirm, onClick: () => leaveEnded(detailPath) }]}
      />
    </Center>
  )
}

// 이 탭에서 이 회차의 줄에 선 것을 적어 두고, 전에도 선 적이 있었는지 돌려준다. 적지 못해도(저장소를 못 쓰는 환경) 화면은 그대로 돈다.
function markJoined(runId: number): boolean {
  const key = `queue-joined-${runId}`
  try {
    const wasJoined = window.sessionStorage.getItem(key) !== null
    window.sessionStorage.setItem(key, '1')
    return wasJoined
  } catch {
    return false
  }
}
