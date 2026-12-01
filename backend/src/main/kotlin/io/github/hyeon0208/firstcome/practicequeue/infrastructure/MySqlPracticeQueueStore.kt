package io.github.hyeon0208.firstcome.practicequeue.infrastructure

import io.github.hyeon0208.firstcome.performance.Difficulty
import io.github.hyeon0208.firstcome.practicequeue.application.PracticeQueueStore
import io.github.hyeon0208.firstcome.practicequeue.application.QueueEntry
import io.github.hyeon0208.firstcome.practicequeue.application.QueueEntryStatus
import java.time.Duration
import java.time.LocalDateTime
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Repository

// 연습 시작 줄의 MySQL 구현(spec 6장). 순서는 id 순이고, 시각은 DB 시각(NOW(6))이다.
// 줄 서기는 줄 서기 잠금(practice_queue_lock)을 잡아 한 줄로 넣는다. 회차 만들기 잠금과는 따로다(spec 6장 0번).
@Repository
@ConditionalOnProperty("practice-queue.store", havingValue = "mysql", matchIfMissing = true)
class MySqlPracticeQueueStore(
    private val jdbcTemplate: JdbcTemplate,
) : PracticeQueueStore {
    // 줄 서기 잠금을 잡고 넣는다. 잠금 없이 동시에 넣으면 READ COMMITTED에서 서로의 아직 확정되지 않은 행을 못 봐 같은 순서를 받는다.
    override fun join(userId: Long, showId: Long, difficulty: Difficulty) {
        jdbcTemplate.queryForObject("SELECT id FROM practice_queue_lock WHERE id = 1 FOR UPDATE", Int::class.java)
        // 끝난 자리(놓침·빠짐, 정리 작업이 아직 놓침으로 바꾸지 않은 지난 차례)는 지우고 맨 뒤에 새로 선다.
        jdbcTemplate.update(
            "DELETE FROM practice_queue WHERE user_id = ? AND (status IN ('MISSED', 'REMOVED') OR (status = 'TURN' AND turn_expires_at <= NOW(6)))",
            userId,
        )
        jdbcTemplate.update(
            """
            INSERT INTO practice_queue (user_id, show_id, difficulty, status, initial_position, last_seen_at, updated_at)
            SELECT ?, ?, ?, 'WAITING', COUNT(*) + 1, NOW(6), NOW(6) FROM practice_queue WHERE status = 'WAITING'
            ON DUPLICATE KEY UPDATE last_seen_at = NOW(6)
            """.trimIndent(),
            userId,
            showId,
            difficulty.name,
        )
    }

    override fun find(userId: Long): QueueEntry? =
        jdbcTemplate.query(
            """
            SELECT q.user_id, q.show_id, q.difficulty, q.status, q.initial_position, q.turn_expires_at, NOW(6) AS now,
                   (SELECT COUNT(*) FROM practice_queue a WHERE a.status = 'WAITING' AND a.id < q.id) AS ahead
            FROM practice_queue q WHERE q.user_id = ?
            """.trimIndent(),
            { rs, _ ->
                val status = QueueEntryStatus.valueOf(rs.getString("status"))
                val ahead = rs.getInt("ahead")
                QueueEntry(
                    userId = rs.getLong("user_id"),
                    showId = rs.getLong("show_id"),
                    difficulty = Difficulty.valueOf(rs.getString("difficulty")),
                    status = status,
                    position = if (status == QueueEntryStatus.WAITING) ahead + 1 else null,
                    aheadCount = if (status == QueueEntryStatus.WAITING) ahead else null,
                    initialPosition = rs.getInt("initial_position"),
                    turnExpiresAt = rs.getTimestamp("turn_expires_at")?.toLocalDateTime(),
                    now = rs.getTimestamp("now").toLocalDateTime(),
                )
            },
            userId,
        ).firstOrNull()

    override fun touch(userId: Long) {
        jdbcTemplate.update("UPDATE practice_queue SET last_seen_at = NOW(6) WHERE user_id = ? AND status IN ('WAITING', 'TURN')", userId)
    }

    override fun remove(userId: Long) {
        jdbcTemplate.update("DELETE FROM practice_queue WHERE user_id = ?", userId)
    }

    override fun markGone(silentAfter: Duration) {
        jdbcTemplate.update(
            "UPDATE practice_queue SET status = 'MISSED', updated_at = NOW(6) WHERE status = 'TURN' AND turn_expires_at <= NOW(6)",
        )
        jdbcTemplate.update(
            """
            UPDATE practice_queue SET status = 'REMOVED', updated_at = NOW(6)
            WHERE status IN ('WAITING', 'TURN') AND last_seen_at < NOW(6) - INTERVAL ? MICROSECOND
            """.trimIndent(),
            silentAfter.toNanos() / 1_000,
        )
        // 놓침·빠짐은 다시 물었을 때 알려 주려고 남겨 둔다. 한 시간이 지나면 지운다(Redis 구현의 EXPIRE와 같은 시간).
        jdbcTemplate.update(
            "DELETE FROM practice_queue WHERE status IN ('MISSED', 'REMOVED') AND updated_at < NOW(6) - INTERVAL ? SECOND",
            GONE_KEPT_SECONDS,
        )
    }

    override fun grantTurns(count: Int, turnDuration: Duration): List<Long> {
        if (count <= 0) return emptyList()
        val userIds = jdbcTemplate.queryForList(
            "SELECT user_id FROM practice_queue WHERE status = 'WAITING' ORDER BY id LIMIT ? FOR UPDATE",
            Long::class.java,
            count,
        ).filterNotNull()
        if (userIds.isEmpty()) return emptyList()
        jdbcTemplate.update(
            "UPDATE practice_queue SET status = 'TURN', turn_expires_at = NOW(6) + INTERVAL ? MICROSECOND, updated_at = NOW(6) " +
                "WHERE status = 'WAITING' AND user_id IN (${userIds.joinToString(",") { "?" }})",
            turnDuration.toNanos() / 1_000,
            *userIds.toTypedArray(),
        )
        return userIds
    }

    override fun turnHolderCount(): Int =
        jdbcTemplate.queryForObject("SELECT COUNT(*) FROM practice_queue WHERE status = 'TURN' AND turn_expires_at > NOW(6)", Int::class.java)!!

    override fun turnHolders(): List<Long> =
        jdbcTemplate.queryForList("SELECT user_id FROM practice_queue WHERE status = 'TURN' AND turn_expires_at > NOW(6)", Long::class.java).filterNotNull()

    override fun waitingCount(): Int =
        jdbcTemplate.queryForObject("SELECT COUNT(*) FROM practice_queue WHERE status = 'WAITING'", Int::class.java)!!

    override fun findTurns(userIds: Collection<Long>): Map<Long, LocalDateTime> {
        if (userIds.isEmpty()) return emptyMap()
        return jdbcTemplate.query(
            "SELECT user_id, turn_expires_at FROM practice_queue WHERE status = 'TURN' AND turn_expires_at > NOW(6) " +
                "AND user_id IN (${userIds.joinToString(",") { "?" }})",
            { rs, _ -> rs.getLong("user_id") to rs.getTimestamp("turn_expires_at").toLocalDateTime() },
            *userIds.toTypedArray(),
        ).toMap()
    }

    override fun now(): LocalDateTime = jdbcTemplate.queryForObject("SELECT NOW(6)", LocalDateTime::class.java)!!

    private companion object {
        const val GONE_KEPT_SECONDS = 3600
    }
}
