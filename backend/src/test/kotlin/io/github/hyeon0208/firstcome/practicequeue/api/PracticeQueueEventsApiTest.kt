package io.github.hyeon0208.firstcome.practicequeue.api

import io.github.hyeon0208.firstcome.practicequeue.application.PracticeQueueAdmission
import io.github.hyeon0208.firstcome.practicequeue.application.PracticeQueueEvents
import io.github.hyeon0208.firstcome.support.test.BaseControllerTest
import io.kotest.matchers.shouldBe
import io.kotest.matchers.string.shouldContain
import io.kotest.matchers.string.shouldNotContain
import jakarta.servlet.http.Cookie
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.http.MediaType
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.test.context.TestPropertySource
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.post

// 차례 알림(SSE): 차례가 되면 붙어 있는 연결에 turn을 한 번 보내고, 다시 붙으면 바로 보낸다. 상한 1.
@TestPropertySource(properties = ["booking.max-active-performances=1"])
class PracticeQueueEventsApiTest : BaseControllerTest() {
    @Autowired
    private lateinit var admission: PracticeQueueAdmission

    @Autowired
    private lateinit var events: PracticeQueueEvents

    @Autowired
    private lateinit var jdbcTemplate: JdbcTemplate

    private fun signUp(): Cookie =
        mockMvc.post("/api/v1/users") {
            contentType = MediaType.APPLICATION_JSON
            content = """{"nickname": "연습생"}"""
        }.andReturn().response.getCookie("fc_session")!!

    private fun start(session: Cookie) =
        mockMvc.post("/api/v1/performances") {
            cookie(session)
            contentType = MediaType.APPLICATION_JSON
            content = """{"showId": 1, "difficulty": "EASY"}"""
        }

    init {
        given("자리를 쓰던 회차가 끝나고, 줄에 선 사람이 알림에 붙어 있을 때") {
            start(signUp())
            val waiter = signUp()
            start(waiter).andExpect { status { isAccepted() } }
            val connection = mockMvc.get("/api/v1/practice-queue/events") { cookie(waiter) }
                .andExpect { request { asyncStarted() } }
                .andReturn()
            jdbcTemplate.update("UPDATE performances SET status = 'ENDED', result = 'ABANDONED', ended_at = NOW(6), active_user_id = NULL")

            `when`("입장시키기가 차례를 주고 알림 작업이 두 번 돌면") {
                admission.admit()
                events.notifyTurns()
                events.notifyTurns()

                then("turn 사건이 한 번만 오고 프록시가 모아 두지 않게 하는 헤더가 붙는다") {
                    val body = connection.response.contentAsString
                    body shouldContain "event:turn"
                    body shouldContain "turnExpiresAt"
                    body.split("event:turn").size - 1 shouldBe 1
                    connection.response.getHeader("X-Accel-Buffering") shouldBe "no"
                }
            }

            `when`("차례인 채로 새로 붙으면") {
                val again = mockMvc.get("/api/v1/practice-queue/events") { cookie(waiter) }.andReturn()

                then("바로 turn을 받는다") {
                    again.response.contentAsString shouldContain "event:turn"
                }
            }
        }

        given("줄에서 기다리는 사람이 알림에 붙을 때") {
            start(signUp())
            val waiter = signUp()
            start(waiter)

            `when`("붙으면") {
                val connection = mockMvc.get("/api/v1/practice-queue/events") { cookie(waiter) }.andReturn()

                then("아직 아무 사건도 오지 않는다") {
                    connection.response.contentAsString shouldNotContain "event:turn"
                }
            }
        }
    }
}
