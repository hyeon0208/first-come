import userEvent from '@testing-library/user-event'
import { screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionContext } from '../features/session/sessionContext'
import { ApiError } from '../shared/api/client'
import { api } from '../shared/api/endpoints'
import type { Performance } from '../shared/api/types'
import { renderWithTheme } from '../test/renderWithTheme'
import { HomePage } from './HomePage'

describe('홈 화면', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.spyOn(api, 'getShows').mockResolvedValue([])
    vi.spyOn(api, 'getCurrentPerformance').mockResolvedValue({ id: 7, showId: 1 } as Performance)
  })

  it('"처음부터 다시"를 눌렀는데 회차를 끝내지 못하면 오류를 알리고 진행 중 띠를 남긴다', async () => {
    vi.spyOn(api, 'abandonCurrentPerformance').mockRejectedValue(new ApiError(409, 'SEATS_PAYING', ''))
    const router = createMemoryRouter([{ path: '/', element: <HomePage /> }])
    renderWithTheme(
      <SessionContext.Provider value={{ session: { status: 'ready', user: { id: 1, nickname: '연습생' } }, setUser: () => undefined }}>
        <RouterProvider router={router} />
      </SessionContext.Provider>,
    )

    await userEvent.click(await screen.findByText('처음부터 다시'))

    expect((await screen.findAllByText('예매 진행 중 오류가 발생했습니다.')).length).toBeGreaterThan(0)
    expect(screen.getByText('이미 진행 중인 예매가 있습니다.')).toBeInTheDocument()
  })
})
