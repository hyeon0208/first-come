package io.github.hyeon0208.firstcome.performance.infrastructure

import io.github.hyeon0208.firstcome.support.test.BaseServiceTest
import io.kotest.matchers.shouldBe
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.transaction.support.TransactionTemplate

class PerformanceSeatJdbcRepositoryTest : BaseServiceTest() {
    @Autowired
    private lateinit var performanceSeatJdbcRepository: PerformanceSeatJdbcRepository

    @Autowired
    private lateinit var jdbcTemplate: JdbcTemplate

    @Autowired
    private lateinit var transactionTemplate: TransactionTemplate

    private fun sessionInsertCount(): Long =
        jdbcTemplate.queryForObject("SHOW SESSION STATUS LIKE 'Com_insert'", { rs, _ -> rs.getLong("Value") })!!

    init {
        given("좌석이 비어 있는 회차에") {
            val performanceId = fixture.createPerformance(fixture.createUser())
            jdbcTemplate.update("DELETE FROM performance_seats WHERE performance_id = ?", performanceId)
            val seatIds = (1L..1_008L).toList()

            `when`("좌석 1,008개를 넣으면") {
                val insertCount = transactionTemplate.execute {
                    val before = sessionInsertCount()
                    performanceSeatJdbcRepository.insertAvailableSeats(performanceId, seatIds)
                    sessionInsertCount() - before
                }

                then("MySQL이 받는 INSERT는 한 문장이다") {
                    insertCount shouldBe 1L
                }
                then("좌석 1,008개가 모두 선택 가능으로 들어간다") {
                    jdbcTemplate.queryForObject(
                        "SELECT COUNT(*) FROM performance_seats WHERE performance_id = ? AND status = 'AVAILABLE'",
                        Long::class.java,
                        performanceId,
                    ) shouldBe 1_008L
                }
            }
        }
    }
}
