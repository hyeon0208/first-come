package io.github.hyeon0208.firstcome.practicequeue.application

import io.github.hyeon0208.firstcome.performance.application.BookingProperties
import io.github.hyeon0208.firstcome.performance.application.PerformanceWriteService
import net.javacrumbs.shedlock.spring.annotation.SchedulerLock
import org.slf4j.LoggerFactory
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Transactional

// 입장시키기(spec 6장): 떠난 사람을 빼고, 빈 자리만큼 맨 앞에서부터 차례를 준다.
// 서버가 여러 대여도 한 대만 돈다(ShedLock). 회차 만들기와 같은 잠금 안에서 세므로, 연습 시작과 겹쳐도 상한을 넘지 않는다.
@Component
@ConditionalOnProperty("practice-queue.admit-enabled", havingValue = "true")
class PracticeQueueAdmitter(
    private val admission: PracticeQueueAdmission,
) {
    @Scheduled(fixedDelayString = "\${practice-queue.admit-interval}")
    @SchedulerLock(name = "practice-queue-admit", lockAtMostFor = "PT1M", lockAtLeastFor = "PT4S")
    fun admit() {
        admission.admit()
    }
}

@Component
class PracticeQueueAdmission(
    private val store: PracticeQueueStore,
    private val performanceWriteService: PerformanceWriteService,
    private val bookingProperties: BookingProperties,
    private val properties: PracticeQueueProperties,
) {
    private val logger = LoggerFactory.getLogger(javaClass)

    // 회차 만들기 잠금을 먼저 잡는다. 연습 시작도 "회차 만들기 잠금 → 줄" 순서이고, 잠금 없이 줄에 서는 경우(spec 6장 0번)는
    // 회차 만들기 잠금을 잡지 않으므로 서로 엇갈려 기다리지 않는다.
    @Transactional
    fun admit(): List<Long> {
        val active = performanceWriteService.lockCreationAndCountActive()
        store.markGone(properties.silentAfter)
        // 이미 연습 중인 사람의 차례는 거둔다. 지난 입장시키기가 차례를 준 뒤 실패해 되돌아갔어도(Redis 줄은 되돌아가지 않음) 여기서 정리된다.
        performanceWriteService.practicingAmong(store.turnHolders()).forEach(store::remove)
        val free = (bookingProperties.maxActivePerformances - active - store.turnHolderCount()).toInt()
        val granted = store.grantTurns(free, properties.turnDuration)
        // 줄에 서는 것은 회차 만들기 잠금 밖에서도 일어나서(spec 6장 0번), 같은 사람이 다른 탭에서 연습을 시작했을 수 있다.
        // 그런 사람의 차례는 거둔다. 그 자리는 다음 입장시키기(5초 뒤)에 다음 사람에게 간다.
        val practicing = performanceWriteService.practicingAmong(granted)
        practicing.forEach(store::remove)
        val userIds = granted - practicing
        if (userIds.isNotEmpty()) logger.info("연습 시작 줄 차례 userIds={}", userIds)
        return userIds
    }
}
