package io.github.hyeon0208.firstcome.practicequeue.application

import io.github.hyeon0208.firstcome.performance.Difficulty
import io.github.hyeon0208.firstcome.performance.application.PracticeQueue
import io.github.hyeon0208.firstcome.performance.application.dto.CreatePerformanceRequest
import io.github.hyeon0208.firstcome.performance.application.dto.PracticeQueueState
import io.github.hyeon0208.firstcome.performance.application.dto.PracticeQueueStatus
import io.github.hyeon0208.firstcome.practicequeue.domain.PracticeQueueErrorCode
import io.github.hyeon0208.firstcome.support.error.BusinessException
import org.slf4j.LoggerFactory
import org.springframework.dao.DataAccessException
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional

// 연습 시작 줄에서 사용자 한 명의 일: 줄 서기, 내 상태, 나가기. 회차 만들기(performance)가 PracticeQueue로 부른다.
@Service
@Transactional
class PracticeQueueService(
    private val store: PracticeQueueStore,
    private val estimatedWait: EstimatedWait,
) : PracticeQueue {
    private val logger = LoggerFactory.getLogger(javaClass)

    override fun heldTurn(userId: Long): CreatePerformanceRequest? = available {
        store.find(userId)
            ?.takeIf { it.status == QueueEntryStatus.TURN && it.turnExpiresAt != null && it.turnExpiresAt > it.now }
            ?.let { CreatePerformanceRequest(showId = it.showId, difficulty = it.difficulty) }
    }

    override fun turnHolderCount(): Int = available { store.turnHolderCount() }

    override fun waitingCount(): Int = available { store.waitingCount() }

    override fun join(userId: Long, showId: Long, difficulty: Difficulty): PracticeQueueStatus = available {
        store.join(userId, showId, difficulty)
        statusOf(userId)
    }

    override fun remove(userId: Long) = available { store.remove(userId) }

    // 내 상태. 조회 자체가 살아 있다는 신호다(design L7).
    fun getStatus(userId: Long): PracticeQueueStatus = available {
        store.touch(userId)
        statusOf(userId)
    }

    fun leave(userId: Long) = available { store.remove(userId) }

    // 줄 저장소에 닿지 못하면 503으로 답한다(spec 6장). 진행 중인 연습은 줄과 무관하게 계속된다.
    private fun <T> available(block: () -> T): T =
        try {
            block()
        } catch (exception: DataAccessException) {
            logger.error("연습 시작 줄 저장소 오류", exception)
            throw BusinessException(PracticeQueueErrorCode.PRACTICE_QUEUE_UNAVAILABLE)
        }

    private fun statusOf(userId: Long): PracticeQueueStatus {
        val entry = store.find(userId)
            ?: return PracticeQueueStatus(PracticeQueueState.NONE, null, null, null, null, null, store.now(), null, null)
        return PracticeQueueStatus(
            status = PracticeQueueState.valueOf(entry.status.name),
            position = entry.position,
            aheadCount = entry.aheadCount,
            initialPosition = entry.initialPosition,
            estimatedWaitSeconds = entry.aheadCount?.let(estimatedWait::secondsFor),
            turnExpiresAt = entry.turnExpiresAt,
            serverNow = entry.now,
            showId = entry.showId,
            difficulty = entry.difficulty,
        )
    }
}
