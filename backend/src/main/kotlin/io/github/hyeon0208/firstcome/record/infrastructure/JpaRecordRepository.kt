package io.github.hyeon0208.firstcome.record.infrastructure

import io.github.hyeon0208.firstcome.record.domain.RecordEntity
import java.time.LocalDateTime
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Query

interface JpaRecordRepository : JpaRepository<RecordEntity, Long> {
    fun findAllByUserIdOrderByIdDesc(userId: Long): List<RecordEntity>

    fun findByUserIdAndPerformanceId(userId: Long, performanceId: Long): RecordEntity?

    // 그 시각 뒤에 끝난 회차 수와, 오픈부터 끝까지 걸린 시간의 평균(초)
    @Query("SELECT COUNT(r), AVG(r.elapsedSeconds) FROM RecordEntity r WHERE r.endedAt >= :since")
    fun countAndAverageElapsedSince(since: LocalDateTime): List<Array<Any?>>
}
