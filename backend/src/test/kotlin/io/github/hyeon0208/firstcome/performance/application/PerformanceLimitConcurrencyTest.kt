package io.github.hyeon0208.firstcome.performance.application

import io.github.hyeon0208.firstcome.performance.Difficulty
import io.github.hyeon0208.firstcome.performance.application.dto.CreatePerformanceRequest
import io.github.hyeon0208.firstcome.performance.domain.PerformanceErrorCode
import io.github.hyeon0208.firstcome.support.error.BusinessException
import io.github.hyeon0208.firstcome.support.test.BaseServiceTest
import io.github.hyeon0208.firstcome.support.test.runConcurrently
import io.kotest.matchers.shouldBe
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.jdbc.core.JdbcTemplate

// 동시 연습 상한(followup B4): 여러 사용자가 한꺼번에 시작해도 진행 중 회차가 상한을 넘지 않는다.
// 전에는 "센 뒤 넣기"라 동시에 시작하면 상한을 잠깐 넘을 수 있었다.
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
                    userIds.map { userId -> { performanceWriteService.createPerformance(userId, CreatePerformanceRequest(showId = 1, difficulty = Difficulty.EASY)) } },
                )

                then("상한만큼만 만들어지고 나머지는 PRACTICE_FULL로 거절된다") {
                    val activeCount = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM performances WHERE status = 'ACTIVE'", Long::class.java)
                    activeCount shouldBe limit.toLong()
                    results.count { it.isSuccess } shouldBe limit
                    results.mapNotNull { (it.exceptionOrNull() as? BusinessException)?.errorCode }.toSet() shouldBe setOf(PerformanceErrorCode.PRACTICE_FULL)
                }
            }
        }
    }
}
