package io.github.hyeon0208.firstcome.performance.application.dto

// 연습 시작의 결과: 회차를 만들었거나, 줄에 섰거나.
sealed interface StartPracticeResult {
    data class Created(val performance: PerformanceResponse) : StartPracticeResult

    data class Queued(val queue: PracticeQueueStatus) : StartPracticeResult
}
