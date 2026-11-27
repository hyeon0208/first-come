package io.github.hyeon0208.firstcome.performance.application

import io.github.hyeon0208.firstcome.performance.PerformanceResult
import io.github.hyeon0208.firstcome.performance.application.dto.PreselectResult
import io.github.hyeon0208.firstcome.performance.domain.PerformanceErrorCode
import io.github.hyeon0208.firstcome.support.error.BusinessException
import io.github.hyeon0208.firstcome.support.test.BaseServiceTest
import io.github.hyeon0208.firstcome.support.test.SeatState
import io.kotest.assertions.throwables.shouldThrow
import io.kotest.matchers.shouldBe
import io.kotest.matchers.shouldNotBe
import org.springframework.beans.factory.annotation.Autowired

// 회차가 끝난 뒤 늦게 닿은 좌석 요청(가상 경쟁자): 좌석을 바꾸지 않는다(followup B3).
// 사용자 요청은 BookingFacade가 먼저 회차를 확인하지만, 가상 경쟁자는 좌석 서비스를 바로 부른다.
class EndedPerformanceSeatTest : BaseServiceTest() {
    @Autowired
    private lateinit var performanceSeatWriteService: PerformanceSeatWriteService

    @Autowired
    private lateinit var performanceWriteService: PerformanceWriteService

    init {
        given("가상 경쟁자가 들어온 회차가 끝났을 때") {
            val userId = fixture.createUser()
            val performanceId = fixture.enterPerformance(userId)
            performanceSeatWriteService.join(performanceId, 1)
            performanceWriteService.end(performanceId, PerformanceResult.ABANDONED)

            `when`("그 가상 경쟁자가 좌석을 누르면") {
                val result = performanceSeatWriteService.preselect(performanceId, 1, 10)

                then("가져가지 못하고 좌석은 선택 가능 그대로다") {
                    result shouldNotBe PreselectResult.SELECTED
                    fixture.seatState(performanceId, 10) shouldBe SeatState("AVAILABLE", null, null)
                }
            }
        }

        given("가상 경쟁자가 좌석을 가선점한 뒤 회차가 끝났을 때") {
            val userId = fixture.createUser()
            val performanceId = fixture.enterPerformance(userId)
            performanceSeatWriteService.join(performanceId, 1)
            performanceSeatWriteService.preselect(performanceId, 1, 20) shouldBe PreselectResult.SELECTED
            performanceWriteService.end(performanceId, PerformanceResult.ABANDONED)

            `when`("선택 완료를 누르면") {
                then("끝난 회차라 SESSION_EXPIRED로 거절되고 좌석은 선점되지 않는다") {
                    shouldThrow<BusinessException> { performanceSeatWriteService.hold(performanceId, 1) }.errorCode shouldBe PerformanceErrorCode.SESSION_EXPIRED
                    fixture.seatState(performanceId, 20).status shouldBe "PRESELECTED"
                }
            }
        }
    }
}
