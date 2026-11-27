package io.github.hyeon0208.firstcome.performance.application

import io.github.hyeon0208.firstcome.performance.Difficulty
import java.time.Duration
import org.springframework.boot.context.properties.ConfigurationProperties

// 예매 규칙 값. 뜻과 값은 application.yml의 booking 항목에 있다.
@ConfigurationProperties("booking")
data class BookingProperties(
    val seatSelectionDuration: Duration,
    val preselectDuration: Duration,
    val holdDuration: Duration,
    val maxSeats: Int,
    val openDelay: Duration,
    val showStartDays: Long,
    val enterGrace: Duration,
    val payingGrace: Duration,
    val purgeDelay: Duration,
    val maxActivePerformances: Long,
    val queue: Queue,
) {
    // 회차 안 대기열. 뜻은 application.yml의 booking.queue 항목과 QueueCurve에 있다.
    data class Queue(
        val poolSize: Int,
        val difficulties: Map<Difficulty, Setting>,
    ) {
        data class Setting(
            val length: Int,
            val tau: Duration,
            val drainRate: Int?,
        )
    }
}
