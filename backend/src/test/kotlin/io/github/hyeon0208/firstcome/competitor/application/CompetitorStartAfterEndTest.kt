package io.github.hyeon0208.firstcome.competitor.application

import io.github.hyeon0208.firstcome.performance.PerformanceResult
import io.github.hyeon0208.firstcome.performance.application.PerformanceWriteService
import io.github.hyeon0208.firstcome.support.test.BaseServiceTest
import io.kotest.matchers.shouldBe
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.test.context.TestPropertySource
import org.springframework.transaction.support.TransactionSynchronization
import org.springframework.transaction.support.TransactionSynchronizationManager
import org.springframework.transaction.support.TransactionTemplate

@TestPropertySource(
    properties = [
        "competitor.enabled=true",
        "competitor.ended-check-interval=1h",
        "competitor.difficulties.easy.count=30",
        "competitor.difficulties.easy.arrival-window=300ms",
        "booking.open-delay=1h",
    ],
)
class CompetitorStartAfterEndTest : BaseServiceTest() {
    @Autowired
    private lateinit var performanceWriteService: PerformanceWriteService

    @Autowired
    private lateinit var competitorRunner: CompetitorRunner

    @Autowired
    private lateinit var transactionTemplate: TransactionTemplate

    private fun createPerformanceEndedRightAfterCommit(userId: Long): Long =
        transactionTemplate.execute {
            var performanceId = 0L
            TransactionSynchronizationManager.registerSynchronization(
                object : TransactionSynchronization {
                    override fun afterCommit() {
                        CompletableFuture.runAsync { performanceWriteService.end(performanceId, PerformanceResult.ABANDONED) }.get(5, TimeUnit.SECONDS)
                    }
                },
            )
            performanceId = fixture.createPerformance(userId)
            performanceId
        }!!

    init {
        given("회차가 만들어진 직후, 가상 경쟁자를 예약하기 전에 끝난 회차에서") {
            val performanceId = createPerformanceEndedRightAfterCommit(fixture.createUser())

            `when`("가상 경쟁자 30명의 예약이 끝나면") {
                val pendingArrivals = competitorRunner.pendingArrivalCount()

                then("회차는 중단으로 끝나 있다") {
                    fixture.performanceResult(performanceId) shouldBe "ABANDONED"
                }
                then("들어올 가상 경쟁자가 한 명도 남지 않아 참가자는 사용자 한 명뿐이다") {
                    pendingArrivals shouldBe 0
                    fixture.count("performance_participants", performanceId) shouldBe 1L
                }
            }
        }
    }
}
