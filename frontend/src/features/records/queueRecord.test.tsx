import { screen, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CompletePage } from '../../pages/CompletePage'
import { ApiError } from '../../shared/api/client'
import { api } from '../../shared/api/endpoints'
import type { PracticeRecord, Reservation } from '../../shared/api/types'
import { MESSAGES } from '../../shared/messages'
import { renderWithTheme } from '../../test/renderWithTheme'
import { SessionContext } from '../session/sessionContext'
import { RecordTable } from './RecordTable'

// 결과에 남은 누른 시각과 줄 번호(design 4장 "결과 화면의 누른 시각·줄 번호").
const record = (overrides: Partial<PracticeRecord> = {}): PracticeRecord => ({
  id: 1,
  performanceId: 7,
  showTitle: '첫눈 공연',
  difficulty: 'HARD',
  result: 'SUCCESS',
  elapsedSeconds: 72,
  pressedSeconds: 0.42,
  lineNumber: 12_340,
  endedAt: '2026-11-28T13:40:00',
  ...overrides,
})

function renderComplete() {
  const router = createMemoryRouter([{ path: '/practice/:runId/complete', element: <CompletePage /> }], {
    initialEntries: ['/practice/7/complete?showId=1'],
  })
  renderWithTheme(
    <SessionContext.Provider value={{ session: { status: 'ready', user: { id: 1, nickname: '연습생' } }, setUser: () => undefined }}>
      <RouterProvider router={router} />
    </SessionContext.Provider>,
  )
}

describe('같은 값은 어느 화면에서나 같은 숫자로 보인다', () => {
  // 반올림 경계(셋째 자리 5), 1분을 넘는 값, 작은 줄 번호와 여섯 자리 줄 번호.
  it.each([
    [0.42, 12_340],
    [2.1, 56_825],
    [1.005, 3],
    [0.425, 1_001],
    [125.3, 291_121],
  ])('누른 시각 %s초, 줄 번호 %s번', (pressedSeconds, lineNumber) => {
    const waitingLine = MESSAGES.waiting.pressed(pressedSeconds, lineNumber)
    const [, seconds, number] = /오픈 뒤 ([\d.]+)초에 ([\d,]+)번째로/.exec(waitingLine) ?? []
    expect(seconds).toMatch(/^\d+\.\d{2}$/)

    expect(MESSAGES.waiting.rejoined(pressedSeconds, lineNumber)).toBe(`오픈 뒤 ${seconds}초에 ${number}번째로 다시 줄을 섰어요.`)
    expect(MESSAGES.soldOut.record(pressedSeconds, lineNumber)).toBe(`누른 시각 오픈 뒤 ${seconds}초 · 줄 번호 ${number}번`)

    renderWithTheme(<RecordTable records={[record({ pressedSeconds, lineNumber })]} />)
    const row = screen.getAllByRole('row')[1]
    expect(within(row).getByText(`${seconds}초`)).toBeInTheDocument()
    expect(within(row).getByText(`${number}번`)).toBeInTheDocument()
  })
})

describe('내 예매 표', () => {
  it('"결과"와 "걸린 시간" 사이에 "오픈 뒤 누른 시각", "줄 번호" 열이 있다', () => {
    renderWithTheme(<RecordTable records={[record()]} />)

    expect(screen.getAllByRole('columnheader').map((header) => header.textContent)).toEqual([
      '끝난 시각',
      '공연',
      '난이도',
      '결과',
      '오픈 뒤 누른 시각',
      '줄 번호',
      '걸린 시간',
    ])
  })

  it('줄에 선 적이 없는 회차(이 기능 전에 끝난 회차 포함)는 두 칸 모두 "—"이고 "기록 없음"으로 읽힌다', () => {
    renderWithTheme(<RecordTable records={[record({ result: 'TIMEOUT', pressedSeconds: null, lineNumber: null })]} />)

    const blanks = within(screen.getAllByRole('row')[1]).getAllByRole('img', { name: '기록 없음' })
    expect(blanks).toHaveLength(2)
    blanks.forEach((blank) => expect(blank).toHaveTextContent('—'))
  })
})

describe('예매 완료', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.spyOn(api, 'getReservation').mockResolvedValue({ reservationNo: 'T0000000001', seats: [{ name: '1층 A구역 1열 1번' }], amount: 123_000 } as Reservation)
  })

  it('정보 목록의 난이도 아래에 누른 시각과 줄 번호 두 줄을 보인다', async () => {
    vi.spyOn(api, 'getRecord').mockResolvedValue(record())
    renderComplete()

    expect(await screen.findByText('오픈 뒤 0.42초')).toBeInTheDocument()
    expect(screen.getByText('12,340번')).toBeInTheDocument()
    const labels = screen.getAllByRole('term').map((term) => term.textContent)
    expect(labels.slice(labels.indexOf('난이도'), labels.indexOf('난이도') + 3)).toEqual(['난이도', '누른 시각', '줄 번호'])
  })

  it('예매 데이터가 지워진 뒤에도 두 줄은 남는다(예매번호·좌석·결제금액만 빠진다)', async () => {
    vi.spyOn(api, 'getRecord').mockResolvedValue(record())
    vi.spyOn(api, 'getReservation').mockRejectedValue(new ApiError(404, 'RESERVATION_NOT_FOUND', ''))
    renderComplete()

    expect(await screen.findByText('오픈 뒤 0.42초')).toBeInTheDocument()
    expect(screen.getByText('12,340번')).toBeInTheDocument()
    expect(screen.queryByText('예매번호')).not.toBeInTheDocument()
  })

  it('값이 없는 회차(이 기능 전에 끝난 회차)는 두 줄을 뺀다', async () => {
    vi.spyOn(api, 'getRecord').mockResolvedValue(record({ pressedSeconds: null, lineNumber: null }))
    renderComplete()

    expect(await screen.findByText('난이도')).toBeInTheDocument()
    expect(screen.queryByText('누른 시각')).not.toBeInTheDocument()
    expect(screen.queryByText('줄 번호')).not.toBeInTheDocument()
  })
})
