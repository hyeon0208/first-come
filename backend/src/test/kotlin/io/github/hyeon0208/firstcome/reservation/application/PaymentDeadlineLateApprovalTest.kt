package io.github.hyeon0208.firstcome.reservation.application

import io.github.hyeon0208.firstcome.performance.ParticipantNo
import io.github.hyeon0208.firstcome.reservation.domain.ReservationStatus
import io.github.hyeon0208.firstcome.reservation.infrastructure.JpaReservationRepository
import io.github.hyeon0208.firstcome.support.test.BaseServiceTest
import io.github.hyeon0208.firstcome.support.test.SeatState
import io.kotest.matchers.shouldBe
import java.time.Duration
import org.springframework.beans.factory.annotation.Autowired

// 예매 가능 시간 안에 시작한 결제는 승인이 그 시간을 넘겨 와도 결제 처리 기한(만료 + booking.paying-grace) 안이면 확정한다.
class PaymentDeadlineLateApprovalTest : BaseServiceTest() {
    @Autowired
    private lateinit var reservationRepository: JpaReservationRepository

    init {
        given("사용자가 예매 가능 시간이 끝나기 2초 전에 결제를 눌렀고, 승인까지 3초가 걸릴 때") {
            val userId = fixture.createUser()
            val performanceId = fixture.enterPerformance(userId)
            fixture.holdSeats(userId, performanceId, listOf(1, 2))
            testClock.advance(Duration.ofMinutes(7).minusSeconds(2))
            fakePaymentClient.beforeApprove = { testClock.advance(Duration.ofSeconds(3)) }

            `when`("결제를 요청하면") {
                val response = fixture.reserve(userId, performanceId, "key-1")

                then("예매가 확정되고 결제를 취소하지 않는다") {
                    response.status shouldBe ReservationStatus.CONFIRMED
                    reservationRepository.findAll().single().status shouldBe ReservationStatus.CONFIRMED
                    fakePaymentClient.approvedRequests.size shouldBe 1
                    fakePaymentClient.cancelledReservationIds shouldBe emptyList()
                }
                then("좌석은 사용자의 예매 완료가 되고 회차는 성공으로 끝난다") {
                    fixture.seatStates(performanceId, listOf(1, 2)) shouldBe List(2) { SeatState("RESERVED", ParticipantNo.USER, null) }
                    fixture.recordResults(userId) shouldBe listOf("SUCCESS")
                }
            }
        }
    }
}
