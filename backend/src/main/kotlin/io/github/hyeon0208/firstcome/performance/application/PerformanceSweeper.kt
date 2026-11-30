package io.github.hyeon0208.firstcome.performance.application

import io.github.hyeon0208.firstcome.performance.PerformanceResult
import io.github.hyeon0208.firstcome.performance.domain.PerformanceStatus
import io.github.hyeon0208.firstcome.performance.infrastructure.JpaPerformanceRepository
import java.time.Clock
import java.time.LocalDateTime
import net.javacrumbs.shedlock.spring.annotation.SchedulerLock
import org.slf4j.LoggerFactory
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Component

// 요청이 오지 않아도 해야 하는 정리: 방치된 회차와 죽은 서버가 맡았던 회차를 끝내고, 끝난 지 오래된 회차의 데이터를 지운다.
// 좌석의 만료는 여기서 풀지 않는다. 만료 시각과 현재 시각을 비교해 판정하기 때문이다.
// 서버가 여러 대여도 한 번에 한 대만 돈다(ShedLock, ADR 0009). 두 번 돌아도 결과는 같다(회차 행을 잠그고 진행 중인지 다시 본다).
@Component
@ConditionalOnProperty("booking.sweep-enabled", havingValue = "true")
class PerformanceSweeper(
    private val performanceRepository: JpaPerformanceRepository,
    private val performanceWriteService: PerformanceWriteService,
    private val bookingProperties: BookingProperties,
    private val clock: Clock,
) {
    private val logger = LoggerFactory.getLogger(javaClass)

    // lockAtLeastFor: 끝난 뒤에도 잠금을 간격(5초)보다 조금 짧게 쥐어, 다른 서버가 바로 이어 한 번 더 돌지 않게 한다.
    @Scheduled(fixedDelayString = "\${booking.sweep-interval}")
    @SchedulerLock(name = "performance-sweep", lockAtMostFor = "PT1M", lockAtLeastFor = "PT4S")
    fun sweep() {
        performanceRepository.findIdsByStatus(PerformanceStatus.ACTIVE).forEach { each(it, performanceWriteService::endIfDue) }
        endPerformancesOfSilentServers()
        val purgeBefore = LocalDateTime.now(clock).minus(bookingProperties.purgeDelay)
        performanceRepository.findIdsEndedBefore(purgeBefore).forEach { each(it, performanceWriteService::purge) }
    }

    // 갑자기 죽은 서버(살아 있다는 표시가 끊김)가 맡았던 회차는 가상 경쟁자가 사라졌으므로 중단으로 끝낸다.
    private fun endPerformancesOfSilentServers() {
        val ids = performanceRepository.findActiveIdsOwnedBySilentServers(bookingProperties.server.silentAfter.seconds)
        if (ids.isNotEmpty()) {
            logger.warn("소식이 끊긴 서버가 맡은 회차를 중단으로 끝냄 performanceIds={}", ids)
        }
        ids.forEach { each(it) { id -> performanceWriteService.end(id, PerformanceResult.ABANDONED) } }
    }

    // 한 회차에서 실패해도 나머지는 계속 처리한다.
    private fun each(performanceId: Long, action: (Long) -> Unit) {
        try {
            action(performanceId)
        } catch (exception: Exception) {
            logger.error("회차 정리 실패 performanceId={}", performanceId, exception)
        }
    }
}
