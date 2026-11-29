package io.github.hyeon0208.firstcome.competitor.application

import io.github.hyeon0208.firstcome.performance.Difficulty
import java.time.Duration
import org.springframework.boot.context.properties.ConfigurationProperties

// 가상 경쟁자 설정. 뜻과 값은 application.yml의 competitor 항목에 있다.
@ConfigurationProperties("competitor")
data class CompetitorProperties(
    val enabled: Boolean,
    val pressIntervalMin: Duration,
    val pressIntervalMax: Duration,
    val checkoutDelayMin: Duration,
    val checkoutDelayMax: Duration,
    val quitDelayMin: Duration,
    val quitDelayMax: Duration,
    val refreshInterval: Duration,
    val maxConcurrentDbWork: Int,
    val difficulties: Map<Difficulty, DifficultySetting>,
) {
    data class DifficultySetting(
        val count: Int,
        val arrivalWindow: Duration,
        val quitRate: Double,
        val allTakenSeconds: Long?,
    )

    init {
        require(maxConcurrentDbWork > 0) { "competitor.max-concurrent-db-work는 1 이상이어야 한다: $maxConcurrentDbWork" }
    }

    fun settingOf(difficulty: Difficulty): DifficultySetting =
        difficulties.getValue(difficulty)
}
