package io.github.hyeon0208.firstcome.performance.application

import io.github.hyeon0208.firstcome.performance.Difficulty
import io.github.hyeon0208.firstcome.performance.application.dto.QueueResponse
import io.github.hyeon0208.firstcome.performance.domain.PerformanceErrorCode
import io.github.hyeon0208.firstcome.support.error.BusinessException
import io.github.hyeon0208.firstcome.support.test.BaseServiceTest
import io.kotest.assertions.throwables.shouldThrow
import io.kotest.matchers.longs.shouldBeBetween
import io.kotest.matchers.longs.shouldBeGreaterThan
import io.kotest.matchers.shouldBe
import java.time.Duration
import java.time.LocalDateTime
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.jdbc.core.JdbcTemplate

// 회차 안 대기열: 예매하기를 누른 시각으로 줄 번호가 정해지고, 대기순서가 0이 되어야 좌석 화면에 들어간다.
class BookingQueueTest : BaseServiceTest() {
    @Autowired
    private lateinit var bookingFacade: BookingFacade

    @Autowired
    private lateinit var performanceWriteService: PerformanceWriteService

    @Autowired
    private lateinit var jdbcTemplate: JdbcTemplate

    private fun errorCodeOf(block: () -> Unit) = shouldThrow<BusinessException>(block).errorCode

    // 연습을 시작하고 예매 오픈 뒤 afterOpen만큼 시계를 옮긴다.
    private fun openedPerformance(userId: Long, difficulty: Difficulty, afterOpen: Duration): Long {
        val performanceId = fixture.createPerformance(userId, difficulty = difficulty)
        testClock.advance(Duration.ofSeconds(10).plus(afterOpen))
        return performanceId
    }

    private fun waitUntilEntered(userId: Long, performanceId: Long, limitSeconds: Int): Int {
        repeat(limitSeconds) { second ->
            testClock.advance(Duration.ofSeconds(1))
            if (bookingFacade.getQueue(userId, performanceId).status == QueueResponse.Status.ENTERED) return second + 1
        }
        error("${limitSeconds}초 안에 입장하지 못했습니다.")
    }

