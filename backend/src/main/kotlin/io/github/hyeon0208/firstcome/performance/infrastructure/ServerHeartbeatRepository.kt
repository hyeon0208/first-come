package io.github.hyeon0208.firstcome.performance.infrastructure

import java.time.Duration
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Repository

// 서버가 살아 있다는 표시. 시각은 DB 시각으로 적어, 서버 시계가 서로 달라도 판정이 흔들리지 않게 한다.
@Repository
class ServerHeartbeatRepository(
    private val jdbcTemplate: JdbcTemplate,
) {
    fun beat(server: String) {
        jdbcTemplate.update(
            "INSERT INTO server_heartbeats (server, last_seen_at) VALUES (?, NOW(6)) ON DUPLICATE KEY UPDATE last_seen_at = NOW(6)",
            server,
        )
    }

    // 오래 소식이 없는 서버의 행을 지운다(파드나 컨테이너가 바뀔 때마다 이름이 새로 생긴다).
    fun deleteSilentFor(duration: Duration) {
        jdbcTemplate.update("DELETE FROM server_heartbeats WHERE last_seen_at < NOW(6) - INTERVAL ? SECOND", duration.seconds)
    }
}
