package io.github.hyeon0208.firstcome.practicequeue.application

import java.io.IOException
import java.time.Duration
import java.time.LocalDateTime
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import io.github.hyeon0208.firstcome.practicequeue.domain.PracticeQueueErrorCode
import io.github.hyeon0208.firstcome.support.error.BusinessException
import org.slf4j.LoggerFactory
import org.springframework.dao.DataAccessException
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Component
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter

// 차례 알림(SSE, spec Q6). 숨긴 탭은 브라우저가 조회를 1분에 한 번으로 늦춰 30초 차례를 놓치므로 서버가 먼저 알린다.
// 연결은 이 서버의 메모리에만 있다. 서버마다 1초에 한 번 자기에게 붙은 사용자의 차례를 한 번에 조회해 보낸다.
// 순번·생존 신호는 3초 조회가 맡고, 여기서는 사건 turn 하나만 보낸다.
@Component
class PracticeQueueEvents(
    private val store: PracticeQueueStore,
) {
    private val logger = LoggerFactory.getLogger(javaClass)
    private val emitters = ConcurrentHashMap<Long, CopyOnWriteArrayList<SseEmitter>>()

    // 같은 차례를 두 번 알리지 않으려고, 알린 차례의 끝나는 시각을 적어 둔다.
    private val notified = ConcurrentHashMap<Long, LocalDateTime>()

    fun connect(userId: Long): SseEmitter {
        // 다시 붙었을 때 이미 차례면 바로 알린다(다른 탭에서 알렸어도 이 탭은 모른다).
        // 맵에 넣기 전에 조회한다. 저장소 오류로 여기서 끝나면 연결이 맵에 남지 않고 503으로 답한다.
        val turn = try {
            store.findTurns(listOf(userId))[userId]
        } catch (exception: DataAccessException) {
            logger.error("연습 시작 줄 저장소 오류", exception)
            throw BusinessException(PracticeQueueErrorCode.PRACTICE_QUEUE_UNAVAILABLE)
        }
        val emitter = SseEmitter(TIMEOUT.toMillis())
        // 넣기와 빼기를 같은 키의 compute 안에서 해, 빈 목록을 지우는 순간 다른 탭이 지워질 목록에 들어가지 않게 한다.
        emitters.compute(userId) { _, current -> (current ?: CopyOnWriteArrayList()).apply { add(emitter) } }
        emitter.onCompletion { detach(userId, emitter) }
        emitter.onTimeout { detach(userId, emitter) }
        emitter.onError { detach(userId, emitter) }
        turn?.let { send(userId, emitter, it) }
        return emitter
    }

    // 빈 목록은 지워, 한 번 붙었던 사용자가 맵에 쌓이지 않게 한다.
    private fun detach(userId: Long, emitter: SseEmitter) {
        emitters.computeIfPresent(userId) { _, current -> current.apply { remove(emitter) }.ifEmpty { null } }
    }

    @Scheduled(fixedDelay = 1_000)
    fun notifyTurns() {
        val userIds = emitters.filterValues { it.isNotEmpty() }.keys
        if (userIds.isEmpty()) {
            notified.clear()
            return
        }
        store.findTurns(userIds).forEach { (userId, expiresAt) ->
            if (notified.put(userId, expiresAt) != expiresAt) {
                emitters[userId]?.forEach { send(userId, it, expiresAt) }
            }
        }
        notified.keys.retainAll(userIds)
    }

    // 프록시가 놀고 있는 연결을 끊지 않게 빈 줄(주석)을 보낸다.
    @Scheduled(fixedDelay = 20_000)
    fun keepAlive() {
        emitters.forEach { (userId, list) -> list.forEach { emitter -> trySend(userId, emitter) { it.send(SseEmitter.event().comment("")) } } }
    }

    private fun send(userId: Long, emitter: SseEmitter, expiresAt: LocalDateTime) {
        trySend(userId, emitter) { it.send(SseEmitter.event().name("turn").data(mapOf("turnExpiresAt" to expiresAt.toString()))) }
    }

    private fun trySend(userId: Long, emitter: SseEmitter, block: (SseEmitter) -> Unit) {
        try {
            block(emitter)
        } catch (exception: IOException) {
            logger.debug("차례 알림 연결이 끊김 userId={}", userId)
            detach(userId, emitter)
        } catch (exception: IllegalStateException) {
            detach(userId, emitter)
        }
    }

    companion object {
        // 끝나면 브라우저(EventSource)가 스스로 다시 붙는다.
        private val TIMEOUT = Duration.ofMinutes(5)
    }
}
