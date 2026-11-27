import { screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../shared/api/client'
import { api } from '../shared/api/endpoints'
import { renderWithTheme } from '../test/renderWithTheme'
import { WaitingPage } from './WaitingPage'

function renderWaiting() {
  const router = createMemoryRouter([{ path: '/practice/:runId/waiting', element: <WaitingPage /> }], {
    initialEntries: ['/practice/7/waiting'],
  })
  return renderWithTheme(<RouterProvider router={router} />)
}

describe('대기열 화면', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    // 1초 뒤 입장 요청은 이 테스트의 관심이 아니다. 끝나지 않게 둔다.
    vi.spyOn(api, 'enter').mockReturnValue(new Promise(() => undefined))
  })

  it('공연 이름을 받으면 차례 제목, 공연 이름, 대기 순서를 보인다', async () => {
    vi.spyOn(api, 'getCurrentPerformance').mockResolvedValue({ id: 7, showId: 1 } as Awaited<ReturnType<typeof api.getCurrentPerformance>>)
    vi.spyOn(api, 'getShow').mockResolvedValue({ id: 1, title: '첫눈 공연' } as Awaited<ReturnType<typeof api.getShow>>)
    renderWaiting()

    expect(await screen.findByRole('heading', { name: '고객님의 순서입니다. 예매를 진행해주세요!' })).toBeInTheDocument()
    expect(screen.getByText('첫눈 공연')).toBeInTheDocument()
    expect(screen.getByText('나의 대기순서')).toBeInTheDocument()
    expect(screen.getByText('현재 대기인원 0명')).toBeInTheDocument()
  })

  it('공연 이름 요청이 실패해도 "확인 중"에 머물지 않고 대기 순서를 보인다', async () => {
    vi.spyOn(api, 'getCurrentPerformance').mockRejectedValue(new Error('network'))
    renderWaiting()

    expect(await screen.findByRole('heading', { name: '고객님의 순서입니다. 예매를 진행해주세요!' })).toBeInTheDocument()
    expect(screen.getByText('나의 대기순서')).toBeInTheDocument()
    expect(screen.queryByText('대기 순서를 확인 중이에요.')).not.toBeInTheDocument()
  })

  it('들어오기 전에 회차가 매진으로 끝났으면(입장이 SOLD_OUT으로 거절됨) 매진 안내를 띄운다', async () => {
    vi.spyOn(api, 'getCurrentPerformance').mockResolvedValue(null)
    vi.spyOn(api, 'enter').mockRejectedValue(new ApiError(409, 'SOLD_OUT', ''))
    renderWaiting()

    // 닫힌 대화상자도 글자는 문서에 있다. 열렸는지는 버튼이 보이는지로 확인한다(입장 요청은 1초 뒤에 나간다).
    expect(await screen.findByRole('button', { name: '결과 보기' }, { timeout: 3_000 })).toBeInTheDocument()
    expect(screen.getByText('티켓 판매 완료')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '처음부터 다시' })).toBeInTheDocument()
  })
})
