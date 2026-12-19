package io.github.hyeon0208.firstcome.reservation.application

import io.github.hyeon0208.firstcome.reservation.domain.ReservationErrorCode
import io.github.hyeon0208.firstcome.reservation.domain.ReservationStatus
import io.github.hyeon0208.firstcome.reservation.infrastructure.JpaReservationRepository
import io.github.hyeon0208.firstcome.support.error.BusinessException
import io.github.hyeon0208.firstcome.support.error.ErrorCode
import io.github.hyeon0208.firstcome.support.test.BaseServiceTest
import io.kotest.assertions.throwables.shouldThrow
import io.kotest.matchers.shouldBe
import java.time.Duration
import org.springframework.beans.factory.annotation.Autowired

// 결제 중에 온 중복 요청은 결제를 부르지 않고 거절되고, 결제 처리 기한을 바꾸지 않는다.
class PaymentDeadlineDuplicateTest : BaseServiceTest() {
    @Autowired
    private lateinit var reservationRepository: JpaReservationRepository

    private fun errorCodeOf(block: () -> Unit): ErrorCode = shouldThrow<BusinessException>(block).errorCode

    init {
        given("예매 가능 시간을 30초 넘겨 결제 중일 때 같은 키와 다른 키의 요청이 오고, 첫 결제의 승인은 기한 정각에 올 때") {
            val userId = fixture.createUser()
            val performanceId = fixture.enterPerformance(userId)
            fixture.holdSeats(userId, performanceId, listOf(1, 2))
            val duplicateErrors = mutableListOf<ErrorCode>()
            fakePaymentClient.beforeApprove = {
                testClock.advance(Duration.ofMinutes(7).plusSeconds(30))
                duplicateErrors += errorCodeOf { fixture.reserve(userId, performanceId, "key-1") }
                duplicateErrors += errorCodeOf { fixture.reserve(userId, performanceId, "key-2") }
                testClock.advance(Duration.ofSeconds(30))
            }

            `when`("첫 결제를 요청하면") {
                val response = fixture.reserve(userId, performanceId, "key-1")

                then("중복 요청은 모두 거절되고 결제 승인은 한 번이다") {
                    duplicateErrors shouldBe listOf(ReservationErrorCode.IDEMPOTENCY_KEY_IN_PROGRESS, ReservationErrorCode.PAYMENT_IN_PROGRESS)
                    fakePaymentClient.approvedRequests.size shouldBe 1
                }
                then("첫 결제의 예매는 확정된다") {
                    response.status shouldBe ReservationStatus.CONFIRMED
                    reservationRepository.findAll().single().status shouldBe ReservationStatus.CONFIRMED
                    fakePaymentClient.cancelledReservationIds shouldBe emptyList()
                }
            }
        }

        given("예매 가능 시간을 30초 넘겨 결제 중일 때 중복 요청이 오고, 첫 결제의 승인은 기한을 1초 넘겨 올 때") {
            val userId = fixture.createUser()
            val performanceId = fixture.enterPerformance(userId)
            fixture.holdSeats(userId, performanceId, listOf(1, 2))
            val duplicateErrors = mutableListOf<ErrorCode>()
            fakePaymentClient.beforeApprove = {
                testClock.advance(Duration.ofMinutes(7).plusSeconds(30))
                duplicateErrors += errorCodeOf { fixture.reserve(userId, performanceId, "key-1") }
                duplicateErrors += errorCodeOf { fixture.reserve(userId, performanceId, "key-2") }
                testClock.advance(Duration.ofSeconds(31))
            }

            `when`("첫 결제를 요청하면") {
                val errorCode = errorCodeOf { fixture.reserve(userId, performanceId, "key-1") }

                then("기한은 늘지 않아 확정하지 않고 결제를 취소한다") {
                    duplicateErrors shouldBe listOf(ReservationErrorCode.IDEMPOTENCY_KEY_IN_PROGRESS, ReservationErrorCode.PAYMENT_IN_PROGRESS)
                    errorCode shouldBe ReservationErrorCode.BOOKING_TIME_EXPIRED
                    val reservation = reservationRepository.findAll().single()
                    reservation.status shouldBe ReservationStatus.FAILED
                    fakePaymentClient.cancelledReservationIds shouldBe listOf(reservation.id)
                }
            }
        }
    }
}
