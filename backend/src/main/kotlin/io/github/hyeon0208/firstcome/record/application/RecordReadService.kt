package io.github.hyeon0208.firstcome.record.application

import io.github.hyeon0208.firstcome.record.application.dto.RecordResponse
import io.github.hyeon0208.firstcome.record.domain.RecordErrorCode
import io.github.hyeon0208.firstcome.record.infrastructure.JpaRecordRepository
import io.github.hyeon0208.firstcome.support.error.BusinessException
import java.time.LocalDateTime
import org.springframework.stereotype.Service

@Service
class RecordReadService(
    private val recordRepository: JpaRecordRepository,
) {
    fun getRecords(userId: Long): List<RecordResponse> =
        recordRepository.findAllByUserIdOrderByIdDesc(userId).map(RecordResponse::from)

    fun getRecord(userId: Long, performanceId: Long): RecordResponse =
        recordRepository.findByUserIdAndPerformanceId(userId, performanceId)?.let(RecordResponse::from)
            ?: throw BusinessException(RecordErrorCode.RECORD_NOT_FOUND)

    // 그 시각 뒤에 끝난 회차들의 "오픈 → 끝" 평균(초). 끝난 회차가 minCount보다 적으면 null이다.
    fun averageElapsedSecondsSince(since: LocalDateTime, minCount: Long): Double? {
        val (count, average) = recordRepository.countAndAverageElapsedSince(since).single()
        return if ((count as Long) < minCount) null else (average as Number).toDouble()
    }
}
