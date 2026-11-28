import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { Seat } from '../../shared/api/types'
import { renderWithTheme } from '../../test/renderWithTheme'
import { PricePanel } from './PricePanel'

function seat(seatId: number, grade: 'R' | 'S', price: number): Seat {
  return { seatId, floor: 1, block: 'A', rowNo: 1, seatNo: seatId, name: `1층 A구역 1열 ${seatId}번`, grade, gradeName: `${grade}석`, price }
}

// 검사 환경에는 한국어 문구 묶음이 없어 수량 버튼 이름이 영어다(앱에서는 "R석 일반 수량 증가·감소", e2e가 확인한다).
const PLUS = 'Increment R석 일반 수량'
const MINUS = 'Decrement R석 일반 수량'

const SEATS = [seat(1, 'R', 132_000), seat(2, 'R', 132_000), seat(400, 'S', 99_000)]

describe('PricePanel (design 화면 6)', () => {
  it('기본: 들어오면 수량이 선점한 좌석의 등급별 수로 채워져 있고 +는 꺼지고 −는 켜진다', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined)
    renderWithTheme(<PricePanel seats={SEATS} onBack={vi.fn()} onSubmit={onSubmit} />)

    expect(screen.getByText('2/2')).toBeInTheDocument()
    expect(screen.getByText('1/1')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: PLUS })).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByRole('button', { name: MINUS })).not.toHaveAttribute('aria-disabled', 'true')
    const book = screen.getByRole('button', { name: '3매 예매하기' })
    expect(book).not.toHaveAttribute('aria-disabled', 'true')

    await userEvent.click(book)

    expect(onSubmit).toHaveBeenCalledWith([
      { grade: 'R', quantity: 2 },
      { grade: 'S', quantity: 1 },
    ])
  })

  it('수량 모자람: −로 줄이면 "k/N"에 "예매하기"가 꺼지고, +로 채우면 돌아온다', async () => {
    renderWithTheme(<PricePanel seats={SEATS} onBack={vi.fn()} onSubmit={vi.fn()} />)

    await userEvent.click(screen.getByRole('button', { name: MINUS }))

    expect(screen.getByText('1/2')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '예매하기' })).toHaveAttribute('aria-disabled', 'true')

    await userEvent.click(screen.getByRole('button', { name: PLUS }))

    expect(screen.getByText('2/2')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '3매 예매하기' })).not.toHaveAttribute('aria-disabled', 'true')
  })
})
