import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { findOpenDialog } from './findOpenDialog'

describe('findOpenDialog', () => {
  it('닫힌 대화상자는 건너뛰고, 나중에 열리는 대화상자를 돌려준다', async () => {
    const { container } = render(
      <>
        <dialog>닫힌 대화상자</dialog>
        <dialog>나중에 열리는 대화상자</dialog>
      </>,
    )
    const [closed, later] = container.querySelectorAll('dialog')
    setTimeout(() => later.setAttribute('open', ''), 50)

    expect(await findOpenDialog()).toBe(later)
    expect(closed).not.toHaveAttribute('open')
  })

  it('대화상자가 끝내 열리지 않으면 실패한다', async () => {
    render(<dialog>닫힌 대화상자</dialog>)

    await expect(findOpenDialog()).rejects.toThrow()
  })
})
