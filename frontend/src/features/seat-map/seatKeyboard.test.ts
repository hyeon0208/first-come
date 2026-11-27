import { describe, expect, it } from 'vitest'
import { nextSeatId, type PlacedSeat } from './seatKeyboard'

// 3열 × 3석. 가운데(5)에서 시작한다. 좌석 간격 16.
//  1 2 3
//  4 5 6
//  7 8 9
const GRID: PlacedSeat[] = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((seatId) => ({ seatId, x: ((seatId - 1) % 3) * 16, y: Math.floor((seatId - 1) / 3) * 16 }))

describe('좌석 방향키 이동', () => {
  it('네 방향으로 바로 옆 좌석에 간다', () => {
    expect(nextSeatId(GRID, 5, 'ArrowRight')).toBe(6)
    expect(nextSeatId(GRID, 5, 'ArrowLeft')).toBe(4)
    expect(nextSeatId(GRID, 5, 'ArrowUp')).toBe(2)
    expect(nextSeatId(GRID, 5, 'ArrowDown')).toBe(8)
  })

  it('그 방향에 좌석이 없으면 제자리다', () => {
    expect(nextSeatId(GRID, 3, 'ArrowRight')).toBeNull()
    expect(nextSeatId(GRID, 1, 'ArrowUp')).toBeNull()
  })

  it('선택할 수 없는 좌석을 뺀 목록에서는 그 좌석을 건너뛴다', () => {
    const withoutSix = GRID.filter((seat) => seat.seatId !== 6)
    // 오른쪽 바로 옆(6)이 없으면 같은 줄을 벗어난 가장 가까운 좌석(3 또는 9)으로 간다.
    expect([3, 9]).toContain(nextSeatId(withoutSix, 5, 'ArrowRight'))
  })

  it('같은 줄의 먼 좌석보다 대각선의 가까운 좌석을 고르지 않는다(같은 줄을 먼저)', () => {
    const row: PlacedSeat[] = [
      { seatId: 1, x: 0, y: 0 },
      { seatId: 2, x: 48, y: 0 },
      { seatId: 3, x: 16, y: 16 },
    ]
    expect(nextSeatId(row, 1, 'ArrowRight')).toBe(2)
  })
})
