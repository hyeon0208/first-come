package io.github.hyeon0208.firstcome.reservation.application

import io.github.hyeon0208.firstcome.performance.application.PerformanceWriteService
import io.github.hyeon0208.firstcome.support.error.BusinessException
import io.github.hyeon0208.firstcome.support.test.BaseServiceTest
import io.kotest.assertions.throwables.shouldThrow
import io.kotest.matchers.shouldBe
import org.springframework.beans.factory.annotation.Autowired

// 끝난 회차에서는 결제 서버를 부르지 않는다. 회차가 끝난 뒤 늦게 도착한 가상 경쟁자의 결제가 결제 서버와 DB에 일을 더하지 않게 한다.
class EndedPerformancePaymentTest : BaseServiceTest() {
    @Autowired
    private lateinit var performanceWriteService: PerformanceWriteService

    @Autowired
    private lateinit var reservationFacade: ReservationFacade

    init {
        given("가상 경쟁자가 좌석 1, 2를 선점한 뒤 사용자가 회차를 중단했을 때") {
            val userId = fixture.createUser()
            val performanceId = fixture.enterPerformance(userId)
            fixture.holdSeatsAs(performanceId, 7, listOf(1, 2))
            performanceWriteService.abandon(userId)

            `when`("그 가상 경쟁자가 예매를 요청하면") {
                shouldThrow<BusinessException> { reservationFacade.reserve(performanceId, 7, "competitor-7") }

                then("결제 서버를 부르지 않고 예매도 만들지 않는다") {
                    fakePaymentClient.approvedRequests.size shouldBe 0
                    fakePaymentClient.cancelledReservationIds.size shouldBe 0
                    fixture.count("reservations", performanceId) shouldBe 0L
                }
            }
        }
    }
}
