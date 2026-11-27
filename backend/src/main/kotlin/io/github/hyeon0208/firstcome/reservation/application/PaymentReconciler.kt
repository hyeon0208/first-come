package io.github.hyeon0208.firstcome.reservation.application

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Component

// 결제 대사를 주기적으로 돌린다. 회차 정리와 같은 스위치(booking.sweep-enabled)로 켠다(테스트에서는 꺼져 있다).
@Component
@ConditionalOnProperty("booking.sweep-enabled", havingValue = "true")
class PaymentReconciler(
    private val paymentReconciliationService: PaymentReconciliationService,
) {
    @Scheduled(fixedDelayString = "\${reservation.reconcile-interval}")
    fun reconcile() {
        paymentReconciliationService.reconcile()
    }
}
