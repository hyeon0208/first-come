package io.github.hyeon0208.firstcome.practicequeue.application

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty
import org.springframework.boot.test.context.TestComponent
import org.springframework.data.redis.core.StringRedisTemplate
import org.springframework.jdbc.core.JdbcTemplate

// 검사에서 줄의 시각을 옮기는 손잡이. 저장소마다 시각을 적는 곳이 달라 구현이 둘이다.
interface QueueTestControl {
    // 마지막 조회를 그 초만큼 전으로
    fun lastSeen(userId: Long, secondsAgo: Int)

    // 차례를 준 뒤 이미 끝난 것으로(정리 작업은 아직 돌지 않음)
    fun expiredTurn(userId: Long)

    // 놓침·빠짐으로 바뀐 지 그 초만큼 지난 것으로
    fun goneSince(userId: Long, secondsAgo: Int)

    fun clear()
}

@TestComponent
@ConditionalOnProperty("practice-queue.store", havingValue = "mysql", matchIfMissing = true)
class MySqlQueueTestControl(private val jdbcTemplate: JdbcTemplate) : QueueTestControl {
    override fun lastSeen(userId: Long, secondsAgo: Int) {
        jdbcTemplate.update("UPDATE practice_queue SET last_seen_at = NOW(6) - INTERVAL ? SECOND WHERE user_id = ?", secondsAgo, userId)
    }

    override fun expiredTurn(userId: Long) {
        jdbcTemplate.update("UPDATE practice_queue SET status = 'TURN', turn_expires_at = NOW(6) - INTERVAL 1 SECOND WHERE user_id = ?", userId)
    }

    override fun goneSince(userId: Long, secondsAgo: Int) {
        jdbcTemplate.update("UPDATE practice_queue SET updated_at = NOW(6) - INTERVAL ? SECOND WHERE user_id = ?", secondsAgo, userId)
    }

    // 표는 DatabaseCleaner가 비운다.
    override fun clear() = Unit
}

@TestComponent
@ConditionalOnProperty("practice-queue.store", havingValue = "redis")
class RedisQueueTestControl(private val redis: StringRedisTemplate) : QueueTestControl {
    private fun nowMillis(): Long = redis.execute { it.serverCommands().time() }!!

    override fun lastSeen(userId: Long, secondsAgo: Int) {
        redis.opsForZSet().add("practice-queue:seen", userId.toString(), (nowMillis() - secondsAgo * 1000L).toDouble())
    }

    override fun expiredTurn(userId: Long) {
        val expires = nowMillis() - 1000
        redis.opsForZSet().remove("practice-queue:waiting", userId.toString())
        redis.opsForZSet().add("practice-queue:turns", userId.toString(), expires.toDouble())
        redis.opsForHash<String, String>().putAll("practice-queue:entry:$userId", mapOf("status" to "TURN", "turnExpiresAt" to expires.toString()))
    }

    // Redis는 놓침·빠짐 항목에 남은 수명(EXPIRE)을 건다. 지난 시간만큼 수명을 줄인다.
    override fun goneSince(userId: Long, secondsAgo: Int) {
        val key = "practice-queue:entry:$userId"
        val left = redis.getExpire(key, java.util.concurrent.TimeUnit.MILLISECONDS)
        if (left - secondsAgo * 1000L <= 0) redis.delete(key) else redis.expire(key, java.time.Duration.ofMillis(left - secondsAgo * 1000L))
    }

    override fun clear() {
        redis.execute { it.serverCommands().flushDb() }
    }
}
