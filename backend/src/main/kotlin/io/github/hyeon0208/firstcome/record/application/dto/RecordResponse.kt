package io.github.hyeon0208.firstcome.record.application.dto

import io.github.hyeon0208.firstcome.performance.Difficulty
import io.github.hyeon0208.firstcome.performance.PerformanceResult
import io.github.hyeon0208.firstcome.record.domain.RecordEntity
import java.time.LocalDateTime

data class RecordResponse(
    val id: Long,
    val performanceId: Long,
    val showTitle: String,
    val difficulty: Difficulty,
    val result: PerformanceResult,
    val elapsedSeconds: Long,
    // 예매 오픈 뒤 몇 초에 눌렀는가, 몇 번째로 눌렀는가. 줄에 선 적이 없으면 둘 다 없다.
    val pressedSeconds: Double?,
    val lineNumber: Long?,
    val endedAt: LocalDateTime,
) {
    companion object {
        fun from(record: RecordEntity): RecordResponse =
            RecordResponse(
                id = record.id,
                performanceId = record.performanceId,
                showTitle = record.showTitle,
                difficulty = record.difficulty,
                result = record.result,
                elapsedSeconds = record.elapsedSeconds,
                pressedSeconds = record.pressedMillis?.let { it / 1000.0 },
                lineNumber = record.lineNumber,
                endedAt = record.endedAt,
            )
    }
}