    init {
        given("어려움 난이도에서 오픈 뒤 0.5초에 예매하기를 눌렀을 때") {
            val userId = fixture.createUser()
            val performanceId = openedPerformance(userId, Difficulty.HARD, Duration.ofMillis(500))
            val joined = bookingFacade.enter(userId, performanceId)

            `when`("줄 상태를 보면") {
                then("약 1만 4천 번째로 눌렀고, 입장 풀 밖이라 기다린다") {
                    joined.status shouldBe QueueResponse.Status.WAITING
                    joined.lineNumber.shouldBeBetween(14_300, 14_900)
                    joined.pressedSeconds shouldBe 0.5
                    joined.position shouldBe joined.initialPosition
                    joined.waitingCount shouldBe joined.position
                }
                then("좌석 화면의 요청은 NOT_ENTERED로 거절된다(줄을 건너뛸 수 없다)") {
                    errorCodeOf { bookingFacade.getSeatStatuses(userId, performanceId) } shouldBe PerformanceErrorCode.NOT_ENTERED
                    errorCodeOf { bookingFacade.preselect(userId, performanceId, 1) } shouldBe PerformanceErrorCode.NOT_ENTERED
                }
            }

            `when`("1초마다 대기순서를 물으면") {
                val waitedSeconds = waitUntilEntered(userId, performanceId, limitSeconds = 10)

                then("몇 초 안에(2~7초) 대기순서가 0이 되어 입장하고, 그 순간부터 좌석 선택 시간 10분이 흐른다") {
                    (waitedSeconds in 1..7) shouldBe true
                    bookingFacade.getState(userId, performanceId).seatSelectionExpiresAt shouldBe LocalDateTime.now(testClock).plusMinutes(10)
                }
                then("다시 예매하기를 눌러도(새로고침) 입장한 그대로이고 시계도 그대로다") {
                    testClock.advance(Duration.ofSeconds(30))
                    bookingFacade.enter(userId, performanceId).status shouldBe QueueResponse.Status.ENTERED
                    bookingFacade.getState(userId, performanceId).seatSelectionExpiresAt shouldBe LocalDateTime.now(testClock).plusMinutes(10).minusSeconds(30)
                }
            }
        }

        given("어려움 난이도에서 오픈 뒤 0.5초에 눌러 줄에서 기다리고 있을 때") {
            val userId = fixture.createUser()
            val performanceId = openedPerformance(userId, Difficulty.HARD, Duration.ofMillis(500))
            val first = bookingFacade.enter(userId, performanceId)

            `when`("1초 뒤 예매하기를 다시 누르면(새로고침)") {
                testClock.advance(Duration.ofSeconds(1))
                val second = bookingFacade.enter(userId, performanceId)

                then("그 시각으로 다시 서서 줄 맨 뒤로 간다") {
                    second.lineNumber shouldBeGreaterThan first.lineNumber
                    second.pressedSeconds shouldBe 1.5
                    second.status shouldBe QueueResponse.Status.WAITING
                }
                then("1초 뒤에는 내 뒤에도 줄이 생겨 현재 대기인원이 내 대기순서보다 많다") {
                    testClock.advance(Duration.ofSeconds(1))
                    val later = bookingFacade.getQueue(userId, performanceId)
                    later.waitingCount shouldBeGreaterThan later.position
                }
            }
        }

        given("어려움 난이도에서 줄에서 기다리는 사이 모든 좌석이 팔려 회차가 매진으로 끝났을 때") {
            val userId = fixture.createUser()
            val performanceId = openedPerformance(userId, Difficulty.HARD, Duration.ofSeconds(5))
            bookingFacade.enter(userId, performanceId)
            jdbcTemplate.update("UPDATE performance_seats SET status = 'RESERVED', participant_no = 1 WHERE performance_id = ?", performanceId)
            performanceWriteService.endIfSoldOut(performanceId)

            `when`("대기순서를 물으면") {
                then("SOLD_OUT으로 거절되고 기록은 매진이다") {
                    errorCodeOf { bookingFacade.getQueue(userId, performanceId) } shouldBe PerformanceErrorCode.SOLD_OUT
                    errorCodeOf { bookingFacade.enter(userId, performanceId) } shouldBe PerformanceErrorCode.SOLD_OUT
                    fixture.recordResults(userId) shouldBe listOf("SOLD_OUT")
                }
            }
        }

        given("보통 난이도에서 오픈 뒤 30초에 눌러 줄에서 기다리고 있을 때") {
            val userId = fixture.createUser()
            val performanceId = openedPerformance(userId, Difficulty.NORMAL, Duration.ofSeconds(30))
            bookingFacade.enter(userId, performanceId).status shouldBe QueueResponse.Status.WAITING

            `when`("오픈 뒤 10분이 지나 정리 작업이 돌아도") {
                testClock.advance(Duration.ofMinutes(10))
                performanceWriteService.endIfDue(performanceId)

                then("예매하기를 누른 회차라 끝내지 않는다(줄에서 기다리는 시간은 세지 않는다)") {
                    fixture.performanceResult(performanceId) shouldBe null
                }
                then("차례가 지나 있었으므로 대기순서를 묻지 않았어도 들여보낸다(좌석 선택 시간 10분이 이때 시작된다)") {
                    bookingFacade.getState(userId, performanceId).seatSelectionExpiresAt shouldBe LocalDateTime.now(testClock).plusMinutes(10)
                }
            }

            `when`("그 뒤로도 아무 요청 없이(화면을 닫음) 좌석 선택 시간 10분이 지나 정리 작업이 돌면") {
                testClock.advance(Duration.ofMinutes(10).plusSeconds(1))
                performanceWriteService.endIfDue(performanceId)

                then("시간 초과로 끝나 연습 자리를 붙잡지 않는다") {
                    fixture.recordResults(userId) shouldBe listOf("TIMEOUT")
                }
            }
        }

        given("쉬움 난이도에서 오픈 뒤 한참(1분) 지나 눌렀을 때") {
            val userId = fixture.createUser()
            val performanceId = openedPerformance(userId, Difficulty.EASY, Duration.ofMinutes(1))

            `when`("예매하기를 누르면") {
                val joined = bookingFacade.enter(userId, performanceId)

                then("줄이 입장 풀보다 짧아 기다리지 않고 바로 입장한다") {
                    joined.status shouldBe QueueResponse.Status.ENTERED
                    joined.position shouldBe 0L
                }
            }
        }

        given("예매하기를 누르지 않은 회차에서") {
            val userId = fixture.createUser()
            val performanceId = openedPerformance(userId, Difficulty.HARD, Duration.ofSeconds(1))

            `when`("대기순서를 물으면") {
                then("NOT_ENTERED로 거절된다") {
                    errorCodeOf { bookingFacade.getQueue(userId, performanceId) } shouldBe PerformanceErrorCode.NOT_ENTERED
                }
            }
        }
    }
}
