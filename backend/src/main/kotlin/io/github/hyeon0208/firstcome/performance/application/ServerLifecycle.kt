package io.github.hyeon0208.firstcome.performance.application

import io.github.hyeon0208.firstcome.performance.infrastructure.ServerHeartbeatRepository
import java.time.Duration
import org.slf4j.LoggerFactory
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty
import org.springframework.context.SmartLifecycle
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Component

// 이 서버가 맡은 회차의 시작과 끝(ADR 0008). 회차 정리와 같은 스위치(booking.sweep-enabled)로 켠다(테스트에서는 꺼져 있다).
// - 뜰 때: 살아 있다는 표시를 적고, 같은 이름으로 앞서 떴던 자신이 남긴 진행 중 회차를 끝낸다.
// - 떠 있는 동안: 살아 있다는 표시를 주기적으로 적는다. 끊기면 다른 서버의 정리 작업이 이 서버의 회차를 끝낸다.
// - 내려갈 때: 자기 회차를 중단으로 끝낸다.
// 웹 서버보다 먼저 시작하고 늦게 멈춘다(phase가 작다). 그래서 요청을 받기 전에 표시가 적혀 있고,
// 요청을 더 받지 않게 된 뒤에 자기 회차를 끝낸다.
@Component
@ConditionalOnProperty("booking.sweep-enabled", havingValue = "true")
class ServerLifecycle(
    private val performanceWriteService: PerformanceWriteService,
    private val serverHeartbeatRepository: ServerHeartbeatRepository,
    private val bookingProperties: BookingProperties,
) : SmartLifecycle {
    private val logger = LoggerFactory.getLogger(javaClass)
    private val serverName = bookingProperties.server.name

    @Volatile
    private var running = false

    override fun start() {
        serverHeartbeatRepository.beat(serverName)
        serverHeartbeatRepository.deleteSilentFor(STALE_HEARTBEAT_AGE)
        val count = performanceWriteService.endOwnedBy(serverName)
        if (count > 0) {
            logger.warn("같은 이름의 서버가 남긴 진행 중 회차를 중단으로 끝냄 server={} count={}", serverName, count)
        }
        logger.info("서버 시작 server={}", serverName)
        running = true
    }

    // 실패해도 종료는 계속한다. 끝내지 못한 회차는 표시가 끊긴 뒤 다른 서버의 정리 작업이 끝낸다.
    override fun stop() {
        running = false
        try {
            val count = performanceWriteService.endOwnedBy(serverName)
            logger.info("서버 종료: 맡은 진행 중 회차를 중단으로 끝냄 server={} count={}", serverName, count)
        } catch (exception: Exception) {
            logger.error("서버 종료: 맡은 회차를 끝내지 못함 server={}", serverName, exception)
        }
    }

    override fun isRunning(): Boolean = running

    override fun getPhase(): Int = PHASE

    @Scheduled(fixedDelayString = "\${booking.server.heartbeat-interval}")
    fun beat() {
        if (running) {
            serverHeartbeatRepository.beat(serverName)
        }
    }

    companion object {
        // 웹 서버(Integer.MAX_VALUE - 1024 부근)보다 작아야 한다.
        private const val PHASE = 0
        private val STALE_HEARTBEAT_AGE: Duration = Duration.ofDays(1)
    }
}
