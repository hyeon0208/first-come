import userEvent from '@testing-library/user-event'
import { screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, NetworkError } from '../../shared/api/client'
import { api } from '../../shared/api/endpoints'
import { renderWithTheme } from '../../test/renderWithTheme'
import { SessionProvider, useSession } from '.'

function CurrentUser() {
  const { session } = useSession()
  if (session.status === 'loading') return <p>확인 중</p>
  return <p>{session.user === null ? '사용자 없음' : session.user.nickname}</p>
}

const renderSession = () =>
  renderWithTheme(
    <SessionProvider>
      <CurrentUser />
    </SessionProvider>,
  )

describe('사용자 확인', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('서버에 닿지 못하면 사용자 없음으로 보지 않고, 다시 시도하면 원래 사용자로 이어진다', async () => {
    vi.spyOn(api, 'getMe').mockRejectedValueOnce(new NetworkError('')).mockResolvedValue({ id: 1, nickname: '연습생' })
    renderSession()

    await userEvent.click(await screen.findByText('다시 시도'))

    expect(await screen.findByText('연습생')).toBeInTheDocument()
  })

  it('세션이 없으면(401) 사용자 없음이다', async () => {
    vi.spyOn(api, 'getMe').mockRejectedValue(new ApiError(401, 'UNAUTHENTICATED', ''))
    renderSession()

    expect(await screen.findByText('사용자 없음')).toBeInTheDocument()
  })
})
