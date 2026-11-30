package io.github.hyeon0208.firstcome.reservation.application

import net.javacrumbs.shedlock.spring.annotation.SchedulerLock
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Component

// 결제 대사를 주기적으로 돌린다. 회차 정리와 같은 스위치(booking.sweep-enabled)로 켠다(테스트에서는 꺼져 있다).
// 서버가 여러 대여도 한 번에 한 대만 돈다(ShedLock, ADR 0009). 결제 서버에 같은 취소를 두 번 보내지 않게 한다.
// lockAtMostFor는 결제 서버가 느릴 때(취소 한 번에 최대 5초)도 작업보다 길게, lockAtLeastFor는 간격(30초)보다 조금 짧게 잡는다.
@Component
@ConditionalOnProperty("booking.sweep-enabled", havingValue = "true")
class PaymentReconciler(
    private val paymentReconciliationService: PaymentReconciliationService,
) {
    @Scheduled(fixedDelayString = "\${reservation.reconcile-interval}")
    @SchedulerLock(name = "payment-reconcile", lockAtMostFor = "PT5M", lockAtLeastFor = "PT25S")
    fun reconcile() {
        paymentReconciliationService.reconcile()
    }
}
