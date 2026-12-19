package io.github.hyeon0208.firstcome.performance.infrastructure

import io.github.hyeon0208.firstcome.performance.domain.PerformanceSeatEntity
import io.github.hyeon0208.firstcome.performance.domain.PerformanceSeatStatus
import java.time.LocalDateTime
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Modifying
import org.springframework.data.jpa.repository.Query

// 좌석 상태는 "지금 이 상태이고, 이 참가자의 것이고, 만료되지 않았을 때만"을 WHERE에 넣은 UPDATE로만 바꾸고,
// 바뀐 행 수로 성공을 판정한다. UPDATE는 영속성 컨텍스트를 비우므로, 그 전에 읽은 엔티티는 뒤에서 고치지 않는다.
interface JpaPerformanceSeatRepository : JpaRepository<PerformanceSeatEntity, Long> {
    fun findAllByPerformanceId(performanceId: Long): List<PerformanceSeatEntity>

    fun findAllByPerformanceIdAndParticipantNo(performanceId: Long, participantNo: Int): List<PerformanceSeatEntity>

    fun existsByPerformanceIdAndSeatId(performanceId: Long, seatId: Long): Boolean

    fun existsByPerformanceIdAndParticipantNoAndStatus(performanceId: Long, participantNo: Int, status: PerformanceSeatStatus): Boolean

    // 예매 완료가 아닌 좌석이 하나라도 있는가. 없으면 매진이다(누가 쥐고 있는 좌석은 풀릴 수 있어 매진이 아니다).
    fun existsByPerformanceIdAndStatusNot(performanceId: Long, status: PerformanceSeatStatus): Boolean

    // 가선점: 선택 가능이거나 만료된 가선점·선점일 때만 가져간다. 끝난 회차에 늦게 닿은 요청(가상 경쟁자)은 바꾸지 않는다.
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(
        """
        update PerformanceSeatEntity s
        set s.status = PRESELECTED, s.participantNo = :participantNo, s.expiresAt = :expiresAt, s.updatedAt = :now
        where s.performanceId = :performanceId and s.seatId = :seatId
          and (s.status = AVAILABLE or (s.status in (PRESELECTED, HELD) and s.expiresAt < :now))
          and exists (select 1 from PerformanceEntity p where p.id = :performanceId and p.status = ACTIVE)
        """,
    )
    fun preselect(performanceId: Long, seatId: Long, participantNo: Int, expiresAt: LocalDateTime, now: LocalDateTime): Int

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(
        """
        update PerformanceSeatEntity s
        set s.status = AVAILABLE, s.participantNo = null, s.expiresAt = null, s.updatedAt = :now
        where s.performanceId = :performanceId and s.participantNo = :participantNo and s.seatId = :seatId and s.status = PRESELECTED
        """,
    )
    fun unpreselect(performanceId: Long, participantNo: Int, seatId: Long, now: LocalDateTime): Int

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(
        """
        update PerformanceSeatEntity s
        set s.status = AVAILABLE, s.participantNo = null, s.expiresAt = null, s.updatedAt = :now
        where s.performanceId = :performanceId and s.participantNo = :participantNo and s.status = PRESELECTED
        """,
    )
    fun unpreselectAll(performanceId: Long, participantNo: Int, now: LocalDateTime): Int

    // 가선점 시간이 끝난 내 좌석을 정리한다.
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(
        """
        update PerformanceSeatEntity s
        set s.status = AVAILABLE, s.participantNo = null, s.expiresAt = null, s.updatedAt = :now
        where s.performanceId = :performanceId and s.participantNo = :participantNo and s.status = PRESELECTED and s.expiresAt < :now
        """,
    )
    fun releaseLapsedPreselects(performanceId: Long, participantNo: Int, now: LocalDateTime): Int

    // 선점: 만료되지 않은 내 가선점 좌석 전체를 한 번에 바꾼다. 끝난 회차에서는 바꾸지 않는다.
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(
        """
        update PerformanceSeatEntity s
        set s.status = HELD, s.expiresAt = :holdExpiresAt, s.updatedAt = :now
        where s.performanceId = :performanceId and s.participantNo = :participantNo and s.status = PRESELECTED and s.expiresAt >= :now
          and exists (select 1 from PerformanceEntity p where p.id = :performanceId and p.status = ACTIVE)
        """,
    )
    fun hold(performanceId: Long, participantNo: Int, holdExpiresAt: LocalDateTime, now: LocalDateTime): Int

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(
        """
        update PerformanceSeatEntity s
        set s.status = AVAILABLE, s.participantNo = null, s.expiresAt = null, s.updatedAt = :now
        where s.performanceId = :performanceId and s.participantNo = :participantNo and s.status = HELD
        """,
    )
    fun releaseHeld(performanceId: Long, participantNo: Int, now: LocalDateTime): Int

    // 결제 중: 결제를 부르기 전에 만료되지 않은 내 선점 좌석을 잠근다.
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(
        """
        update PerformanceSeatEntity s
        set s.status = PAYING, s.updatedAt = :now
        where s.performanceId = :performanceId and s.participantNo = :participantNo and s.status = HELD and s.expiresAt >= :now
        """,
    )
    fun startPaying(performanceId: Long, participantNo: Int, now: LocalDateTime): Int

    // 예매 완료: 결제가 승인된 뒤, 결제 중이고 결제 처리 기한이 남았을 때만 확정한다.
    // 기한은 좌석의 만료 시각 + 유예 시간이다. 부르는 쪽이 "현재 시각 - 유예 시간"을 earliestExpiresAt으로 넘긴다.
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(
        """
        update PerformanceSeatEntity s
        set s.status = RESERVED, s.expiresAt = null, s.updatedAt = :now
        where s.performanceId = :performanceId and s.participantNo = :participantNo and s.status = PAYING and s.expiresAt >= :earliestExpiresAt
        """,
    )
    fun reserve(performanceId: Long, participantNo: Int, earliestExpiresAt: LocalDateTime, now: LocalDateTime): Int

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(
        """
        update PerformanceSeatEntity s
        set s.status = HELD, s.updatedAt = :now
        where s.performanceId = :performanceId and s.participantNo = :participantNo and s.status = PAYING
        """,
    )
    fun revertPaying(performanceId: Long, participantNo: Int, now: LocalDateTime): Int

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(
        """
        update PerformanceSeatEntity s
        set s.status = AVAILABLE, s.participantNo = null, s.expiresAt = null, s.updatedAt = :now
        where s.performanceId = :performanceId and s.participantNo = :participantNo and s.status = PAYING
        """,
    )
    fun releasePaying(performanceId: Long, participantNo: Int, now: LocalDateTime): Int

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("delete from PerformanceSeatEntity s where s.performanceId = :performanceId")
    fun deleteAllByPerformanceId(performanceId: Long): Int
}
