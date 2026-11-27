package io.github.hyeon0208.firstcome.reservation.application

import io.github.hyeon0208.firstcome.performance.application.PerformanceReadService
import io.github.hyeon0208.firstcome.reservation.domain.ReservationStatus
import io.github.hyeon0208.firstcome.reservation.infrastructure.JpaReservationRepository
import io.github.hyeon0208.firstcome.reservation.infrastructure.JpaReservationSeatRepository
import org.slf4j.LoggerFactory
import org.springframework.data.repository.findByIdOrNull
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Propagation
import org.springframework.transaction.annotation.Transactional

// 결제 대사: 결제 서버에는 승인이 남았을 수 있는데 우리 DB에서 확정되지 않은 예매를 찾아 결제를 취소한다(ADR 0006).
// 그 자리에서 바로잡지 못하는 경우를 맡는다: 결제 도중 서버가 꺼짐, 확정 실패 뒤 실패 처리 자체가 DB 오류, 취소 실패.
// 대상
//  - 결제 대기(PENDING)인데 회차가 끝났거나 지워진 예매. 회차가 진행 중이면 결제가 아직 진행 중일 수 있어 그대로 둔다.
//  - 실패(FAILED)인데 승인 번호가 있고 취소가 확인되지 않은 예매.
// 결제 서버의 취소는 예매 번호로 보내며, 승인이 없어도 성공하고 취소된 주문은 그 뒤 승인되지 않는다. 그래서 몇 번 보내도 안전하다.
// 트랜잭션 없이 돈다: 결제 서버 호출을 트랜잭션 안에 두지 않는다.
@Service
class PaymentReconciliationService(
    private val reservationRepository: JpaReservationRepository,
    private val reservationSeatRepository: JpaReservationSeatRepository,
    private val reservationWriteService: ReservationWriteService,
    private val performanceReadService: PerformanceReadService,
    private val paymentClient: PaymentClient,
) {
    private val logger = LoggerFactory.getLogger(javaClass)

    // 바깥 트랜잭션 안에서 돌면 안 된다(NEVER): 예매를 "다시 읽기"가 1차 캐시의 옛 상태를 돌려주면 읽는 순서의 보장이 깨진다.
    @Transactional(propagation = Propagation.NEVER)
    fun reconcile() {
        reservationRepository.findUnsettledIds().forEach { reservationId ->
            try {
                reconcile(reservationId)
            } catch (exception: Exception) {
                // 한 예매에서 실패해도 나머지는 계속한다. 이 예매는 다음 차례에 다시 본다.
                logger.error("결제 대사 실패 reservationId={}", reservationId, exception)
            }
        }
        deleteLeftoversOfPurgedPerformances()
    }

    // 회차가 지워질 때 남겨 둔 예매가 그 뒤 화면 흐름에서 맞춰지거나(늦게 온 결제 결과), 지우는 도중 맞춰지면
    // 지울 차례를 놓친다. 회차가 없는데 남은 맞춘 예매와 예매 좌석을 여기서 지운다.
    private fun deleteLeftoversOfPurgedPerformances() {
        (reservationRepository.findPerformanceIds() + reservationSeatRepository.findPerformanceIds())
            .distinct()
            .filter { performanceReadService.findPerformance(it) == null }
            .forEach { performanceId ->
                try {
                    reservationWriteService.deleteSettledOf(performanceId)
                } catch (exception: Exception) {
                    logger.error("지워진 회차의 예매 정리 실패 performanceId={}", performanceId, exception)
                }
            }
    }

    private fun reconcile(reservationId: Long) {
        val first = reservationRepository.findByIdOrNull(reservationId) ?: return
        if (first.status == ReservationStatus.PENDING) {
            // 읽는 순서가 중요하다. 회차가 끝났는지 먼저 보고, 그 뒤에 예매 상태를 다시 읽는다.
            // 사용자의 확정은 회차를 끝내는 같은 트랜잭션에서 커밋되고, 끝난 회차에서는 확정되지 않는다.
            // 그래서 회차 종료를 본 뒤 읽은 "결제 대기"는 최종이다(반대 순서면 확정된 예매의 결제를 취소할 수 있다).
            if (performanceReadService.findPerformance(first.performanceId)?.active == true) return
            val current = reservationRepository.findByIdOrNull(reservationId) ?: return
            if (current.status == ReservationStatus.CONFIRMED) return
        }
        paymentClient.cancel(reservationId)
        reservationWriteService.settleCancelled(reservationId)
    }
}
