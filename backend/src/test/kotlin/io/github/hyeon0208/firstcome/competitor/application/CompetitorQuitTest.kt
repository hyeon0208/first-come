package io.github.hyeon0208.firstcome.competitor.application

import io.github.hyeon0208.firstcome.support.test.BaseSpringTest
import io.github.hyeon0208.firstcome.support.test.MySqlContainerConfiguration
import io.github.hyeon0208.firstcome.support.test.TestBeanConfiguration
import io.kotest.matchers.ints.shouldBeGreaterThan
import io.kotest.matchers.shouldBe
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.context.annotation.Import
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.test.context.ActiveProfiles

// 결제 전에 그만두는 가상 경쟁자는 좌석을 쥐었다가 결제하지 않고 놓는다. 놓은 좌석은 바로 선택 가능으로 돌아온다.
@SpringBootTest(
    properties = [
        "competitor.enabled=true",
        "booking.open-delay=0s",
        "competitor.press-interval-min=0ms",
        "competitor.press-interval-max=0ms",
        "competitor.checkout-delay-min=0ms",
        "competitor.checkout-delay-max=0ms",
        "competitor.quit-delay-min=1500ms",
        "competitor.quit-delay-max=2s",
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

    private fun takenSeatCount(performanceId: Long): Int =
        jdbcTemplate.queryForObject("SELECT COUNT(*) FROM performance_seats WHERE performance_id = ? AND status <> 'AVAILABLE'", Int::class.java, performanceId)!!

    init {
        given("가상 경쟁자 30명이 모두 결제 전에 그만두는 회차에서") {
            val userId = fixture.createUser()
            val performanceId = fixture.createPerformance(userId)

            `when`("가상 경쟁자들이 좌석을 잡고 머무는 동안에는") {
                Thread.sleep(1_000)
                val takenWhileStaying = takenSeatCount(performanceId)

                then("그 좌석들을 쥐고 있다") {
                    takenWhileStaying shouldBeGreaterThan 29
                }
            }

            `when`("머무는 시간이 지나면") {
                Thread.sleep(2_500)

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
