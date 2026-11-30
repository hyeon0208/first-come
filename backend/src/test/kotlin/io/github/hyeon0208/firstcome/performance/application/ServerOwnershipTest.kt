package io.github.hyeon0208.firstcome.performance.application

import io.github.hyeon0208.firstcome.performance.infrastructure.JpaPerformanceRepository
import io.github.hyeon0208.firstcome.support.test.BaseServiceTest
import io.kotest.matchers.shouldBe
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.jdbc.core.JdbcTemplate

// 서버가 여러 대일 때 회차는 만든 서버가 맡는다. 서버는 자기 회차만 끝내고, 소식이 끊긴 서버의 회차는 정리 작업이 끝낸다(ADR 0008).
// 이 테스트의 서버 이름은 test-server다(application-test.yml).
class ServerOwnershipTest : BaseServiceTest() {
    @Autowired
    private lateinit var performanceRepository: JpaPerformanceRepository

    @Autowired
    private lateinit var performanceWriteService: PerformanceWriteService

    @Autowired
    private lateinit var bookingProperties: BookingProperties

    @Autowired
    private lateinit var jdbcTemplate: JdbcTemplate

    private fun ownerOf(performanceId: Long): String =
        jdbcTemplate.queryForObject("SELECT owner_server FROM performances WHERE id = ?", String::class.java, performanceId)!!

    // 다른 서버가 만든 회차로 바꾼다.
    private fun handOver(performanceId: Long, server: String) {
        jdbcTemplate.update("UPDATE performances SET owner_server = ? WHERE id = ?", server, performanceId)
    }

    // 그 서버가 secondsAgo초 전에 마지막으로 살아 있다는 표시를 적은 것으로 둔다(DB 시각 기준).
    private fun lastSeen(server: String, secondsAgo: Long) {
        jdbcTemplate.update("INSERT INTO server_heartbeats (server, last_seen_at) VALUES (?, NOW(6) - INTERVAL ? SECOND)", server, secondsAgo)
    }

    init {
        given("이 서버가 회차 하나를, 다른 서버가 회차 하나를 맡고 있을 때") {
            val myUserId = fixture.createUser()
            val mine = fixture.createPerformance(myUserId)
            val othersUserId = fixture.createUser()
            val others = fixture.createPerformance(othersUserId)
            handOver(others, "other-server")

            `when`("이 서버가 내려가며 자기 회차를 끝내면") {
                val count = performanceWriteService.endOwnedBy("test-server")

                then("회차를 만든 서버가 맡은 서버로 적혀 있었다") {
                    ownerOf(mine) shouldBe "test-server"
                }
                then("자기 회차만 중단으로 끝나고, 다른 서버의 회차는 계속된다") {
                    count shouldBe 1
                    fixture.performanceResult(mine) shouldBe "ABANDONED"
                    fixture.recordResults(myUserId) shouldBe listOf("ABANDONED")
                    fixture.performanceResult(others) shouldBe null
                    fixture.recordResults(othersUserId) shouldBe emptyList()
                }
            }
        }

        given("살아 있다는 표시가 29초 전인 서버, 31초 전인 서버, 표시가 아예 없는 서버가 회차를 하나씩 맡고 있을 때") {
            val recent = fixture.createPerformance(fixture.createUser())
            handOver(recent, "server-29s")
            val silent = fixture.createPerformance(fixture.createUser())
            handOver(silent, "server-31s")
            val unknown = fixture.createPerformance(fixture.createUser())
            handOver(unknown, "server-unknown")
            // 표시는 회차를 다 만든 뒤 적는다. 회차 만들기(좌석 1,008석)가 1초 넘게 걸리면 29초가 30초를 넘기 때문이다.
            lastSeen("server-29s", 29)
            lastSeen("server-31s", 31)

            `when`("정리 작업이 돌면") {
                PerformanceSweeper(performanceRepository, performanceWriteService, bookingProperties, testClock).sweep()

                then("30초 넘게 소식이 없는 서버와 표시가 없는 서버가 맡은 회차만 중단으로 끝난다") {
                    fixture.performanceResult(recent) shouldBe null
                    fixture.performanceResult(silent) shouldBe "ABANDONED"
                    fixture.performanceResult(unknown) shouldBe "ABANDONED"
                }
            }
        }
    }
}
