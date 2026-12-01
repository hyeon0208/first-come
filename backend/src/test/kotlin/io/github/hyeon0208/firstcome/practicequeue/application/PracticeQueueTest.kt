package io.github.hyeon0208.firstcome.practicequeue.application

import io.github.hyeon0208.firstcome.performance.Difficulty
import io.github.hyeon0208.firstcome.performance.PerformanceResult
import io.github.hyeon0208.firstcome.performance.application.PerformanceWriteService
import io.github.hyeon0208.firstcome.performance.application.dto.CreatePerformanceRequest
import io.github.hyeon0208.firstcome.performance.application.dto.PracticeQueueState
import io.github.hyeon0208.firstcome.performance.application.dto.StartPracticeResult
import io.github.hyeon0208.firstcome.performance.domain.PerformanceErrorCode
import io.github.hyeon0208.firstcome.support.error.BusinessException
import io.github.hyeon0208.firstcome.support.test.BaseSpringTest
import io.github.hyeon0208.firstcome.support.test.MySqlContainerConfiguration
import io.github.hyeon0208.firstcome.support.test.RedisContainerConfiguration
import io.github.hyeon0208.firstcome.support.test.TestBeanConfiguration
import io.github.hyeon0208.firstcome.support.test.runConcurrently
import io.kotest.assertions.throwables.shouldThrow
import io.kotest.core.test.TestCase
import io.kotest.matchers.shouldBe
import io.kotest.matchers.types.shouldBeInstanceOf
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.context.annotation.Import
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.test.context.ActiveProfiles
import org.springframework.transaction.support.TransactionTemplate
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

// 연습 시작 줄(design 3장 L1~L7, spec 6장). 상한을 2로 줄여 잰다. 입장시키기는 주기 작업 대신 직접 부른다.
// 같은 검사를 MySQL 구현(이 클래스)과 Redis 구현(RedisPracticeQueueTest)에 돌린다.
@SpringBootTest(properties = ["booking.max-active-performances=2"])
@ActiveProfiles("test")
@Import(TestBeanConfiguration::class, MySqlContainerConfiguration::class, MySqlQueueTestControl::class)
class PracticeQueueTest : PracticeQueueSpec()

@SpringBootTest(properties = ["booking.max-active-performances=2", "practice-queue.store=redis"])
@ActiveProfiles("test")
@Import(TestBeanConfiguration::class, MySqlContainerConfiguration::class, RedisContainerConfiguration::class, RedisQueueTestControl::class)
class RedisPracticeQueueTest : PracticeQueueSpec()

abstract class PracticeQueueSpec : BaseSpringTest() {
    @Autowired
    private lateinit var control: QueueTestControl

    override suspend fun beforeTest(testCase: TestCase) {
        super.beforeTest(testCase)
        if (testCase.parent == null) control.clear()
    }

    @Autowired
    private lateinit var performanceWriteService: PerformanceWriteService

    @Autowired
    private lateinit var practiceQueueService: PracticeQueueService

    @Autowired
    private lateinit var admission: PracticeQueueAdmission

    @Autowired
    private lateinit var jdbcTemplate: JdbcTemplate

    @Autowired
    private lateinit var transactionTemplate: TransactionTemplate

    private fun start(userId: Long, showId: Long = 1, difficulty: Difficulty = Difficulty.EASY): StartPracticeResult =
        performanceWriteService.startPractice(userId, CreatePerformanceRequest(showId = showId, difficulty = difficulty))

    private fun status(userId: Long) = practiceQueueService.getStatus(userId)


