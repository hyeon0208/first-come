package io.github.hyeon0208.firstcome.performance.application

import org.springframework.transaction.support.TransactionSynchronization
import org.springframework.transaction.support.TransactionSynchronizationManager
import io.github.hyeon0208.firstcome.performance.ParticipantNo
import io.github.hyeon0208.firstcome.performance.PerformanceCreated
import io.github.hyeon0208.firstcome.performance.PerformanceEnded
import io.github.hyeon0208.firstcome.performance.PerformancePurged
import io.github.hyeon0208.firstcome.performance.PerformanceResult
import io.github.hyeon0208.firstcome.performance.application.dto.CreatePerformanceRequest
import io.github.hyeon0208.firstcome.performance.application.dto.PerformanceCheckResponse
import io.github.hyeon0208.firstcome.performance.application.dto.PerformanceResponse
import io.github.hyeon0208.firstcome.performance.application.dto.QueueResponse
import io.github.hyeon0208.firstcome.performance.application.dto.StartPracticeResult
import io.github.hyeon0208.firstcome.performance.domain.ParticipantEntity
import io.github.hyeon0208.firstcome.performance.domain.PerformanceEntity
import io.github.hyeon0208.firstcome.performance.domain.PerformanceErrorCode
import io.github.hyeon0208.firstcome.performance.domain.PerformanceSeatStatus
import io.github.hyeon0208.firstcome.performance.domain.QueueCurve
import io.github.hyeon0208.firstcome.performance.domain.PerformanceStatus
import io.github.hyeon0208.firstcome.performance.infrastructure.JpaParticipantRepository
import io.github.hyeon0208.firstcome.performance.infrastructure.JpaPerformanceRepository
import io.github.hyeon0208.firstcome.performance.infrastructure.JpaPerformanceSeatRepository
import io.github.hyeon0208.firstcome.performance.infrastructure.PerformanceCreationLock
import io.github.hyeon0208.firstcome.performance.infrastructure.PerformanceSeatJdbcRepository
import io.github.hyeon0208.firstcome.show.application.ShowReadService
import io.github.hyeon0208.firstcome.show.application.dto.SeatResponse
import io.github.hyeon0208.firstcome.support.error.BusinessException
import io.github.hyeon0208.firstcome.support.error.requireRule
import java.time.Clock
import java.time.Duration
import java.time.LocalDateTime
import java.time.LocalTime
import kotlin.random.Random
import org.slf4j.LoggerFactory
import org.springframework.context.ApplicationEventPublisher
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Propagation
import org.springframework.transaction.annotation.Transactional

