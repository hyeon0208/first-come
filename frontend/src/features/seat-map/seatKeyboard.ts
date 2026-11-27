// 좌석 배치도의 방향키 이동. 배치도 전체가 Tab 정지점 하나이고(로빙 tabindex), 방향키로 좌석 사이를 옮긴다.

export type ArrowKey = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight'

export interface PlacedSeat {
  seatId: number
  x: number
  y: number
}

export function isArrowKey(key: string): key is ArrowKey {
  return key === 'ArrowUp' || key === 'ArrowDown' || key === 'ArrowLeft' || key === 'ArrowRight'
}

// from에서 key 방향으로 가장 가까운 좌석. 그 방향의 거리에 옆으로 벗어난 거리를 3배로 더해 같은 줄·같은 열을 먼저 고른다.
// 그 방향에 좌석이 없으면 null(제자리).
export function nextSeatId(seats: PlacedSeat[], fromId: number, key: ArrowKey): number | null {
  const from = seats.find((seat) => seat.seatId === fromId)
  if (!from) return null
  let best: { seatId: number; score: number } | null = null
  for (const seat of seats) {
    if (seat.seatId === fromId) continue
    const dx = seat.x - from.x
    const dy = seat.y - from.y
    const forward = key === 'ArrowRight' ? dx : key === 'ArrowLeft' ? -dx : key === 'ArrowDown' ? dy : -dy
    const sideways = key === 'ArrowRight' || key === 'ArrowLeft' ? Math.abs(dy) : Math.abs(dx)
    if (forward <= 0) continue
    const score = forward + sideways * 3
    if (best === null || score < best.score) best = { seatId: seat.seatId, score }
  }
  return best?.seatId ?? null
}
