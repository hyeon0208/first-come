package io.github.hyeon0208.firstcome.performance.application

import io.github.hyeon0208.firstcome.support.test.BaseSpringTest
import io.github.hyeon0208.firstcome.support.test.MySqlContainerConfiguration
import io.github.hyeon0208.firstcome.support.test.TestBeanConfiguration
import io.kotest.matchers.shouldBe
import java.time.Duration
import java.time.Instant
import net.javacrumbs.shedlock.core.LockConfiguration
import net.javacrumbs.shedlock.core.LockProvider
import net.javacrumbs.shedlock.core.SimpleLock
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.context.annotation.Import
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.test.context.ActiveProfiles

// 서버가 여러 대여도 회차 정리는 한 번에 한 대만 돈다(ADR 0009). 다른 서버가 잠금(shedlock 행)을 쥐고 있으면 이 서버는 건너뛴다.
// 정리 작업을 켜되 저절로 다시 돌지 않게 간격을 길게 둔다.
@SpringBootTest(
    properties = [
        "booking.sweep-enabled=true",
        "booking.sweep-interval=PT1H",
        "booking.server.heartbeat-interval=PT1H",
        "reservation.reconcile-interval=PT1H",
    ],
)
@ActiveProfiles("test")
@Import(TestBeanConfiguration::class, MySqlContainerConfiguration::class)
class SchedulerLockTest : BaseSpringTest() {
    @Autowired
    private lateinit var sweeper: PerformanceSweeper

    @Autowired
    private lateinit var lockProvider: LockProvider

    @Autowired
    private lateinit var jdbcTemplate: JdbcTemplate

    // 다른 서버인 것처럼 잠금을 쥔다. 이 서버가 뜰 때 돈 회차 정리가 끝난 뒤에도 잠금을 4초 쥐므로 풀릴 때까지 기다린다.
    private fun lockAsOtherServer(name: String): SimpleLock {
        repeat(100) {
            lockProvider.lock(LockConfiguration(Instant.now(), name, Duration.ofMinutes(1), Duration.ZERO)).orElse(null)?.let { return it }
            Thread.sleep(100)
        }
        error("10초 안에 잠금을 얻지 못했습니다. name=$name")
    }

    init {
        given("소식이 끊긴 서버가 맡은 회차가 있고, 다른 서버가 회차 정리 잠금을 쥐고 있을 때") {
            // 잠금을 먼저 쥔다. 그래야 이 서버가 뜰 때 돈 회차 정리가 아래 회차를 먼저 끝내는 일이 없다.
            val lock = lockAsOtherServer("performance-sweep")
            val performanceId = fixture.createPerformance(fixture.createUser())
            jdbcTemplate.update("UPDATE performances SET owner_server = 'gone-server' WHERE id = ?", performanceId)

            `when`("이 서버의 회차 정리가 돌면") {
                sweeper.sweep()

                then("잠금을 얻지 못해 아무것도 하지 않는다") {
                    fixture.performanceResult(performanceId) shouldBe null
                }
            }

            `when`("다른 서버가 잠금을 놓은 뒤 이 서버의 회차 정리가 돌면") {
                lock.unlock()
                sweeper.sweep()

                then("소식이 끊긴 서버의 회차를 중단으로 끝낸다") {
                    fixture.performanceResult(performanceId) shouldBe "ABANDONED"
                }
            }
        }
    }
}