// 회차의 생애: 만들기 → 입장 → 끝(성공, 매진, 시간 초과, 중단) → 지우기.
@Service
@Transactional
class PerformanceWriteService(
    private val performanceRepository: JpaPerformanceRepository,
    private val participantRepository: JpaParticipantRepository,
    private val performanceSeatRepository: JpaPerformanceSeatRepository,
    private val performanceSeatJdbcRepository: PerformanceSeatJdbcRepository,
    private val performanceCreationLock: PerformanceCreationLock,
    private val practiceQueue: PracticeQueue,
    private val showReadService: ShowReadService,
    private val eventPublisher: ApplicationEventPublisher,
    private val bookingProperties: BookingProperties,
    private val clock: Clock,
) {
    private val logger = LoggerFactory.getLogger(javaClass)

    // 연습 시작(spec 6장 "판단 순서"). 차례를 쥐었거나, 자리가 있고 줄이 비었으면 회차를 만든다. 아니면 줄에 세운다.
    // 상한은 잠금을 잡은 뒤 본다. 그래야 동시에 시작한 요청들이 함께 상한을 넘지 못한다.
    fun startPractice(userId: Long, request: CreatePerformanceRequest): StartPracticeResult {
        showReadService.getSeats(request.showId) // 없는 공연이면 줄에 세우기 전에 거절한다
        val now = LocalDateTime.now(clock)
        endIfDue(findActiveForUpdate(userId), now)
        requireRule(!performanceRepository.existsByActiveUserId(userId), PerformanceErrorCode.ALREADY_IN_PROGRESS)
        // 줄에 누가 서 있으면 상한을 셀 필요 없이 맨 뒤다(design L1). 몰릴 때 줄 서기가 잠금 앞에서 한 줄로 기다리지 않게 잠금 전에 본다.
        // 본 직후 줄이 비고 자리가 나도, 다음 입장시키기(5초 안)에 맨 앞이라 차례를 받는다(spec 6장 0번).
        if (practiceQueue.waitingCount() > 0 && practiceQueue.heldTurn(userId) == null) {
            return StartPracticeResult.Queued(practiceQueue.join(userId, request.showId, request.difficulty))
        }
        performanceCreationLock.acquire()
        // 같은 사용자의 두 요청(두 탭, 두 번 누름)이 잠금 앞에서 기다렸다면, 앞 요청이 만든 회차를 잠금 뒤에 다시 본다.
        requireRule(!performanceRepository.existsByActiveUserId(userId), PerformanceErrorCode.ALREADY_IN_PROGRESS)
        // 차례는 줄 설 때 고른 공연·난이도로만 쓴다(design L3).
        val turn = practiceQueue.heldTurn(userId)
        val canCreate = turn != null ||
            (
                countActive() + practiceQueue.turnHolderCount() < bookingProperties.maxActivePerformances &&
                    practiceQueue.waitingCount() == 0
                )
        if (!canCreate) return StartPracticeResult.Queued(practiceQueue.join(userId, request.showId, request.difficulty))
        val chosen = turn ?: request
        val created = createPerformance(userId, chosen, showReadService.getSeats(chosen.showId), now)
        leaveQueueAfterCommit(userId)
        return StartPracticeResult.Created(created)
    }

    // 회차가 확정된 뒤에 줄에서 뺀다. Redis 줄은 이 트랜잭션과 함께 되돌아가지 않으므로, 회차가 확정되지 않으면 차례가 남아 있어야 한다.
    // 빼기가 실패해도 회차는 그대로다. 남은 차례는 30초 뒤 놓침이 되고, 그동안 자리 하나로 세어 상한은 넘지 않는다.
    private fun leaveQueueAfterCommit(userId: Long) {
        val leave = {
            runCatching { practiceQueue.remove(userId) }
                .onFailure { logger.warn("회차를 만든 뒤 연습 시작 줄에서 빼지 못함 userId={}", userId, it) }
        }
        if (!TransactionSynchronizationManager.isSynchronizationActive()) {
            leave()
            return
        }
        TransactionSynchronizationManager.registerSynchronization(
            object : TransactionSynchronization {
                override fun afterCommit() {
                    leave()
                }
            },
        )
    }

    // 회차 만들기 잠금을 잡고 진행 중 회차를 센다. 연습 시작 줄이 차례를 줄 때 쓴다(잠금은 트랜잭션이 끝날 때 풀린다).
    @Transactional(propagation = Propagation.MANDATORY)
    fun lockCreationAndCountActive(): Long {
        performanceCreationLock.acquire()
        return countActive()
    }

    // 진행 중인 회차가 있는 사용자만 골라낸다. 연습 시작 줄이 차례를 줄 때, 이미 연습 중인 사람(두 탭에서 동시에 누름)을 거른다.
    @Transactional(readOnly = true)
    fun practicingAmong(userIds: Collection<Long>): Set<Long> =
        userIds.filterTo(mutableSetOf()) { performanceRepository.existsByActiveUserId(it) }

    private fun findActiveForUpdate(userId: Long): PerformanceEntity? =
        performanceRepository.findIdByActiveUserId(userId)
            ?.let { performanceRepository.findByIdForUpdate(it) }
            ?.takeIf { it.isActive }

    private fun countActive(): Long = performanceRepository.countByStatus(PerformanceStatus.ACTIVE)

    // 그 사용자만의 회차를 만든다. 좌석 한 벌을 새로 만들고, 이전에 끝난 회차의 데이터는 지운다.
    private fun createPerformance(userId: Long, request: CreatePerformanceRequest, seats: List<SeatResponse>, now: LocalDateTime): PerformanceResponse {
        performanceRepository.findEndedIdsByUserId(userId).forEach(::purge)

        val performance = performanceRepository.save(
            PerformanceEntity(
                userId = userId,
                showId = request.showId,
                difficulty = request.difficulty,
                seed = Random.nextLong(),
                ownerServer = bookingProperties.server.name,
                openAt = now.plus(bookingProperties.openDelay),
                startAt = now.toLocalDate().plusDays(bookingProperties.showStartDays).atTime(SHOW_START_TIME),
            ),
        )
        participantRepository.save(ParticipantEntity(performanceId = performance.id, participantNo = ParticipantNo.USER))
        performanceSeatJdbcRepository.insertAvailableSeats(performance.id, seats.map { it.seatId })
        eventPublisher.publishEvent(
            PerformanceCreated(performance.id, performance.showId, performance.difficulty, performance.seed, performance.openAt),
        )
        logger.info(
            "회차 생성 performanceId={} userId={} showId={} difficulty={} openAt={}",
            performance.id,
            userId,
            performance.showId,
            performance.difficulty,
            performance.openAt,
        )
        return PerformanceResponse.of(performance, now)
    }

    // 사용자의 진행 중 회차. 제한 시간이 지났으면 끝내고 없는 것으로 답한다.
    fun findCurrentPerformance(userId: Long): PerformanceResponse? {
        val now = LocalDateTime.now(clock)
        val performance = findActiveForUpdate(userId)
        endIfDue(performance, now)
        return performance?.takeIf { it.isActive }?.let { PerformanceResponse.of(it, now) }
    }

    // 사용자의 요청이 닿은 회차가 진행 중인지 확인한다. 제한 시간이 지났으면 여기서 끝낸다.
    // 끝낸 것이 커밋되도록 예외를 던지지 않고 상태를 돌려준다(BookingFacade가 오류로 바꾼다).
    fun checkIn(userId: Long, performanceId: Long): PerformanceCheckResponse {
        val now = LocalDateTime.now(clock)
        val performance = performanceRepository.findByIdForUpdate(performanceId)?.takeIf { it.userId == userId }
            ?: return PerformanceCheckResponse.GONE
        endIfDue(performance, now)
        return when {
            performance.isActive -> PerformanceCheckResponse.active(PerformanceResponse.of(performance, now))
            performance.result == PerformanceResult.TIMEOUT -> PerformanceCheckResponse.TIMED_OUT
            performance.result == PerformanceResult.SOLD_OUT -> PerformanceCheckResponse.SOLD_OUT
            else -> PerformanceCheckResponse.GONE
        }
    }

    // 예매하기를 누른다: 회차 안 대기열에 선다. 줄 번호가 입장 풀 안이면 그 자리에서 좌석 화면에 들어간다.
    // 다시 누르면 그 시각으로 다시 서서 줄 맨 뒤로 간다. 이미 들어갔으면 그대로다.
    fun joinQueue(performanceId: Long): QueueResponse {
        val now = LocalDateTime.now(clock)
        val performance = getActiveForUpdate(performanceId)
        performance.joinQueue(now)
        return admitIfDue(performance, now).also {
            logger.info(
                "대기열 performanceId={} pressedSeconds={} lineNumber={} status={}",
                performance.id,
                it.pressedSeconds,
                it.lineNumber,
                it.status,
            )
        }
    }

    // 대기순서를 묻는다. 0 이하가 됐으면 좌석 화면에 들여보낸다(좌석 선택 시간이 이때 시작된다).
    fun checkQueue(performanceId: Long): QueueResponse {
        val now = LocalDateTime.now(clock)
        val performance = getActiveForUpdate(performanceId)
        requireRule(performance.queueJoinedAt != null, PerformanceErrorCode.NOT_ENTERED)
        return admitIfDue(performance, now)
    }

    // 진행 중인지는 요청 앞에서 확인했지만(BookingFacade.requireActive), 그 뒤 회차 행을 잠그기 전에 끝났을 수 있다.
    private fun getActiveForUpdate(performanceId: Long): PerformanceEntity {
        val performance = performanceRepository.findByIdForUpdate(performanceId) ?: throw BusinessException(PerformanceErrorCode.SESSION_EXPIRED)
        if (!performance.isActive) {
            throw BusinessException(if (performance.result == PerformanceResult.SOLD_OUT) PerformanceErrorCode.SOLD_OUT else PerformanceErrorCode.SESSION_EXPIRED)
        }
        return performance
    }

    private fun admitIfDue(performance: PerformanceEntity, now: LocalDateTime): QueueResponse {
        val curve = queueCurve(performance)
        val pressedSeconds = checkNotNull(performance.queueJoinedMillis()) { "줄에 서지 않은 회차입니다. performanceId=${performance.id}" } / 1000.0
        val nowSeconds = Duration.between(performance.openAt, now).toNanos() / 1e9
        val lineNumber = curve.lineNumber(pressedSeconds)
        val position = curve.position(lineNumber, nowSeconds)
        if (!performance.isEntered && position <= 0) {
            performance.enter(now, bookingProperties.seatSelectionDuration)
            logger.info("입장 performanceId={} lineNumber={} waitedSeconds={}", performance.id, lineNumber, nowSeconds - pressedSeconds)
        }
        return QueueResponse(
            status = if (performance.isEntered) QueueResponse.Status.ENTERED else QueueResponse.Status.WAITING,
            position = if (performance.isEntered) 0 else position,
            // 줄에 선 가상 대기자 수에 나는 들어 있지 않다. 내가 줄에 있는 동안에는 나까지 센다(내 대기순서보다 작지 않다).
            waitingCount = if (performance.isEntered) curve.waitingCount(nowSeconds) else maxOf(curve.waitingCount(nowSeconds), position),
            initialPosition = curve.position(lineNumber, pressedSeconds).coerceAtLeast(0),
            lineNumber = lineNumber,
            pressedSeconds = pressedSeconds,
        )
    }

    private fun queueCurve(performance: PerformanceEntity): QueueCurve {
        val setting = bookingProperties.queue.difficulties.getValue(performance.difficulty)
        return QueueCurve(setting.length, setting.tau.toNanos() / 1e9, setting.drainRate, bookingProperties.queue.poolSize, performance.seed)
    }

    // 진행 중인 회차를 중단으로 끝낸다. 진행 중인 회차가 없으면 아무 일도 하지 않는다.
    fun abandon(userId: Long) {
        val performance = findActiveForUpdate(userId) ?: return
        requireRule(!isPaying(performance.id), PerformanceErrorCode.SEATS_PAYING)
        end(performance, PerformanceResult.ABANDONED, LocalDateTime.now(clock))
    }

    fun end(performanceId: Long, result: PerformanceResult) {
        val performance = performanceRepository.findByIdForUpdate(performanceId) ?: return
        end(performance, result, LocalDateTime.now(clock))
    }

    // 모든 좌석이 예매 완료면 회차를 매진으로 끝낸다. 좌석이 확정될 때마다 부르므로 마지막 좌석이 확정된 순간이 걸린 시간이 된다.
    // 확정 트랜잭션이 커밋된 뒤에 부른다. 그 안에서 보면 동시에 확정 중인 다른 참가자의 좌석이 아직 결제 중으로 보여,
    // 마지막 두 참가자가 서로를 기다리다 아무도 끝내지 않는다.
    // 사용자의 제한 시간이 먼저 끝났으면 시간 초과가 결과다(사용자가 놓친 좌석을 가상 경쟁자가 가져가 모두 팔린 경우).
    fun endIfSoldOut(performanceId: Long) {
        if (performanceSeatRepository.existsByPerformanceIdAndStatusNot(performanceId, PerformanceSeatStatus.RESERVED)) {
            return
        }
        val performance = performanceRepository.findByIdForUpdate(performanceId) ?: return
        val now = LocalDateTime.now(clock)
        endIfDue(performance, now)
        end(performance, PerformanceResult.SOLD_OUT, now)
    }

    // 요청이 끊긴 회차(브라우저를 닫은 경우)를 정리 작업이 끝낸다.
    fun endIfDue(performanceId: Long) {
        endIfDue(performanceRepository.findByIdForUpdate(performanceId), LocalDateTime.now(clock))
    }

    // 그 서버가 맡은 진행 중 회차를 모두 중단으로 끝낸다. 가상 경쟁자의 일정이 그 서버 메모리에만 있어 다른 서버가 이어 갈 수 없다(ADR 0008).
    // 서버가 내려갈 때와, 같은 이름으로 다시 떴을 때(앞선 자신이 남긴 회차) 부른다.
    fun endOwnedBy(server: String): Int {
        val now = LocalDateTime.now(clock)
        val ids = performanceRepository.findActiveIdsByOwnerServer(server)
        ids.forEach { id -> performanceRepository.findByIdForUpdate(id)?.let { end(it, PerformanceResult.ABANDONED, now) } }
        return ids.size
    }

    // 끝난 회차의 좌석과 참가자, 그리고 그 회차에 딸린 다른 모듈의 데이터(예매)를 지운다. 연습 기록은 남는다.
    fun purge(performanceId: Long) {
        val performance = performanceRepository.findByIdForUpdate(performanceId) ?: return
        check(!performance.isActive) { "진행 중인 회차는 지울 수 없습니다. performanceId=$performanceId" }
        // 좌석을 바꾸는 요청과 같은 순서(참가자 → 좌석)로 잠가, 늦게 도착한 요청과 교착하지 않게 한다.
        participantRepository.deleteAllByPerformanceId(performanceId)
        performanceSeatRepository.deleteAllByPerformanceId(performanceId)
        eventPublisher.publishEvent(PerformancePurged(performanceId))
        performanceRepository.deleteById(performanceId)
        logger.info("회차 데이터 삭제 performanceId={}", performanceId)
    }

    // 제한 시간이 지났는지 판정한다.
    // - 입장 전: 오픈 뒤 일정 시간 안에 예매하기를 누르지 않으면 시간 초과. 줄에서 기다리는 회차는 입장하거나 매진으로 끝난다
    // - 선점 전: 좌석 선택 시간이 끝나면 시간 초과
    // - 선점 뒤: 예매 가능 시간이 끝나면 시간 초과. 좌석 선택 시간이 끝나도 선점 중이면 예매 가능 시간을 끝까지 준다.
    //   결제 중이면 확정 단계가 결과를 정하도록 기다리되, 결제 결과가 끝내 오지 않으면 유예 시간 뒤에 끝낸다.
    private fun endIfDue(performance: PerformanceEntity?, now: LocalDateTime) {
        if (performance == null || !performance.isActive) {
            return
        }
        if (!performance.isEntered) {
            if (performance.isEnterGraceOverAt(now, bookingProperties.enterGrace)) end(performance, PerformanceResult.TIMEOUT, now)
            // 줄에 선 회차는 차례가 되면 묻지 않아도 들여보낸다. 그래야 줄에 선 채 화면을 닫은 회차도
            // 좌석 선택 시간이 흘러 시간 초과로 끝나고, 연습 자리를 붙잡지 않는다.
            if (performance.isActive && performance.queueJoinedAt != null) admitIfDue(performance, now)
            return
        }
        val holdExpiresAt = participantRepository.findByPerformanceIdAndParticipantNo(performance.id, ParticipantNo.USER)?.holdExpiresAt
        val isOver = when {
            holdExpiresAt == null -> performance.isSeatSelectionOverAt(now)
            isPaying(performance.id) -> holdExpiresAt.plus(bookingProperties.payingGrace).isBefore(now)
            else -> holdExpiresAt.isBefore(now)
        }
        if (isOver) {
            end(performance, PerformanceResult.TIMEOUT, now)
        }
    }

    private fun isPaying(performanceId: Long): Boolean =
        performanceSeatRepository.existsByPerformanceIdAndParticipantNoAndStatus(performanceId, ParticipantNo.USER, PerformanceSeatStatus.PAYING)

    private fun end(performance: PerformanceEntity, result: PerformanceResult, now: LocalDateTime) {
        if (!performance.isActive) {
            return
        }
        performance.end(result, now)
        val pressedMillis = performance.queueJoinedMillis()
        eventPublisher.publishEvent(
            PerformanceEnded(
                performanceId = performance.id,
                userId = performance.userId,
                showId = performance.showId,
                difficulty = performance.difficulty,
                result = result,
                elapsedSeconds = performance.elapsedSeconds(),
                pressedMillis = pressedMillis,
                lineNumber = pressedMillis?.let { queueCurve(performance).lineNumber(it / 1000.0) },
                endedAt = now,
            ),
        )
        logger.info("회차 종료 performanceId={} userId={} result={} elapsedSeconds={}", performance.id, performance.userId, result, performance.elapsedSeconds())
    }

    companion object {
        private val SHOW_START_TIME: LocalTime = LocalTime.of(18, 0)
    }
}
