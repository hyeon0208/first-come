package io.github.hyeon0208.firstcome.practicequeue.domain

import io.github.hyeon0208.firstcome.support.error.ErrorCode
import org.springframework.http.HttpStatus

enum class PracticeQueueErrorCode(
    override val status: HttpStatus,
    override val message: String,
) : ErrorCode {
    // 줄 저장소(MySQL·Redis)에 닿지 못할 때만 쓴다. 화면은 "줄 서기 실패" 토스트를 띄운다.
    PRACTICE_QUEUE_UNAVAILABLE(HttpStatus.SERVICE_UNAVAILABLE, "예매 진행 중 오류가 발생했습니다."),
}
