import { Card } from '@astryxdesign/core/Card'
import { Center } from '@astryxdesign/core/Center'
import { Heading } from '@astryxdesign/core/Heading'
import { ProgressBar } from '@astryxdesign/core/ProgressBar'
import { Text } from '@astryxdesign/core/Text'
import { useToast } from '@astryxdesign/core/Toast'
import { VStack } from '@astryxdesign/core/VStack'
import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { isApiError } from '../shared/api/client'
import { api } from '../shared/api/endpoints'
import { MESSAGES } from '../shared/messages'
import { useAsync } from '../shared/hooks/useAsync'
import { BrandLogo } from '../shared/ui/BrandLogo'
import { LoadFailed } from '../shared/ui/LoadFailed'
import { NoticeDialog } from '../shared/ui/NoticeDialog'

// 대기열 화면. 지금은 줄을 세우지 않는다: 1초 보여 주고 예매 화면으로 넘긴다.
const WAITING_DISPLAY_MS = 1000

export function WaitingPage() {
  const runId = Number(useParams().runId)
  const navigate = useNavigate()
  const showToast = useToast()
  const [hasFailed, setHasFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [isSoldOut, setIsSoldOut] = useState(false)
  // 공연 이름은 꾸밈이다. 못 받아도 대기 순서 화면은 그대로 보인다(이름 줄만 빠진다).
  const show = useAsync(async () => {
    const current = await api.getCurrentPerformance()
    return current && current.id === runId ? api.getShow(current.showId) : null
  }, [runId])
  const showTitle = show.status === 'ready' ? show.data?.title : undefined

  useEffect(() => {
    let cancelled = false
    const timer = window.setTimeout(async () => {
      try {
        await api.enter(runId)
        if (!cancelled) navigate(`/practice/${runId}/seat`, { replace: true })
      } catch (error) {
        if (cancelled) return
        // 끝났거나 남의 회차면 처음으로 보낸다.
        if (isApiError(error, 'SESSION_EXPIRED', 'TIME_OVER')) {
          navigate('/', { replace: true })
        } else if (isApiError(error, 'SOLD_OUT')) {
          // 들어오기 전에 모든 좌석이 팔려 서버가 회차를 매진으로 끝냈다.
          setIsSoldOut(true)
        } else if (isApiError(error, 'NOT_OPEN_YET')) {
          // 화면 시계가 서버보다 빨랐다. 알리고 상세의 카운트다운으로 돌아간다.
          showToast({ body: MESSAGES.notOpenYet })
          const current = await api.getCurrentPerformance().catch(() => null)
          if (!cancelled) navigate(current ? `/shows/${current.showId}` : '/', { replace: true })
        } else {
          setHasFailed(true)
        }
      }
    }, WAITING_DISPLAY_MS)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [runId, attempt, navigate, showToast])

  return (
    <Center minHeight="100dvh" padding={4}>
      <Card maxWidth={480} width="100%" padding={6}>
        <VStack gap={5}>
          <BrandLogo height={20} />
          {hasFailed ? (
            <LoadFailed
              message={MESSAGES.waiting.failed}
              onRetry={() => {
                setHasFailed(false)
                setAttempt((value) => value + 1)
              }}
            />
          ) : show.status === 'loading' ? (
            <VStack gap={1}>
              <Heading level={1}>{MESSAGES.waiting.checkingTitle}</Heading>
              <Text color="secondary">{MESSAGES.waiting.checkingDescription}</Text>
            </VStack>
          ) : (
            <VStack gap={5}>
              <VStack gap={1}>
                {/* 1단계는 줄을 세우지 않아 순서가 늘 0이다. 차례가 된 제목을 보인다. */}
                <Heading level={1}>{MESSAGES.waiting.turnTitle}</Heading>
                {showTitle && <Text color="secondary">{showTitle}</Text>}
              </VStack>
              <Card variant="muted" padding={5}>
                <VStack gap={3} hAlign="center">
                  <Text color="secondary">{MESSAGES.waiting.rank}</Text>
                  <Text type="display-1" color="accent" weight="bold" hasTabularNumbers>
                    0
                  </Text>
                  <ProgressBar label="대기 진행" isLabelHidden value={100} />
                  <Text color="secondary">{MESSAGES.waiting.waitingCount(0)}</Text>
                </VStack>
              </Card>
              <VStack gap={1}>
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
      <NoticeDialog
        isOpen={isSoldOut}
        title={MESSAGES.soldOut.title}
        lines={[MESSAGES.soldOut.description]}
        actions={[
          { label: MESSAGES.buttons.result, variant: 'secondary', onClick: () => navigate('/me', { replace: true }) },
          {
            label: MESSAGES.buttons.restart,
            onClick: () => navigate(show.status === 'ready' && show.data ? `/shows/${show.data.id}` : '/', { replace: true }),
          },
        ]}
      />
    </Center>
  )
}
