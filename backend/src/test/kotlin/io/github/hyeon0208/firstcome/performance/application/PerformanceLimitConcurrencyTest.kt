package io.github.hyeon0208.firstcome.performance.application

import io.github.hyeon0208.firstcome.performance.Difficulty
import io.github.hyeon0208.firstcome.performance.application.dto.CreatePerformanceRequest
import io.github.hyeon0208.firstcome.performance.application.dto.StartPracticeResult
import io.github.hyeon0208.firstcome.support.test.BaseServiceTest
import io.github.hyeon0208.firstcome.support.test.runConcurrently
import io.kotest.matchers.shouldBe
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.test.context.TestPropertySource

// 동시 연습 상한(followup B4): 여러 사용자가 한꺼번에 시작해도 진행 중 회차가 상한을 넘지 않는다.
// 전에는 "센 뒤 넣기"라 동시에 시작하면 상한을 잠깐 넘을 수 있었다. 넘친 사용자는 연습 시작 줄에 선다(plan-3).
@TestPropertySource(properties = ["spring.datasource.hikari.connection-init-sql=SET SESSION innodb_lock_wait_timeout = 30"])
class PerformanceLimitConcurrencyTest : BaseServiceTest() {
    @Autowired
    private lateinit var performanceWriteService: PerformanceWriteService

    @Autowired
    private lateinit var bookingProperties: BookingProperties

    @Autowired
    private lateinit var jdbcTemplate: JdbcTemplate

    init {
        given("상한보다 훨씬 많은 사용자가 있을 때") {
            val limit = bookingProperties.maxActivePerformances.toInt()
            val userIds = List(limit * 4) { fixture.createUser() }

            `when`("모두 동시에 연습을 시작하면") {
                val results = runConcurrently(
                    userIds.map { userId -> { performanceWriteService.startPractice(userId, CreatePerformanceRequest(showId = 1, difficulty = Difficulty.EASY)) } },
                )

                then("상한만큼만 만들어지고 나머지는 연습 시작 줄에 한 자리씩 선다") {
                    val activeCount = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM performances WHERE status = 'ACTIVE'", Long::class.java)
                    activeCount shouldBe limit.toLong()
                    val outcomes = results.map { it.getOrThrow() }
                    outcomes.count { it is StartPracticeResult.Created } shouldBe limit
                    val positions = outcomes.filterIsInstance<StartPracticeResult.Queued>().map { it.queue.position }
                    positions.sortedBy { it } shouldBe (1..limit * 3).toList()
                }
            }
        }
    }
}
