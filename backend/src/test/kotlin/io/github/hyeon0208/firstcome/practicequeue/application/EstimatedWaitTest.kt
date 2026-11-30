package io.github.hyeon0208.firstcome.practicequeue.application

import io.github.hyeon0208.firstcome.support.test.BaseServiceTest
import io.kotest.matchers.shouldBe
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.jdbc.core.JdbcTemplate

// 예상 대기(design L10): (앞 인원 + 1) × 평균 연습 시간 ÷ 상한(5). 최근 30분에 끝난 회차가 5개보다 적으면 모른다.
class EstimatedWaitTest : BaseServiceTest() {
    @Autowired
    private lateinit var estimatedWait: EstimatedWait

    @Autowired
    private lateinit var jdbcTemplate: JdbcTemplate

    // 오픈부터 elapsedSeconds 걸려 minutesAgo분 전에 끝난 기록. 시각은 테스트 시계 기준이다.
    private fun record(performanceId: Long, elapsedSeconds: Long, minutesAgo: Long) {
        jdbcTemplate.update(
            "INSERT INTO records (user_id, performance_id, show_title, difficulty, result, elapsed_seconds, ended_at) VALUES (1, ?, '공연', 'EASY', 'SUCCESS', ?, ?)",
            performanceId,
            elapsedSeconds,
            java.time.LocalDateTime.now(testClock).minusMinutes(minutesAgo),
        )
    }

    init {
        given("최근 30분에 끝난 회차가 4개뿐일 때") {
            (1L..4L).forEach { record(it, 50, 5) }
            record(5, 50, 31)

            `when`("예상 대기를 구하면") {
                estimatedWait.refresh()

                then("모른다(30분보다 오래된 회차는 세지 않는다)") {
                    estimatedWait.secondsFor(0) shouldBe null
                }
            }
        }

        given("최근 30분에 끝난 회차가 5개이고 오픈부터 평균 50초 걸렸을 때") {
            listOf(30L, 40L, 50L, 60L, 70L).forEachIndexed { index, elapsed -> record(index + 1L, elapsed, 10) }

            `when`("예상 대기를 구하면") {
                estimatedWait.refresh()

                then("한 판은 오픈까지 10초를 더한 60초이고, 앞 인원 + 1명을 상한 5로 나눈다") {
                    estimatedWait.secondsFor(0) shouldBe 12
                    estimatedWait.secondsFor(9) shouldBe 120
                }
            }
        }
    }
}