    init {
        given("자리 2개가 모두 찼을 때") {
            val first = fixture.createUser()
            val second = fixture.createUser()
            val performanceId = fixture.createPerformance(first)
            fixture.createPerformance(second)
            val third = fixture.createUser()
            val fourth = fixture.createUser()

            `when`("두 사람이 차례로 연습을 시작하면") {
                val thirdResult = start(third, showId = 1, difficulty = Difficulty.HARD)
                val fourthResult = start(fourth)

                then("줄 선 순서대로 1번, 2번이 되고 고른 공연·난이도가 남는다") {
                    thirdResult.shouldBeInstanceOf<StartPracticeResult.Queued>().queue.position shouldBe 1
                    fourthResult.shouldBeInstanceOf<StartPracticeResult.Queued>().queue.position shouldBe 2
                    status(third).difficulty shouldBe Difficulty.HARD
                    status(fourth).aheadCount shouldBe 1
                    status(fourth).initialPosition shouldBe 2
                }
            }

            `when`("줄에 선 사람이 다시 연습 시작을 누르면") {
                val again = start(third, difficulty = Difficulty.EASY)

                then("같은 자리 그대로이고 공연·난이도도 바뀌지 않는다") {
                    again.shouldBeInstanceOf<StartPracticeResult.Queued>().queue.position shouldBe 1
                    status(third).difficulty shouldBe Difficulty.HARD
                }
            }

            `when`("회차 하나가 끝나고 입장시키기가 돌면") {
                performanceWriteService.end(performanceId, PerformanceResult.ABANDONED)
                val admitted = admission.admit()

                then("맨 앞 한 사람만 차례가 되고, 뒤 사람은 다음 차례가 된다") {
                    admitted shouldBe listOf(third)
                    status(third).status shouldBe PracticeQueueState.TURN
                    status(fourth).position shouldBe 1
                }
            }

            `when`("자리가 비지 않았는데 입장시키기가 한 번 더 돌면") {
                val admitted = admission.admit()

                then("차례를 쥔 사람의 자리를 세어 아무도 차례가 되지 않는다") {
                    admitted shouldBe emptyList()
                }
            }

            `when`("새로 온 사람이 연습 시작을 누르면") {
                val newcomer = fixture.createUser()
                val result = start(newcomer)

                then("차례를 쥔 자리를 빼앗지 못하고 줄 맨 뒤에 선다") {
                    result.shouldBeInstanceOf<StartPracticeResult.Queued>().queue.position shouldBe 2
                }
            }

            `when`("차례를 쥔 사람이 연습 시작을 누르면") {
                val result = start(third)

                then("회차가 만들어지고 줄에서 빠진다") {
                    result.shouldBeInstanceOf<StartPracticeResult.Created>()
                    status(third).status shouldBe PracticeQueueState.NONE
                }
            }
        }

        given("자리가 하나 남았지만 줄에 누가 서 있을 때") {
            val users = List(3) { fixture.createUser() }
            fixture.createPerformance(users[0])
            fixture.createPerformance(users[1])
            start(users[2])
            jdbcTemplate.update("UPDATE performances SET status = 'ENDED', result = 'ABANDONED', ended_at = NOW(6), active_user_id = NULL WHERE user_id = ?", users[0])
            val newcomer = fixture.createUser()

            `when`("새로 온 사람이 연습 시작을 누르면") {
                val result = start(newcomer)

                then("빈 자리를 바로 쓰지 않고 줄 뒤에 선다(L1)") {
                    result.shouldBeInstanceOf<StartPracticeResult.Queued>().queue.position shouldBe 2
                }
            }
        }

        given("진행 중인 회차가 있는 사용자") {
            val userId = fixture.createUser()
            fixture.createPerformance(userId)

            `when`("다시 연습 시작을 누르면") {
                then("줄에 서지 않고 ALREADY_IN_PROGRESS로 거절된다") {
                    shouldThrow<BusinessException> { start(userId) }.errorCode shouldBe PerformanceErrorCode.ALREADY_IN_PROGRESS
                    status(userId).status shouldBe PracticeQueueState.NONE
                }
            }
        }

        given("줄에 선 사람들의 소식과 차례 시간이 제각각일 때") {
            fixture.createPerformance(fixture.createUser())
            fixture.createPerformance(fixture.createUser())
            val silent91 = fixture.createUser().also { start(it) }
            val silent89 = fixture.createUser().also { start(it) }
            val turnExpired = fixture.createUser().also { start(it) }
            control.expiredTurn(turnExpired)
            control.lastSeen(silent91, 91)
            control.lastSeen(silent89, 89)

            `when`("입장시키기가 돌면") {
                admission.admit()

                then("90초 넘게 소식이 없으면 빠짐, 차례 시간이 지나면 차례 놓침, 89초는 그대로다") {
                    status(silent91).status shouldBe PracticeQueueState.REMOVED
                    status(turnExpired).status shouldBe PracticeQueueState.MISSED
                    status(silent89).status shouldBe PracticeQueueState.WAITING
                    status(silent89).position shouldBe 1
                }
            }

            `when`("빠진 사람이 다시 연습 시작을 누르면") {
                val result = start(silent91)

                then("맨 뒤에 새로 선다(L5)") {
                    result.shouldBeInstanceOf<StartPracticeResult.Queued>().queue.position shouldBe 2
                }
            }
        }

        given("어려움으로 줄에 서서 차례를 쥔 사용자") {
            val holder = fixture.createUser()
            val occupant = fixture.createUser()
            val occupied = fixture.createPerformance(occupant)
            fixture.createPerformance(fixture.createUser())
            start(holder, difficulty = Difficulty.HARD)
            performanceWriteService.end(occupied, PerformanceResult.ABANDONED)
            admission.admit()

            `when`("두 탭에서 쉬움으로 동시에 연습 시작을 누르면") {
                val results = runConcurrently(List(2) { { start(holder, difficulty = Difficulty.EASY) } })

                then("회차는 하나만, 줄 설 때 고른 어려움으로 만들어지고 다른 요청은 ALREADY_IN_PROGRESS다. 줄에도 남지 않는다") {
                    results.count { it.getOrNull() is StartPracticeResult.Created } shouldBe 1
                    results.mapNotNull { (it.exceptionOrNull() as? BusinessException)?.errorCode } shouldBe listOf(PerformanceErrorCode.ALREADY_IN_PROGRESS)
                    jdbcTemplate.queryForObject("SELECT difficulty FROM performances WHERE active_user_id = ?", String::class.java, holder) shouldBe "HARD"
                    status(holder).status shouldBe PracticeQueueState.NONE
                }
            }
        }

        given("차례 시간이 지났지만 정리 작업이 아직 돌지 않은 사용자") {
            fixture.createPerformance(fixture.createUser())
            fixture.createPerformance(fixture.createUser())
            val expired = fixture.createUser().also { start(it) }
            fixture.createUser().also { start(it) }
            control.expiredTurn(expired)

            `when`("다시 줄 서기를 누르면") {
                val result = start(expired)

                then("지난 차례를 버리고 맨 뒤에 새로 선다") {
                    result.shouldBeInstanceOf<StartPracticeResult.Queued>().queue.position shouldBe 2
                }
            }
        }

        given("차례를 놓친 사람과 줄에서 빠진 사람이 있을 때") {
            fixture.createPerformance(fixture.createUser())
            fixture.createPerformance(fixture.createUser())
            val removed = fixture.createUser().also { start(it) }
            val missed = fixture.createUser().also { start(it) }
            val recentlyRemoved = fixture.createUser().also { start(it) }
            control.lastSeen(removed, 91)
            control.lastSeen(recentlyRemoved, 91)
            control.expiredTurn(missed)
            admission.admit()
            control.goneSince(removed, 3601)
            control.goneSince(missed, 3601)
            control.goneSince(recentlyRemoved, 3599)

            `when`("한 시간이 지난 뒤 입장시키기가 돌면") {
                admission.admit()

                then("한 시간 지난 놓침·빠짐은 지워지고, 한 시간이 안 된 것은 남는다") {
                    status(removed).status shouldBe PracticeQueueState.NONE
                    status(missed).status shouldBe PracticeQueueState.NONE
                    status(recentlyRemoved).status shouldBe PracticeQueueState.REMOVED
                }
            }
        }

        given("줄에 누가 서 있고, 다른 요청이 회차 만들기 잠금을 쥐고 있을 때") {
            fixture.createPerformance(fixture.createUser())
            fixture.createPerformance(fixture.createUser())
            start(fixture.createUser())
            val newcomer = fixture.createUser()
            val lockHeld = CountDownLatch(1)
            val release = CountDownLatch(1)
            val holder = Thread {
                transactionTemplate.execute {
                    jdbcTemplate.queryForObject("SELECT id FROM performance_creation_lock WHERE id = 1 FOR UPDATE", Int::class.java)
                    lockHeld.countDown()
                    release.await(10, TimeUnit.SECONDS)
                }
            }.apply { start() }
            lockHeld.await(5, TimeUnit.SECONDS)

            `when`("새로 온 사람이 연습 시작을 누르면") {
                val started = System.nanoTime()
                val result = runCatching { start(newcomer) }
                val elapsedMillis = (System.nanoTime() - started) / 1_000_000
                release.countDown()
                holder.join()

                then("잠금을 기다리지 않고 바로 줄 뒤에 선다(spec 6장 0번)") {
                    result.getOrThrow().shouldBeInstanceOf<StartPracticeResult.Queued>().queue.position shouldBe 2
                    (elapsedMillis < 2_000) shouldBe true
                }
            }
        }

        given("줄 맨 앞 사람이 다른 탭에서 이미 연습을 시작했을 때") {
            val users = List(2) { fixture.createUser() }
            val occupied = fixture.createPerformance(users[0])
            fixture.createPerformance(users[1])
            val front = fixture.createUser().also { start(it) }
            val next = fixture.createUser().also { start(it) }
            performanceWriteService.end(occupied, PerformanceResult.ABANDONED)
            // 다른 탭이 회차를 만든 것처럼, 줄에 남긴 채 회차를 하나 더 둔다.
            jdbcTemplate.update(
                "UPDATE performances SET status = 'ACTIVE', result = NULL, ended_at = NULL, active_user_id = ?, user_id = ? WHERE id = ?",
                front,
                front,
                occupied,
            )
            jdbcTemplate.update("UPDATE performances SET status = 'ENDED', result = 'ABANDONED', ended_at = NOW(6), active_user_id = NULL WHERE active_user_id = ?", users[1])

            `when`("입장시키기가 두 번 돌면") {
                val first = admission.admit()
                val second = admission.admit()

                then("이미 연습 중인 사람의 차례는 거두고 줄에서 빼며, 그 자리는 다음 입장시키기에 뒷사람이 받는다") {
                    first shouldBe emptyList()
                    status(front).status shouldBe PracticeQueueState.NONE
                    second shouldBe listOf(next)
                }
            }
        }

        given("차례를 쥔 사람이 이미 다른 탭에서 연습 중일 때(지난 입장시키기가 거두지 못함)") {
            val users = List(2) { fixture.createUser() }
            val occupied = fixture.createPerformance(users[0])
            fixture.createPerformance(users[1])
            val holder = fixture.createUser().also { start(it) }
            val next = fixture.createUser().also { start(it) }
            performanceWriteService.end(occupied, PerformanceResult.ABANDONED)
            admission.admit() shouldBe listOf(holder)
            // 차례를 받은 뒤 다른 탭에서 회차를 만든 것처럼 둔다(줄에는 차례가 남음).
            jdbcTemplate.update(
                "UPDATE performances SET status = 'ACTIVE', result = NULL, ended_at = NULL, active_user_id = ?, user_id = ? WHERE id = ?",
                holder,
                holder,
                occupied,
            )
            jdbcTemplate.update("UPDATE performances SET status = 'ENDED', result = 'ABANDONED', ended_at = NOW(6), active_user_id = NULL WHERE active_user_id = ?", users[1])

            `when`("다음 입장시키기가 돌면") {
                val granted = admission.admit()

                then("남은 차례를 거두고, 그 자리를 뒷사람에게 준다") {
                    status(holder).status shouldBe PracticeQueueState.NONE
                    granted shouldBe listOf(next)
                }
            }
        }

        given("줄에 4명이 서 있고 자리 2개가 비었을 때") {
            val users = List(4) { fixture.createUser() }
            fixture.createPerformance(users[0])
            fixture.createPerformance(users[1])
            val waiting = List(4) { fixture.createUser().also { start(it) } }
            users.take(2).forEach { jdbcTemplate.update("UPDATE performances SET status = 'ENDED', result = 'ABANDONED', ended_at = NOW(6), active_user_id = NULL WHERE user_id = ?", it) }

            `when`("두 서버가 동시에 입장시키기를 돌리면") {
                val results = runConcurrently(List(2) { { admission.admit() } })

                then("빈 자리 수만큼만, 맨 앞 두 사람에게 차례가 간다") {
                    results.flatMap { it.getOrThrow() }.sorted() shouldBe waiting.take(2).sorted()
                }
            }
        }
    }
}
