import { act, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PracticeQueueStatus } from '../../shared/api/types'
import { MESSAGES } from '../../shared/messages'
import { renderWithTheme } from '../../test/renderWithTheme'
import { lineProgress, lineView } from './lineState'
import { PracticeLineBox } from './PracticeLineBox'

const base: PracticeQueueStatus = {
  status: 'WAITING',
  position: 38,
  aheadCount: 37,
  initialPosition: 50,
  estimatedWaitSeconds: 220,
  turnExpiresAt: null,
  serverNow: '2026-12-01T10:00:00',
  showId: 1,
  difficulty: 'HARD',
}

describe('줄 상태', () => {
  it('앞 인원이 0명이면 다음 차례, 차례가 화면 시계로 끝났으면 차례 놓침으로 본다', () => {
    expect(lineView({ ...base, position: 1, aheadCount: 0 }, null, 0)).toEqual({ kind: 'next' })
    expect(lineView({ ...base, status: 'TURN', position: null, aheadCount: null }, 5_000, 4_999)).toEqual({ kind: 'turn', endsAt: 5_000 })
    expect(lineView({ ...base, status: 'TURN', position: null, aheadCount: null }, 5_000, 5_000)).toEqual({ kind: 'missed' })
    expect(lineView({ ...base, status: 'NONE' }, null, 0)).toBeNull()
  })

  it('진행 막대는 처음 순서에서 온 만큼이고, 처음부터 1번이면 가득 찬다', () => {
    expect(lineProgress(50, 38)).toBeCloseTo((12 / 49) * 100)
    expect(lineProgress(1, 1)).toBe(100)
  })

  it('예상 대기는 1분 단위로 올리고, 1분 아래는 "1분 안", 모르면 그렇게 적는다', () => {
    expect(MESSAGES.practiceLine.ahead(37, 220)).toBe('내 앞 37명 · 예상 대기 약 4분')
    expect(MESSAGES.practiceLine.ahead(2, 59)).toBe('내 앞 2명 · 예상 대기 1분 안')
    expect(MESSAGES.practiceLine.ahead(1_200, null)).toBe('내 앞 1,200명 · 예상 시간을 아직 알 수 없어요')
  })
})

describe('PracticeLineBox', () => {
  beforeEach(() => vi.useFakeTimers({ now: 1_000_000, shouldAdvanceTime: true }))
  afterEach(() => vi.useRealTimers())

  const handlers = () => ({ onStart: vi.fn(), onRejoin: vi.fn(), onLeave: vi.fn() })

  it('대기: 나의 순서와 앞 인원·예상 대기를 보이고, 줄 나가기를 누를 수 있다', async () => {
    const on = handlers()
    renderWithTheme(<PracticeLineBox view={lineView(base, null, 0)} isUnstable={false} isStarting={false} {...on} />)
    expect(screen.getByText('연습 자리가 모두 차서 줄을 섰어요')).toBeInTheDocument()
    expect(screen.getByText('38')).toBeInTheDocument()
    expect(screen.getByText('내 앞 37명 · 예상 대기 약 4분')).toBeInTheDocument()
    expect(screen.getByText('다른 화면으로 가면 줄에서 빠져요.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '줄 나가기' }))
    expect(on.onLeave).toHaveBeenCalledOnce()
  })

  it('차례: 남은 시간을 세고, 탭 제목 앞에 "(차례)"를 붙이며, 연습 시작을 누를 수 있다', async () => {
    document.title = '선착순 연습장'
    const on = handlers()
    const { unmount } = renderWithTheme(
      <PracticeLineBox view={{ kind: 'turn', endsAt: 1_000_000 + 30_000 }} isUnstable={false} isStarting={false} {...on} />,
    )
    expect(screen.getByText('차례가 되었어요')).toBeInTheDocument()
    expect(screen.getByText('0:30 안에 연습을 시작해 주세요.')).toBeInTheDocument()
    expect(document.title).toBe('(차례) 선착순 연습장')

    act(() => vi.advanceTimersByTime(3_000))
    expect(screen.getByText('0:27 안에 연습을 시작해 주세요.')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: '연습 시작' }))
    expect(on.onStart).toHaveBeenCalledOnce()
    unmount()
    expect(document.title).toBe('선착순 연습장')
  })

  it('차례 놓침과 줄에서 빠짐은 이유를 보이고 "다시 줄 서기"만 있다', async () => {
    const on = handlers()
    const { rerender } = renderWithTheme(<PracticeLineBox view={{ kind: 'missed' }} isUnstable={false} isStarting={false} {...on} />)
    expect(screen.getByText('30초 안에 시작하지 않아 다음 분께 자리가 넘어갔어요.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '줄 나가기' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '다시 줄 서기' }))
    expect(on.onRejoin).toHaveBeenCalledOnce()

    rerender(<PracticeLineBox view={{ kind: 'removed' }} isUnstable={false} isStarting={false} {...on} />)
    expect(screen.getByText('오랫동안 응답이 없어 자리가 정리되었어요.')).toBeInTheDocument()
  })

  it('연결이 불안정하면 마지막 값을 둔 채 안내를 덧붙인다', () => {
    renderWithTheme(<PracticeLineBox view={lineView(base, null, 0)} isUnstable isStarting={false} {...handlers()} />)
    expect(screen.getByText('38')).toBeInTheDocument()
    expect(screen.getByText('연결이 원활하지 않아요. 다시 연결하는 중…')).toBeInTheDocument()
  })
})
