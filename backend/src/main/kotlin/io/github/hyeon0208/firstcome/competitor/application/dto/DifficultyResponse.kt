package io.github.hyeon0208.firstcome.competitor.application.dto

import io.github.hyeon0208.firstcome.competitor.application.CompetitorProperties
import io.github.hyeon0208.firstcome.performance.Difficulty

// 난이도 설명. 좌석이 언제 모두 잡히는지는 회차마다 달라 돌려주지 않는다.
data class DifficultyResponse(
    val difficulty: Difficulty,
    val competitorCount: Int,
    val arrivalSeconds: Long,
    // 회차 안 대기열에 모두 서면 몇 명인가. 입장 풀보다 짧으면 기다리지 않는다.
    val queueLength: Int,
    val queueWaits: Boolean,
) {
    companion object {
        fun of(difficulty: Difficulty, setting: CompetitorProperties.DifficultySetting, queueLength: Int, queuePoolSize: Int): DifficultyResponse =
            DifficultyResponse(
                difficulty = difficulty,
                competitorCount = setting.count,
                arrivalSeconds = setting.arrivalWindow.toSeconds(),
                queueLength = queueLength,
                queueWaits = queueLength > queuePoolSize,
            )
    }
}
