package io.github.hyeon0208.firstcome.performance.application

import io.github.hyeon0208.firstcome.performance.PerformanceResult
import io.github.hyeon0208.firstcome.performance.infrastructure.JpaPerformanceRepository
import io.github.hyeon0208.firstcome.support.test.BaseServiceTest
import io.kotest.matchers.shouldBe
import java.sql.DriverManager
import java.time.Duration
import java.util.concurrent.CompletableFuture
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import org.awaitility.Awaitility.await
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.transaction.support.TransactionTemplate
import org.testcontainers.mysql.MySQLContainer

class PerformanceLockOrderTest : BaseServiceTest() {
    @Autowired
    private lateinit var performanceWriteService: PerformanceWriteService

    @Autowired
    private lateinit var performanceRepository: JpaPerformanceRepository

    @Autowired
    private lateinit var transactionTemplate: TransactionTemplate

    @Autowired
    private lateinit var mysqlContainer: MySQLContainer

    private fun awaitLockWait() {
        DriverManager.getConnection(mysqlContainer.jdbcUrl, "root", mysqlContainer.password).use { connection ->
            await().atMost(Duration.ofSeconds(10)).pollInterval(Duration.ofMillis(10)).until {
                connection.createStatement().use { statement ->
                    statement.executeQuery("SELECT COUNT(*) FROM performance_schema.data_lock_waits").use { it.next() && it.getInt(1) > 0 }
                }
            }
        }
    }

    private fun <T> requestWhileEnding(performanceId: Long, request: () -> T): Pair<Result<T>, Result<Unit>> {
        val locked = CountDownLatch(1)
        val ending = CompletableFuture.supplyAsync {
            runCatching {
                transactionTemplate.executeWithoutResult {
                    performanceRepository.findByIdForUpdate(performanceId)
                    locked.countDown()
                    awaitLockWait()
                    performanceWriteService.end(performanceId, PerformanceResult.SUCCESS)
                }
            }
        }
        check(locked.await(5, TimeUnit.SECONDS)) { "회차 행을 잠그지 못했습니다. performanceId=$performanceId" }
        val requested = runCatching(request)
        return requested to ending.get(10, TimeUnit.SECONDS)
    }

    init {
        given("회차를 끝내는 트랜잭션이 회차 행을 잠근 상태에서") {
            val userId = fixture.createUser()
            val performanceId = fixture.createPerformance(userId)

            `when`("같은 사용자가 진행 중인 회차를 조회하면") {
                val (found, ended) = requestWhileEnding(performanceId) { performanceWriteService.findCurrentPerformance(userId) }

                then("교착 없이 기다렸다가, 끝난 회차이므로 없다고 답한다") {
                    found.exceptionOrNull() shouldBe null
                    found.getOrNull() shouldBe null
                }
                then("회차는 성공으로 끝난다") {
                    ended.exceptionOrNull() shouldBe null
                    fixture.performanceResult(performanceId) shouldBe "SUCCESS"
                }
            }
        }

        given("회차를 끝내는 트랜잭션이 회차 행을 잠갔을 때") {
            val userId = fixture.createUser()
            val performanceId = fixture.createPerformance(userId)

            `when`("같은 사용자가 회차를 중단하면") {
                val (abandoned, ended) = requestWhileEnding(performanceId) { performanceWriteService.abandon(userId) }

                then("교착 없이 끝나고, 먼저 정해진 결과(성공)가 그대로다") {
                    abandoned.exceptionOrNull() shouldBe null
                    ended.exceptionOrNull() shouldBe null
                    fixture.performanceResult(performanceId) shouldBe "SUCCESS"
                }
            }
        }
    }
}
