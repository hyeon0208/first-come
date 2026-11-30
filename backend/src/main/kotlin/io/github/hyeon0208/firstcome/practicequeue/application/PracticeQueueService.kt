package io.github.hyeon0208.firstcome.practicequeue.application

import io.github.hyeon0208.firstcome.performance.Difficulty
import io.github.hyeon0208.firstcome.performance.application.PracticeQueue
import io.github.hyeon0208.firstcome.performance.application.dto.PracticeQueueState
import io.github.hyeon0208.firstcome.performance.application.dto.PracticeQueueStatus
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional

// 연습 시작 줄에서 사용자 한 명의 일: 줄 서기, 내 상태, 나가기. 회차 만들기(performance)가 PracticeQueue로 부른다.
@Service
@Transactional
class PracticeQueueService(
    private val store: PracticeQueueStore,
) : PracticeQueue {
    override fun hasTurn(userId: Long): Boolean = store.hasTurn(userId)

    override fun turnHolderCount(): Int = store.turnHolderCount()

    override fun waitingCount(): Int = store.waitingCount()

    override fun join(userId: Long, showId: Long, difficulty: Difficulty): PracticeQueueStatus {
        store.join(userId, showId, difficulty)
        return statusOf(userId)
    }

    override fun remove(userId: Long) = store.remove(userId)

    // 내 상태. 조회 자체가 살아 있다는 신호다(design L7).
    fun getStatus(userId: Long): PracticeQueueStatus {
        store.touch(userId)
        return statusOf(userId)
    }

    private fun statusOf(userId: Long): PracticeQueueStatus {
        val entry = store.find(userId)
            ?: return PracticeQueueStatus(PracticeQueueState.NONE, null, null, null, null, null, store.now(), null, null)
        return PracticeQueueStatus(
            status = PracticeQueueState.valueOf(entry.status.name),
            position = entry.position,
            aheadCount = entry.aheadCount,
            initialPosition = entry.initialPosition,
            estimatedWaitSeconds = null,
            turnExpiresAt = entry.turnExpiresAt,
            serverNow = entry.now,
            showId = entry.showId,
            difficulty = entry.difficulty,
        )
    }
}
