package io.github.hyeon0208.firstcome.practicequeue.api

import io.github.hyeon0208.firstcome.support.test.BaseControllerTest
import io.kotest.matchers.shouldBe
import jakarta.servlet.http.Cookie
import org.springframework.http.MediaType
import org.springframework.test.context.TestPropertySource
import org.springframework.test.web.servlet.delete
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.post

// 연습 시작 줄을 HTTP로: 상한이 차면 202로 줄에 서고, 내 상태를 묻고, 나간다. 상한을 1로 줄여 잰다.
@TestPropertySource(properties = ["booking.max-active-performances=1"])
class PracticeQueueApiTest : BaseControllerTest() {
    private fun signUp(): Cookie =
        mockMvc.post("/api/v1/users") {
            contentType = MediaType.APPLICATION_JSON
            content = """{"nickname": "연습생"}"""
        }.andReturn().response.getCookie("fc_session")!!

    private fun start(session: Cookie) =
        mockMvc.post("/api/v1/performances") {
            cookie(session)
            contentType = MediaType.APPLICATION_JSON
            content = """{"showId": 1, "difficulty": "HARD"}"""
        }

    init {
        given("한 사람이 자리 하나를 쓰고 있을 때") {
            start(signUp()).andExpect { status { isCreated() } }
            val waiter = signUp()

            `when`("다른 사람이 연습을 시작하면") {
                val result = start(waiter)

                then("202로 줄 상태를 받는다") {
                    result.andExpect {
                        status { isAccepted() }
                        jsonPath("$.status") { value("WAITING") }
                        jsonPath("$.position") { value(1) }
                        jsonPath("$.aheadCount") { value(0) }
                        jsonPath("$.initialPosition") { value(1) }
                        jsonPath("$.difficulty") { value("HARD") }
                        jsonPath("$.estimatedWaitSeconds") { value(null) }
                    }
                }
            }

            `when`("내 줄 상태를 물으면") {
                val result = mockMvc.get("/api/v1/practice-queue/me") { cookie(waiter) }

                then("같은 자리와 서버 시각이 나온다") {
                    result.andExpect {
                        status { isOk() }
                        jsonPath("$.status") { value("WAITING") }
                        jsonPath("$.position") { value(1) }
                        jsonPath("$.serverNow") { exists() }
                    }
                }
            }

            `when`("줄을 나가면") {
                val result = mockMvc.delete("/api/v1/practice-queue/me") { cookie(waiter) }

                then("204이고 내 상태는 없음이 된다") {
                    result.andExpect { status { isNoContent() } }
                    mockMvc.get("/api/v1/practice-queue/me") { cookie(waiter) }.andExpect {
                        jsonPath("$.status") { value("NONE") }
                        jsonPath("$.position") { value(null) }
                    }
                }
            }
        }
    }
}
