package io.github.hyeon0208.firstcome.competitor.application

import io.github.hyeon0208.firstcome.competitor.domain.CompetitorPlanner
import io.github.hyeon0208.firstcome.performance.Difficulty
import io.github.hyeon0208.firstcome.performance.PerformanceResult
import io.github.hyeon0208.firstcome.performance.application.BookingProperties
import io.github.hyeon0208.firstcome.performance.application.PerformanceWriteService
import io.github.hyeon0208.firstcome.support.test.BaseSpringTest
import io.github.hyeon0208.firstcome.support.test.MySqlContainerConfiguration
import io.github.hyeon0208.firstcome.support.test.TestBeanConfiguration
import io.kotest.core.annotation.Tags
import io.kotest.matchers.doubles.shouldBeBetween
import io.kotest.matchers.ints.shouldBeGreaterThan
import io.kotest.matchers.shouldBe
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.context.annotation.Import
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.test.context.ActiveProfiles

// 난이도 숫자를 맞추는 측정. 설정된 인원과 간격 그대로 가상 경쟁자만 돌려 실제 시간을 잰다.
// - 좌석이 모두 잡힘: 선택 가능한 좌석이 처음 0이 되는 시각(난이도를 맞추는 기준. 화면에는 내지 않는다)
// - 매진: 모든 좌석이 예매 완료가 되어 서버가 회차를 끝낸 시각. 결제 전에 그만둔 경쟁자의 좌석이 다시 팔려야 하므로 더 늦다.
// 몇 분이 걸리므로 평소에는 돌지 않는다: ./gradlew :backend:test -Pslow
@Tags("slow")
@SpringBootTest(properties = ["competitor.enabled=true", "booking.open-delay=0s"])
@ActiveProfiles("test")
@Import(TestBeanConfiguration::class, MySqlContainerConfiguration::class)
class DifficultyCalibrationTest : BaseSpringTest() {
    @Autowired
    private lateinit var jdbcTemplate: JdbcTemplate

    @Autowired
    private lateinit var performanceWriteService: PerformanceWriteService

    @Autowired
    private lateinit var competitorProperties: CompetitorProperties

    @Autowired
    private lateinit var bookingProperties: BookingProperties

    private data class Measured(val allTakenSeconds: Double?, val soldOutSeconds: Double?, val buyersLeft: Int)

    private fun availableSeatCount(performanceId: Long): Int =
        jdbcTemplate.queryForObject("SELECT COUNT(*) FROM performance_seats WHERE performance_id = ? AND status = 'AVAILABLE'", Int::class.java, performanceId)!!

    // 끝까지 결제하는 경쟁자 가운데 아직 한 장도 사지 못한(기다리는 중이거나 아직 들어오지 않은) 사람 수.
    // 매진된 순간 이 수가 넉넉하면, 좌석이 더 풀렸어도 사 갈 사람이 남아 있었다는 뜻이다.
    private fun buyersLeft(performanceId: Long, difficulty: Difficulty): Int {
        val seed = jdbcTemplate.queryForObject("SELECT seed FROM performances WHERE id = ?", Long::class.java, performanceId)!!
        val setting = competitorProperties.settingOf(difficulty)
        val buyers = CompetitorPlanner.plan(seed, setting.count, setting.arrivalWindow, bookingProperties.maxSeats, setting.quitRate)
            .filter { it.quitStage == null }
            .map { it.participantNo }
        val bought = jdbcTemplate.queryForList(
            "SELECT DISTINCT participant_no FROM performance_seats WHERE performance_id = ? AND status = 'RESERVED'",
            Int::class.java,
            performanceId,
        ).toSet()
        return buyers.count { it !in bought }
    }

    private fun measure(difficulty: Difficulty, limitSeconds: Int): Measured {
        val userId = fixture.createUser()
        val performanceId = fixture.createPerformance(userId, difficulty = difficulty)
        val startedAt = System.nanoTime()
        fun elapsed() = (System.nanoTime() - startedAt) / 1e9
        var allTakenSeconds: Double? = null
        var soldOutSeconds: Double? = null
        try {
            while (soldOutSeconds == null && elapsed() < limitSeconds) {
                if (allTakenSeconds == null && availableSeatCount(performanceId) == 0) {
                    allTakenSeconds = elapsed()
                }
                if (fixture.performanceResult(performanceId) == PerformanceResult.SOLD_OUT.name) {
                    soldOutSeconds = elapsed()
                }
                Thread.sleep(100)
            }
            val measured = Measured(allTakenSeconds, soldOutSeconds, buyersLeft(performanceId, difficulty))
            println(
                "[난이도 측정] $difficulty 좌석이 모두 잡힘 ${allTakenSeconds?.let { "%.1f초".format(it) }}, 매진 ${soldOutSeconds?.let { "%.1f초".format(it) }}, " +
                    "매진 때 아직 못 산 결제할 경쟁자 ${measured.buyersLeft}명, 남은 좌석 ${availableSeatCount(performanceId)}",
            )
            return measured
        } finally {
            // 매진되지 않았으면 남은 가상 경쟁자를 멈춘다.
            performanceWriteService.end(performanceId, PerformanceResult.ABANDONED)
        }
    }

    init {
        given("어려움 난이도(1,000명이 25초에 걸쳐, 20%는 결제 전에 그만둠)로") {
            `when`("가상 경쟁자만 돌리면") {
                val measured = measure(Difficulty.HARD, limitSeconds = 240)

                then("약 10초(8~15초)에 좌석이 모두 잡힌다") {
                    (measured.allTakenSeconds != null) shouldBe true
                    measured.allTakenSeconds!!.shouldBeBetween(8.0, 15.0, 0.0)
                }
                then("그만둔 경쟁자의 좌석까지 다시 팔려 매진되고, 그때도 사 갈 경쟁자가 넉넉히 남아 있다") {
                    (measured.soldOutSeconds != null) shouldBe true
                    measured.buyersLeft shouldBeGreaterThan 50
                }
            }
        }

        given("보통 난이도(700명이 2분 35초에 걸쳐, 15%는 결제 전에 그만둠)로") {
            `when`("가상 경쟁자만 돌리면") {
                val measured = measure(Difficulty.NORMAL, limitSeconds = 420)

                then("약 1분 40초(85~115초)에 좌석이 모두 잡힌다") {
                    (measured.allTakenSeconds != null) shouldBe true
                    measured.allTakenSeconds!!.shouldBeBetween(85.0, 115.0, 0.0)
                }
                then("그만둔 경쟁자의 좌석까지 다시 팔려 매진되고, 그때도 사 갈 경쟁자가 넉넉히 남아 있다") {
                    (measured.soldOutSeconds != null) shouldBe true
                    measured.buyersLeft shouldBeGreaterThan 50
                }
            }
        }
    }
}
