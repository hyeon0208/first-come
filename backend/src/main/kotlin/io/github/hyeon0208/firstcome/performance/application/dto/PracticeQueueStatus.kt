package io.github.hyeon0208.firstcome.performance.application.dto

import io.github.hyeon0208.firstcome.performance.Difficulty
import java.time.LocalDateTime

// 연습 시작 줄에서의 내 상태.
data class PracticeQueueStatus(
    val status: PracticeQueueState,
    // 나의 순서(1부터). 대기일 때만 있다.
    val position: Int?,
    // 내 앞에서 기다리는 사람 수. 대기일 때만 있다.
    val aheadCount: Int?,
    // 줄 섰을 때의 순서. 화면의 진행 막대가 쓴다.
    val initialPosition: Int?,
    // 예상 대기(초). 최근에 끝난 회차가 적어 모르면 없다.
    val estimatedWaitSeconds: Long?,
    // 차례가 끝나는 시각. 차례일 때만 있다.
    val turnExpiresAt: LocalDateTime?,
    val serverNow: LocalDateTime,
    // 줄 설 때 고른 공연·난이도. 줄에 없으면 없다.
    val showId: Long?,
    val difficulty: Difficulty?,
)

enum class PracticeQueueState {
    WAITING,
    TURN,
    MISSED,
    REMOVED,
    NONE,
}
