package io.github.hyeon0208.firstcome.competitor.application.dto

import io.github.hyeon0208.firstcome.competitor.application.CompetitorProperties
import io.github.hyeon0208.firstcome.performance.Difficulty

// 난이도 설명. allTakenSeconds는 오픈 뒤 선택 가능한 좌석이 처음 0이 되기까지의 대략적인 시간이고(매진은 그보다 늦다),
// null이면 매진되지 않는 난이도다.
data class DifficultyResponse(
    val difficulty: Difficulty,
    val competitorCount: Int,
    val arrivalSeconds: Long,
    val allTakenSeconds: Long?,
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
                allTakenSeconds = setting.allTakenSeconds,
                queueLength = queueLength,
                queueWaits = queueLength > queuePoolSize,
            )
    }
}
