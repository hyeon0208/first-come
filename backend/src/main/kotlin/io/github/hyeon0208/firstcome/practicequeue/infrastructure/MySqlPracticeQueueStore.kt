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
// 줄 서기는 회차 만들기 잠금 안에서만 불려(PerformanceWriteService.startPractice) 앞지르기와 순서 계산이 겹치지 않는다.
@Repository
@ConditionalOnProperty("practice-queue.store", havingValue = "mysql", matchIfMissing = true)
class MySqlPracticeQueueStore(
    private val jdbcTemplate: JdbcTemplate,
) : PracticeQueueStore {
    override fun join(userId: Long, showId: Long, difficulty: Difficulty) {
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
}
