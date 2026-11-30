package io.github.hyeon0208.firstcome.practicequeue.application

import io.github.hyeon0208.firstcome.performance.application.BookingProperties
import io.github.hyeon0208.firstcome.record.application.RecordReadService
import java.time.Clock
import java.time.Duration
import java.time.LocalDateTime
import kotlin.math.ceil
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Component

// 예상 대기(design L10): (내 앞 인원 + 1) × 평균 연습 시간 ÷ 상한.
// 평균 연습 시간은 최근 30분에 끝난 회차의 "만든 순간 → 끝난 순간"이다. 기록은 오픈부터 재므로 오픈까지의 시간을 더한다.
// 조회마다 구하지 않고 서버마다 10초에 한 번 구해 둔다(서버끼리 몇 초 다를 수 있다).
@Component
class EstimatedWait(
    private val recordReadService: RecordReadService,
    private val bookingProperties: BookingProperties,
    private val clock: Clock,
) {
    @Volatile
    private var averagePracticeSeconds: Double? = null

    @Scheduled(fixedDelay = 10_000)
    fun refresh() {
        val since = LocalDateTime.now(clock).minus(WINDOW)
        averagePracticeSeconds = recordReadService.averageElapsedSecondsSince(since, MIN_COUNT)
            ?.let { it + bookingProperties.openDelay.seconds }
    }

    // 모르면(최근에 끝난 회차가 5개보다 적으면) null
    fun secondsFor(aheadCount: Int): Long? =
        averagePracticeSeconds?.let { ceil((aheadCount + 1) * it / bookingProperties.maxActivePerformances).toLong() }

    companion object {
        private val WINDOW = Duration.ofMinutes(30)
        private const val MIN_COUNT = 5L
    }
}
