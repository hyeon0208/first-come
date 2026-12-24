package io.github.hyeon0208.firstcome.competitor.application

import io.github.hyeon0208.firstcome.competitor.domain.CompetitorPlan
import io.github.hyeon0208.firstcome.competitor.domain.CompetitorPlanner
import io.github.hyeon0208.firstcome.competitor.domain.QuitStage
import io.github.hyeon0208.firstcome.competitor.domain.SeatPicker
import io.github.hyeon0208.firstcome.performance.PerformanceCreated
import io.github.hyeon0208.firstcome.performance.PerformanceEnded
import io.github.hyeon0208.firstcome.performance.application.BookingProperties
import io.github.hyeon0208.firstcome.performance.application.PerformanceReadService
import io.github.hyeon0208.firstcome.performance.application.PerformanceSeatReadService
import io.github.hyeon0208.firstcome.performance.application.PerformanceSeatWriteService
import io.github.hyeon0208.firstcome.performance.application.dto.PreselectResult
import io.github.hyeon0208.firstcome.reservation.application.ReservationFacade
import io.github.hyeon0208.firstcome.show.application.ShowReadService
import io.github.hyeon0208.firstcome.show.application.dto.SeatResponse
import io.github.hyeon0208.firstcome.support.error.BusinessException
import jakarta.annotation.PreDestroy
import java.time.Clock
import java.time.Duration
import java.time.LocalDateTime
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledThreadPoolExecutor
import java.util.concurrent.TimeUnit
import kotlin.random.Random
import org.slf4j.LoggerFactory
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Component
import org.springframework.transaction.event.TransactionPhase
import org.springframework.transaction.event.TransactionalEventListener

