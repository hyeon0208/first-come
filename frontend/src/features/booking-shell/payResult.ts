import { isApiError } from '../../shared/api/client'
import { api } from '../../shared/api/endpoints'
import type { BookingState } from '../../shared/api/types'

// 서버에 물은 결제 결과.
export type PayResult =
  | { kind: 'confirmed' }
  // 회차가 아직 진행 중이다. 결제 중인지는 state.phase로 본다
  | { kind: 'active'; state: BookingState }
  // 확정된 예매 없이 회차가 끝났다
  | { kind: 'ended'; error: unknown }
  // 서버에 닿지 않아 모른다
  | { kind: 'unknown' }

// 답이 이만큼 없으면 닿지 않은 것으로 본다. 멈춘 요청 하나가 화면을 계속 잠그지 않게 한다.
const ANSWER_TIMEOUT_MS = 5000

async function ask(runId: number): Promise<PayResult> {
  try {
    const state = await api.getBookingState(runId)
    if (state.phase === 'PAYING') return { kind: 'active', state }
    // 상태를 물은 직후 다른 탭의 결제가 확정됐을 수 있다.
    const isConfirmed = await api.getReservation(runId).then(
      (reservation) => reservation.status === 'CONFIRMED',
      () => false,
    )
    return isConfirmed ? { kind: 'confirmed' } : { kind: 'active', state }
  } catch (error) {
    if (!isApiError(error, 'TIME_OVER', 'SESSION_EXPIRED', 'SOLD_OUT')) return { kind: 'unknown' }
    // 확정되면 회차도 끝난다. 확정된 예매가 있는지 봐야 끝난 이유를 안다.
    try {
      return (await api.getReservation(runId)).status === 'CONFIRMED' ? { kind: 'confirmed' } : { kind: 'ended', error }
    } catch (reservationError) {
      return isApiError(reservationError, 'RESERVATION_NOT_FOUND') ? { kind: 'ended', error } : { kind: 'unknown' }
    }
  }
}

export function askPayResult(runId: number): Promise<PayResult> {
  return new Promise((resolve) => {
    const timeout = window.setTimeout(() => resolve({ kind: 'unknown' }), ANSWER_TIMEOUT_MS)
    void ask(runId).then((result) => {
      window.clearTimeout(timeout)
      resolve(result)
    })
  })
}
