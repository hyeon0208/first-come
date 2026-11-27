package io.github.hyeon0208.firstcome.performance.infrastructure

import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Repository

// 회차 만들기를 한 줄로 세우는 잠금. 잠금 행을 쓰기 잠금으로 잡고, 트랜잭션이 끝날 때 풀린다.
// 트랜잭션 안에서만 부른다(밖에서 부르면 바로 풀려 의미가 없다).
@Repository
class PerformanceCreationLock(
    private val jdbcTemplate: JdbcTemplate,
) {
    fun acquire() {
        jdbcTemplate.queryForObject("SELECT id FROM performance_creation_lock WHERE id = 1 FOR UPDATE", Int::class.java)
    }
}