// 가상 경쟁자를 움직인다. 화면 연출이 아니라, 사용자의 요청이 타는 것과 같은 서비스(가선점 → 선점 → 결제 → 확정)를 부른다.
// 회차가 만들어지면 계획대로 예약해 두고, 예매 오픈 시각부터 한 명씩 가상 스레드에서 실행한다. 회차가 끝나면 멈춘다.
@Component
class CompetitorRunner(
    private val competitorProperties: CompetitorProperties,
    private val bookingProperties: BookingProperties,
    private val showReadService: ShowReadService,
    private val performanceReadService: PerformanceReadService,
    private val performanceSeatWriteService: PerformanceSeatWriteService,
    private val performanceSeatReadService: PerformanceSeatReadService,
    private val reservationFacade: ReservationFacade,
    private val dbGate: CompetitorDbGate,
    private val clock: Clock,
) {
    private val logger = LoggerFactory.getLogger(javaClass)
    // 취소한 예약은 큐에서 바로 뺀다. 그러지 않으면 원래 실행 시각까지 끝난 회차의 상태를 붙잡는다.
    private val scheduler = ScheduledThreadPoolExecutor(1, Thread.ofPlatform().name("competitor-scheduler").daemon().factory())
        .apply { removeOnCancelPolicy = true }
    private val workers = Executors.newVirtualThreadPerTaskExecutor()
    private val runs = ConcurrentHashMap<Long, CompetitorRun>()

    // 회차를 만든 트랜잭션이 커밋된 뒤에 시작한다. 그 전에는 회차와 좌석이 다른 연결에서 보이지 않는다.
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    fun start(event: PerformanceCreated) {
        if (!competitorProperties.enabled) {
            return
        }
        val setting = competitorProperties.settingOf(event.difficulty)
        val plans = CompetitorPlanner.plan(event.seed, setting.count, setting.arrivalWindow, bookingProperties.maxSeats, setting.quitRate)
        val run = CompetitorRun(event.performanceId, SeatPicker(showReadService.getSeats(event.showId)))
        runs[event.performanceId] = run
        val untilOpen = Duration.between(LocalDateTime.now(clock), event.openAt)
        plans.forEach { plan ->
            val delayMillis = untilOpen.plus(plan.arrivalOffset).toMillis().coerceAtLeast(0)
            run.add(scheduler.schedule({ workers.execute { act(run, plan) } }, delayMillis, TimeUnit.MILLISECONDS))
        }
        // 예약을 거는 사이 회차가 이미 끝났을 수 있다(종료 알림이 먼저 지나간 경우). 그러면 여기서 멈춘다.
        if (performanceReadService.findNotActiveIds(listOf(event.performanceId)).isNotEmpty()) {
            runs.remove(event.performanceId)?.stop()
            return
        }
        logger.info(
            "가상 경쟁자 예약 performanceId={} difficulty={} count={} arrivalWindow={}",
            event.performanceId,
            event.difficulty,
            plans.size,
            setting.arrivalWindow,
        )
    }

    // 회차를 끝낸 트랜잭션이 커밋된 뒤에 멈춘다. 종료가 롤백되면 가상 경쟁자는 계속 움직여야 한다.
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    fun stop(event: PerformanceEnded) {
        runs.remove(event.performanceId)?.stop()
    }

    // 회차는 어느 서버에서나 끝날 수 있다(사용자의 결제 확정은 다른 서버가 받을 수 있다). 종료 알림은 끝낸 서버에만 오므로,
    // 이 서버가 돌리는 회차가 끝났는지 DB에서 주기적으로 확인해 멈춘다. 그사이 가상 경쟁자의 요청은 DB가 거절한다(좌석 UPDATE가 진행 중인지 본다).
    @Scheduled(fixedDelayString = "\${competitor.ended-check-interval}")
    fun stopEndedRuns() {
        if (runs.isEmpty()) {
            return
        }
        performanceReadService.findNotActiveIds(runs.keys.toList()).forEach { runs.remove(it)?.stop() }
    }

    @PreDestroy
    fun shutdown() {
        scheduler.shutdownNow()
        workers.shutdownNow()
    }

    // 가상 경쟁자 한 명의 예매. 좌석을 눌러 거절당하면 다른 좌석을 고르고, 하나라도 잡았으면 결제까지 간다.
    // 결제 전에 그만두기로 정해진 경쟁자는 그 단계에서 멈춰 좌석을 놓고 떠난다.
    private fun act(run: CompetitorRun, plan: CompetitorPlan) {
        try {
            if (run.isStopped) {
                return
            }
            val random = Random(plan.pickSeed)
            db(run) { performanceSeatWriteService.join(run.performanceId, plan.participantNo) }
            val selected = findSeats(run, plan, random)
            if (selected.isEmpty() || run.isStopped) {
                return
            }
            if (plan.quitStage == QuitStage.AFTER_PRESELECT) {
                quit(run, random, selected) { db(run) { performanceSeatWriteService.unpreselectAll(run.performanceId, plan.participantNo) } }
                return
            }
            if (!db(run) { performanceSeatWriteService.hold(run.performanceId, plan.participantNo) }.isHeld) {
                return
            }
            if (plan.quitStage == QuitStage.AFTER_HOLD) {
                quit(run, random, selected) { db(run) { performanceSeatWriteService.releaseHold(run.performanceId, plan.participantNo) } }
                return
            }
            pause(random, competitorProperties.checkoutDelayMin, competitorProperties.checkoutDelayMax)
            if (plan.quitStage == QuitStage.BEFORE_PAYMENT) {
                quit(run, random, selected) { db(run) { performanceSeatWriteService.releaseHold(run.performanceId, plan.participantNo) } }
                return
            }
            if (!run.isStopped) {
                reservationFacade.reserve(run.performanceId, plan.participantNo, "competitor-${plan.participantNo}", dbGate)
            }
        } catch (exception: BusinessException) {
            // 회차가 먼저 끝나 지워졌거나 결제가 거절된 경우다. 사용자가 받는 것과 같은 거절이다.
            logger.debug("가상 경쟁자 중단 performanceId={} participantNo={} code={}", run.performanceId, plan.participantNo, exception.errorCode.name)
        } catch (_: RunStoppedException) {
            // 회차가 끝났다.
        } catch (exception: InterruptedException) {
            Thread.currentThread().interrupt()
        } catch (exception: Exception) {
            if (!run.isStopped) {
                logger.warn("가상 경쟁자 실패 performanceId={} participantNo={}", run.performanceId, plan.participantNo, exception)
            }
        }
    }

    // 그 단계에 얼마간 머문 뒤 쥔 좌석을 바로 놓고 떠난다. 다시 오지 않는다.
    // 놓은 좌석은 가상 경쟁자들이 아는 좌석 상태에서도 뺀다(새로 들어온 경쟁자가 받는 좌석 상태에는 선택 가능으로 나온다).
    private fun quit(run: CompetitorRun, random: Random, selected: List<SeatResponse>, release: () -> Unit) {
        pause(random, competitorProperties.quitDelayMin, competitorProperties.quitDelayMax)
        if (run.isStopped) {
            return
        }
        release()
        run.takenSeatIds -= selected.map { it.seatId }.toSet()
    }

    // 좌석을 고른다. 한 장도 잡지 못하면 자기 좌석 선택 시간 동안 일정 간격으로 좌석을 다시 보며 풀린 좌석을 노린다.
    private fun findSeats(run: CompetitorRun, plan: CompetitorPlan, random: Random): List<SeatResponse> {
        val giveUpAtNanos = System.nanoTime() + bookingProperties.seatSelectionDuration.toNanos()
        var selected = pressSeats(run, plan, random)
        while (selected.isEmpty() && !run.isStopped && System.nanoTime() < giveUpAtNanos) {
            Thread.sleep(competitorProperties.refreshInterval.toMillis())
            selected = pressSeats(run, plan, random)
        }
        return selected
    }

    // 원하는 매수만큼 좌석을 누른다. 거절이 5번 쌓이면 더 찾지 않고 그때까지 잡은 좌석으로 간다.
    private fun pressSeats(run: CompetitorRun, plan: CompetitorPlan, random: Random): List<SeatResponse> {
        val selected = mutableListOf<SeatResponse>()
        var rejections = 0
        while (selected.size < plan.wantedSeats && rejections < MAX_REJECTIONS && !run.isStopped) {
            // 남은 좌석이 없다고 알고 있으면 좌석 상태를 새로 받는다(사용자의 화면이 좌석 상태를 다시 받는 것과 같다).
            // 그사이 누군가 놓은 좌석이 있으면 그 좌석을 노리고, 없으면 그만둔다.
            val seat = run.seatPicker.pick(random, run.takenSeatIds, selected)
                ?: refreshAndPick(run, plan, random, selected)
                ?: break
            val result = db(run) { performanceSeatWriteService.preselect(run.performanceId, plan.participantNo, seat.seatId) }
            run.takenSeatIds += seat.seatId
            when (result) {
                PreselectResult.SELECTED -> selected += seat
                PreselectResult.TAKEN -> rejections++
                PreselectResult.SOLD_OUT -> break
            }
            pause(random, competitorProperties.pressIntervalMin, competitorProperties.pressIntervalMax)
        }
        return selected
    }

    private fun refreshAndPick(run: CompetitorRun, plan: CompetitorPlan, random: Random, selected: List<SeatResponse>): SeatResponse? {
        run.refreshTakenSeats {
            val statuses = db(run) { performanceSeatReadService.getSeatStatuses(run.performanceId, plan.participantNo) }
            statuses.unavailableSeatIds + statuses.mySeatIds
        }
        return run.seatPicker.pick(random, run.takenSeatIds, selected)
    }

    // 가상 경쟁자의 DB 작업 하나. 허가를 기다리는 사이 회차가 끝났으면 DB를 건드리지 않고 그만둔다
    // (끝난 회차의 밀린 작업이 진행 중인 회차의 차례를 늦추지 않게 한다).
    private fun <T> db(run: CompetitorRun, work: () -> T): T =
        dbGate.pass {
            if (run.isStopped) throw RunStoppedException()
            work()
        }

    private class RunStoppedException : RuntimeException(null, null, false, false)

    private fun pause(random: Random, min: Duration, max: Duration) {
        val millis = if (max > min) random.nextLong(min.toMillis(), max.toMillis() + 1) else min.toMillis()
        if (millis > 0) {
            Thread.sleep(millis)
        }
    }

    companion object {
        private const val MAX_REJECTIONS = 5
    }
}
