package io.github.hyeon0208.firstcome.competitor.application

import io.github.hyeon0208.firstcome.performance.application.PerformanceSeatWriteService
import io.github.hyeon0208.firstcome.support.test.BaseSpringTest
import io.github.hyeon0208.firstcome.support.test.MySqlContainerConfiguration
import io.github.hyeon0208.firstcome.support.test.TestBeanConfiguration
import io.kotest.matchers.ints.shouldBeGreaterThan
import io.kotest.matchers.shouldBe
import java.time.Duration
import java.util.concurrent.ConcurrentHashMap
import org.awaitility.Awaitility.await
import org.mockito.ArgumentMatchers.anyInt
import org.mockito.ArgumentMatchers.anyLong
import org.mockito.Mockito.doAnswer
import org.mockito.invocation.InvocationOnMock
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.context.annotation.Import
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.test.context.ActiveProfiles
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean
import org.springframework.test.util.AopTestUtils

// 결제 전에 그만두는 가상 경쟁자는 좌석을 쥐었다가 결제하지 않고 놓는다. 놓은 좌석은 바로 선택 가능으로 돌아온다.
@SpringBootTest(
    properties = [
        "competitor.enabled=true",
        "booking.open-delay=0s",
        "competitor.press-interval-min=0ms",
        "competitor.press-interval-max=0ms",
        "competitor.checkout-delay-min=0ms",
        "competitor.checkout-delay-max=0ms",
        "competitor.quit-delay-min=0ms",
        "competitor.quit-delay-max=0ms",
        "competitor.difficulties.easy.count=30",
        "competitor.difficulties.easy.arrival-window=200ms",
        "competitor.difficulties.easy.quit-rate=1.0",
    ],
)
@ActiveProfiles("test")
@Import(TestBeanConfiguration::class, MySqlContainerConfiguration::class)
class CompetitorQuitTest : BaseSpringTest() {
    @Autowired
    private lateinit var jdbcTemplate: JdbcTemplate

    @MockitoSpyBean
    private lateinit var performanceSeatWriteService: PerformanceSeatWriteService

    private val heldSeatCounts = ConcurrentHashMap<Int, Int>()

    private fun takenSeatCount(performanceId: Long): Int =
        jdbcTemplate.queryForObject("SELECT COUNT(*) FROM performance_seats WHERE performance_id = ? AND status <> 'AVAILABLE'", Int::class.java, performanceId)!!

    private fun recordHeldSeatsThenRelease(invocation: InvocationOnMock): Any? {
        val performanceId = invocation.getArgument<Long>(0)
        val participantNo = invocation.getArgument<Int>(1)
        heldSeatCounts[participantNo] = jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM performance_seats WHERE performance_id = ? AND participant_no = ? AND status <> 'AVAILABLE'",
            Int::class.java,
            performanceId,
            participantNo,
        )!!
        return invocation.callRealMethod()
    }

    init {
        given("가상 경쟁자 30명이 모두 결제 전에 그만두는 회차에서") {
            val seatWriteService = AopTestUtils.getUltimateTargetObject<PerformanceSeatWriteService>(performanceSeatWriteService)
            doAnswer(::recordHeldSeatsThenRelease).`when`(seatWriteService).unpreselectAll(anyLong(), anyInt())
            doAnswer(::recordHeldSeatsThenRelease).`when`(seatWriteService).releaseHold(anyLong(), anyInt())
            val performanceId = fixture.createPerformance(fixture.createUser())
            await().atMost(Duration.ofSeconds(30)).until { heldSeatCounts.size == 30 && takenSeatCount(performanceId) == 0 }

            `when`("가상 경쟁자들이 좌석을 놓기 직전에는") {
                then("30명 모두 좌석을 쥐고 있었다") {
                    heldSeatCounts.values.min() shouldBeGreaterThan 0
                }
            }

            `when`("모두 그만두고 나면") {
                then("결제하지 않고 좌석을 모두 놓아, 좌석이 선택 가능으로 돌아오고 예매는 하나도 없다") {
                    takenSeatCount(performanceId) shouldBe 0
                    fixture.count("reservations", performanceId) shouldBe 0L
                    fakePaymentClient.approvedRequests.size shouldBe 0
                }
                then("회차는 진행 중이다") {
                    fixture.performanceResult(performanceId) shouldBe null
                }
            }
        }
    }
}
