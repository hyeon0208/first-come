package io.github.hyeon0208.firstcome.reservation.infrastructure

import io.github.hyeon0208.firstcome.reservation.domain.ReservationEntity
import io.github.hyeon0208.firstcome.reservation.domain.ReservationStatus
import jakarta.persistence.LockModeType
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Lock
import org.springframework.data.jpa.repository.Modifying
import org.springframework.data.jpa.repository.Query

interface JpaReservationRepository : JpaRepository<ReservationEntity, Long> {
    fun findByPerformanceIdAndParticipantNoAndIdempotencyKey(performanceId: Long, participantNo: Int, idempotencyKey: String): ReservationEntity?

    fun findByPerformanceIdAndParticipantNoAndStatus(performanceId: Long, participantNo: Int, status: ReservationStatus): ReservationEntity?

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select r from ReservationEntity r where r.id = :id")
    fun findByIdForUpdate(id: Long): ReservationEntity?

    // 예매가 남아 있는 회차들. 결제 대사가 지워진 회차의 남은 예매를 치울 때 쓴다.
    @Query("select distinct r.performanceId from ReservationEntity r")
    fun findPerformanceIds(): List<Long>

    // 결제 대사의 대상: 결제 대기, 또는 승인된 결제를 확정하지 못했는데 취소가 확인되지 않은 실패.
    @Query("select r.id from ReservationEntity r where (r.status = PENDING or (r.status = FAILED and r.paymentTransactionId is not null and r.paymentCancelledAt is null))")
    fun findUnsettledIds(): List<Long>

    // 회차 데이터를 지울 때: 결제 대사가 아직 맞추지 않은 예매는 남긴다.
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("delete from ReservationEntity r where r.performanceId = :performanceId and not (r.status = PENDING or (r.status = FAILED and r.paymentTransactionId is not null and r.paymentCancelledAt is null))")
    fun deleteSettledByPerformanceId(performanceId: Long): Int
}
