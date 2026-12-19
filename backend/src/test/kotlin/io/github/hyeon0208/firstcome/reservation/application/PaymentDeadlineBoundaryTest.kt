package io.github.hyeon0208.firstcome.reservation.application

import io.github.hyeon0208.firstcome.reservation.domain.ReservationErrorCode
import io.github.hyeon0208.firstcome.reservation.domain.ReservationStatus
import io.github.hyeon0208.firstcome.reservation.infrastructure.JpaReservationRepository
import io.github.hyeon0208.firstcome.support.error.BusinessException
import io.github.hyeon0208.firstcome.support.test.BaseServiceTest
import io.github.hyeon0208.firstcome.support.test.SeatState
import io.kotest.assertions.throwables.shouldThrow
import io.kotest.matchers.shouldBe
import java.time.Duration
import org.springframework.beans.factory.annotation.Autowired

// 결제 처리 기한은 예매 가능 시간 7분이 끝나고 1분 뒤다. 정각까지 인정하고, DB 시각의 가장 작은 단위(1마이크로초)만 지나도 확정하지 않는다.
class PaymentDeadlineBoundaryTest : BaseServiceTest() {
    @Autowired
    private lateinit var reservationRepository: JpaReservationRepository

    init {
        given("사용자가 좌석 1, 2를 선점했고, 승인이 정확히 결제 처리 기한에 올 때") {
            val userId = fixture.createUser()
            val performanceId = fixture.enterPerformance(userId)
            fixture.holdSeats(userId, performanceId, listOf(1, 2))
            fakePaymentClient.beforeApprove = { testClock.advance(Duration.ofMinutes(8)) }

            `when`("결제를 요청하면") {
                val response = fixture.reserve(userId, performanceId, "key-1")

                then("예매가 확정된다") {
                    response.status shouldBe ReservationStatus.CONFIRMED
                    fakePaymentClient.cancelledReservationIds shouldBe emptyList()
                }
            }
        }

        given("사용자가 좌석 1, 2를 선점했고, 승인이 결제 처리 기한보다 1마이크로초 늦을 때") {
            val userId = fixture.createUser()
            val performanceId = fixture.enterPerformance(userId)
            fixture.holdSeats(userId, performanceId, listOf(1, 2))
            fakePaymentClient.beforeApprove = { testClock.advance(Duration.ofMinutes(8).plusNanos(1_000)) }

            `when`("결제를 요청하면") {
                val exception = shouldThrow<BusinessException> { fixture.reserve(userId, performanceId, "key-1") }

                then("시간 초과로 거절하고 승인된 결제를 취소한다") {
                    exception.errorCode shouldBe ReservationErrorCode.BOOKING_TIME_EXPIRED
                    val reservation = reservationRepository.findAll().single()
                    reservation.status shouldBe ReservationStatus.FAILED
                    fakePaymentClient.cancelledReservationIds shouldBe listOf(reservation.id)
                }
                then("좌석은 풀리고 회차는 시간 초과로 끝난다") {
                    fixture.seatStates(performanceId, listOf(1, 2)) shouldBe List(2) { SeatState("AVAILABLE", null, null) }
                    fixture.recordResults(userId) shouldBe listOf("TIMEOUT")
                }
            }
        }
    }
}
