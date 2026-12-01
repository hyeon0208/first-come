package io.github.hyeon0208.firstcome.practicequeue.infrastructure

import io.github.hyeon0208.firstcome.performance.Difficulty
import io.github.hyeon0208.firstcome.practicequeue.application.PracticeQueueStore
import io.github.hyeon0208.firstcome.practicequeue.application.QueueEntry
import io.github.hyeon0208.firstcome.practicequeue.application.QueueEntryStatus
import java.time.Duration
import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneId
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty
import org.springframework.data.redis.core.StringRedisTemplate
import org.springframework.data.redis.core.script.RedisScript
import org.springframework.stereotype.Repository

// 연습 시작 줄의 Redis 구현(spec 6장). MySQL 구현과 하는 일이 같고, 무거운 두 일이 MySQL 밖으로 빠진다:
// 순번(MySQL은 앞 인원 COUNT, 여기는 정렬 집합의 ZRANK)과 살아 있다는 신호(MySQL은 행 UPDATE, 여기는 정렬 집합 점수).
//
// - waiting: 기다리는 사람. 점수는 줄 선 차례(seq). 순번 = ZRANK + 1
// - seen: 줄에 있는(대기·차례) 사람. 점수는 마지막 조회 시각(밀리초)
// - turns: 차례를 쥔 사람. 점수는 차례가 끝나는 시각(밀리초)
// - entry:{userId}: 공연, 난이도, 상태, 처음 순서, 차례 끝 시각. 놓침·빠짐은 화면에 보여 줄 만큼(1시간)만 남긴다
//
// 일 하나는 Lua 스크립트 하나라 중간에 다른 서버의 일이 끼어들지 않는다. 시각은 Redis의 TIME으로 잰다(서버마다 시계가 달라도 같은 판정).
// 동시 연습 상한은 여전히 MySQL의 회차 만들기 잠금 안에서 판정한다. 줄이 틀려도 상한은 넘지 않는다.
@Repository
@ConditionalOnProperty("practice-queue.store", havingValue = "redis")
class RedisPracticeQueueStore(
    private val redis: StringRedisTemplate,
) : PracticeQueueStore {
    override fun join(userId: Long, showId: Long, difficulty: Difficulty) {
        redis.execute(JOIN, listOf(WAITING, SEEN, TURNS, SEQ, entry(userId)), userId.toString(), showId.toString(), difficulty.name)
    }

    override fun find(userId: Long): QueueEntry? {
        val row = redis.execute(FIND, listOf(WAITING, entry(userId)), userId.toString())
        val now = time(row[0].toLong())
        if (row.size == 1) return null
        val status = QueueEntryStatus.valueOf(row[3])
        val rank = row[6].toInt()
        return QueueEntry(
            userId = userId,
            showId = row[1].toLong(),
            difficulty = Difficulty.valueOf(row[2]),
            status = status,
            position = if (status == QueueEntryStatus.WAITING && rank >= 0) rank + 1 else null,
            aheadCount = if (status == QueueEntryStatus.WAITING && rank >= 0) rank else null,
            initialPosition = row[4].toInt(),
            turnExpiresAt = row[5].takeIf { it.isNotEmpty() }?.let { time(it.toLong()) },
            now = now,
        )
    }

    override fun touch(userId: Long) {
        redis.execute(TOUCH, listOf(SEEN, entry(userId)), userId.toString())
    }

    override fun remove(userId: Long) {
        redis.execute(REMOVE, listOf(WAITING, SEEN, TURNS, entry(userId)), userId.toString())
    }

    override fun markGone(silentAfter: Duration) {
        redis.execute(MARK_GONE, listOf(WAITING, SEEN, TURNS), silentAfter.toMillis().toString(), ENTRY_PREFIX)
    }

    override fun grantTurns(count: Int, turnDuration: Duration): List<Long> {
        if (count <= 0) return emptyList()
        return redis.execute(GRANT_TURNS, listOf(WAITING, TURNS), count.toString(), turnDuration.toMillis().toString(), ENTRY_PREFIX).map(String::toLong)
    }

    override fun turnHolderCount(): Int = redis.execute(TURN_HOLDERS, listOf(TURNS)).toInt()

    override fun turnHolders(): List<Long> = redis.execute(TURN_HOLDER_IDS, listOf(TURNS)).map(String::toLong)

    override fun waitingCount(): Int = redis.opsForZSet().zCard(WAITING)?.toInt() ?: 0

    override fun findTurns(userIds: Collection<Long>): Map<Long, LocalDateTime> {
        if (userIds.isEmpty()) return emptyMap()
        return redis.execute(FIND_TURNS, listOf(TURNS), *userIds.map(Long::toString).toTypedArray())
            .chunked(2)
            .associate { (userId, expiresAt) -> userId.toLong() to time(expiresAt.toLong()) }
    }

    override fun now(): LocalDateTime = time(redis.execute(NOW, emptyList()).toLong())

    private fun entry(userId: Long) = "$ENTRY_PREFIX$userId"

    // 서버의 시간대로 옮긴다. 화면은 차례 끝 시각과 "지금"의 차이만 쓰므로 둘이 같은 시계면 된다.
    private fun time(epochMillis: Long): LocalDateTime = LocalDateTime.ofInstant(Instant.ofEpochMilli(epochMillis), ZoneId.systemDefault())

    companion object {
        private const val PREFIX = "practice-queue:"
        private const val WAITING = "${PREFIX}waiting"
        private const val SEEN = "${PREFIX}seen"
        private const val TURNS = "${PREFIX}turns"
        private const val SEQ = "${PREFIX}seq"
        private const val ENTRY_PREFIX = "${PREFIX}entry:"
        private const val GONE_TTL_SECONDS = 3600

        private const val NOW_MS = "local t = redis.call('TIME'); local now = t[1] * 1000 + math.floor(t[2] / 1000)\n"

        // 이미 서 있으면(대기, 끝나지 않은 차례) 그 자리 그대로. 아니면 지난 자리를 지우고 맨 뒤에 선다.
        private val JOIN = RedisScript.of<Long>(
            NOW_MS + """
            local status = redis.call('HGET', KEYS[5], 'status')
            local expires = tonumber(redis.call('HGET', KEYS[5], 'turnExpiresAt') or '0')
            if status == 'WAITING' or (status == 'TURN' and expires > now) then
              redis.call('ZADD', KEYS[2], now, ARGV[1])
              return 0
            end
            redis.call('DEL', KEYS[5])
            redis.call('ZREM', KEYS[3], ARGV[1])
            local seq = redis.call('INCR', KEYS[4])
            local position = redis.call('ZCARD', KEYS[1]) + 1
            redis.call('ZADD', KEYS[1], seq, ARGV[1])
            redis.call('ZADD', KEYS[2], now, ARGV[1])
            redis.call('HSET', KEYS[5], 'showId', ARGV[2], 'difficulty', ARGV[3], 'status', 'WAITING', 'initialPosition', position)
            return 1
            """.trimIndent(),
            Long::class.java,
        )

        // { 지금, 공연, 난이도, 상태, 처음 순서, 차례 끝(없으면 ''), 앞 인원(대기가 아니면 -1) }. 줄에 없으면 { 지금 }
        @Suppress("UNCHECKED_CAST")
        private val FIND = RedisScript.of(
            NOW_MS + """
            local e = redis.call('HMGET', KEYS[2], 'showId', 'difficulty', 'status', 'initialPosition', 'turnExpiresAt')
            if not e[3] then return { tostring(now) } end
            local rank = redis.call('ZRANK', KEYS[1], ARGV[1])
            return { tostring(now), e[1], e[2], e[3], e[4], e[5] or '', tostring(rank or -1) }
            """.trimIndent(),
            List::class.java,
        ) as RedisScript<List<String>>

        private val TOUCH = RedisScript.of<Long>(
            NOW_MS + """
            local status = redis.call('HGET', KEYS[2], 'status')
            if status == 'WAITING' or status == 'TURN' then redis.call('ZADD', KEYS[1], now, ARGV[1]) end
            return 0
            """.trimIndent(),
            Long::class.java,
        )

        private val REMOVE = RedisScript.of<Long>(
            """
            redis.call('ZREM', KEYS[1], ARGV[1])
            redis.call('ZREM', KEYS[2], ARGV[1])
            redis.call('ZREM', KEYS[3], ARGV[1])
            redis.call('DEL', KEYS[4])
            return 0
            """.trimIndent(),
            Long::class.java,
        )

        // 차례가 끝난 사람은 놓침, 그다음 오래 소식이 없는 사람(대기·차례)은 빠짐. MySQL 구현과 같은 순서다.
        private val MARK_GONE = RedisScript.of<Long>(
            NOW_MS + """
            for _, u in ipairs(redis.call('ZRANGEBYSCORE', KEYS[3], '-inf', now)) do
              redis.call('HSET', ARGV[2] .. u, 'status', 'MISSED')
              redis.call('EXPIRE', ARGV[2] .. u, $GONE_TTL_SECONDS)
              redis.call('ZREM', KEYS[3], u)
              redis.call('ZREM', KEYS[2], u)
            end
            for _, u in ipairs(redis.call('ZRANGEBYSCORE', KEYS[2], '-inf', '(' .. (now - tonumber(ARGV[1])))) do
              redis.call('HSET', ARGV[2] .. u, 'status', 'REMOVED')
              redis.call('EXPIRE', ARGV[2] .. u, $GONE_TTL_SECONDS)
              redis.call('ZREM', KEYS[1], u)
              redis.call('ZREM', KEYS[3], u)
              redis.call('ZREM', KEYS[2], u)
            end
            return 0
            """.trimIndent(),
            Long::class.java,
        )

        @Suppress("UNCHECKED_CAST")
        private val GRANT_TURNS = RedisScript.of(
            NOW_MS + """
            local expires = now + tonumber(ARGV[2])
            local ids = redis.call('ZRANGE', KEYS[1], 0, tonumber(ARGV[1]) - 1)
            for _, u in ipairs(ids) do
              redis.call('ZREM', KEYS[1], u)
              redis.call('HSET', ARGV[3] .. u, 'status', 'TURN', 'turnExpiresAt', expires)
              redis.call('ZADD', KEYS[2], expires, u)
            end
            return ids
            """.trimIndent(),
            List::class.java,
        ) as RedisScript<List<String>>

        private val TURN_HOLDERS = RedisScript.of<Long>(NOW_MS + "return redis.call('ZCOUNT', KEYS[1], '(' .. now, '+inf')", Long::class.java)

        @Suppress("UNCHECKED_CAST")
        private val TURN_HOLDER_IDS = RedisScript.of(
            NOW_MS + "return redis.call('ZRANGEBYSCORE', KEYS[1], '(' .. now, '+inf')",
            List::class.java,
        ) as RedisScript<List<String>>

        // { 사용자, 차례 끝, 사용자, 차례 끝, … } (끝나지 않은 차례만)
        @Suppress("UNCHECKED_CAST")
        private val FIND_TURNS = RedisScript.of(
            NOW_MS + """
            local out = {}
            for _, u in ipairs(ARGV) do
              local expires = redis.call('ZSCORE', KEYS[1], u)
              if expires and tonumber(expires) > now then
                table.insert(out, u)
                table.insert(out, string.format('%d', tonumber(expires)))
              end
            end
            return out
            """.trimIndent(),
            List::class.java,
        ) as RedisScript<List<String>>

        private val NOW = RedisScript.of<Long>(NOW_MS + "return now", Long::class.java)
    }
}
