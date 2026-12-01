import { afterEach, describe, expect, it, vi } from 'vitest'
import { request } from './client'

describe('request', () => {
  afterEach(() => vi.unstubAllGlobals())

  // 주소가 회차마다 같아서(회차 번호는 머리글), 저장된 지난 회차의 410이 새 회차에 돌아가면 안 된다.
  it('브라우저 캐시를 쓰지 않고 서버에 묻는다', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{"ok":true}', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    await request('/booking/state', { runId: 6 })

    expect(fetchMock).toHaveBeenCalledWith('/api/v1/booking/state', expect.objectContaining({ cache: 'no-store' }))
  })
})
