package io.github.hyeon0208.firstcome.competitor.application

import io.github.hyeon0208.firstcome.competitor.application.dto.DifficultyResponse
import io.github.hyeon0208.firstcome.performance.Difficulty
import io.github.hyeon0208.firstcome.performance.application.BookingProperties
import org.springframework.stereotype.Service

@Service
class DifficultyReadService(
    private val competitorProperties: CompetitorProperties,
    private val bookingProperties: BookingProperties,
) {
    fun getDifficulties(): List<DifficultyResponse> =
        Difficulty.entries.map {
            DifficultyResponse.of(
                difficulty = it,
                setting = competitorProperties.settingOf(it),
                queueLength = bookingProperties.queue.difficulties.getValue(it).length,
                queuePoolSize = bookingProperties.queue.poolSize,
            )
        }
}
