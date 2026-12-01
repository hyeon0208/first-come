package io.github.hyeon0208.firstcome.practicequeue.application

import io.github.hyeon0208.firstcome.performance.Difficulty
import java.time.Duration
import java.time.LocalDateTime

// 연습 시작 줄을 담는 곳. MySQL과 Redis 구현을 바꿔 끼운다(spec 6장 "저장소").
// 시각은 저장소의 시계(MySQL은 DB 시각)로 잰다. 서버가 여러 대여도 판정이 같아야 하기 때문이다.
interface PracticeQueueStore {
    // 줄 맨 뒤에 세운다. 이미 서 있으면(대기·차례) 그대로 둔다. 차례 놓침·빠짐으로 남은 행은 지우고 새로 선다.
    fun join(userId: Long, showId: Long, difficulty: Difficulty)

    fun find(userId: Long): QueueEntry?

    // 살아 있다는 신호(화면의 순번 조회)
    fun touch(userId: Long)

    fun remove(userId: Long)

    // 차례가 끝난 사람은 차례 놓침, 오래 소식이 없는 사람은 빠짐으로 바꾼다.
    fun markGone(silentAfter: Duration)

    // 맨 앞에서부터 count명을 차례로 바꾼다. 차례가 된 사용자 id를 돌려준다.
    fun grantTurns(count: Int, turnDuration: Duration): List<Long>

    // 차례를 쥔(끝나는 시각 전) 사람 수
    fun turnHolderCount(): Int

    // 차례를 쥔(끝나는 시각 전) 사용자
    fun turnHolders(): List<Long>

    fun waitingCount(): Int

    // 그중 차례를 쥔(끝나는 시각 전) 사용자와 차례가 끝나는 시각
    fun findTurns(userIds: Collection<Long>): Map<Long, LocalDateTime>

    fun now(): LocalDateTime
}

data class QueueEntry(
    val userId: Long,
    val showId: Long,
    val difficulty: Difficulty,
    val status: QueueEntryStatus,
    // 대기일 때만: 나의 순서(1부터)와 내 앞 인원
    val position: Int?,
    val aheadCount: Int?,
    val initialPosition: Int,
    val turnExpiresAt: LocalDateTime?,
    val now: LocalDateTime,
)

enum class QueueEntryStatus {
    WAITING,
    TURN,
    MISSED,
    REMOVED,
}
