package io.github.hyeon0208.firstcome.reservation.infrastructure

import io.github.hyeon0208.firstcome.reservation.domain.ReservationSeatEntity
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Modifying
import org.springframework.data.jpa.repository.Query

interface JpaReservationSeatRepository : JpaRepository<ReservationSeatEntity, Long> {
    fun findAllByReservationId(reservationId: Long): List<ReservationSeatEntity>

    @Query("select distinct s.performanceId from ReservationSeatEntity s")
    fun findPerformanceIds(): List<Long>

    // 회차 데이터를 지울 때: 남겨 둔(대사가 아직 맞추지 않은) 예매의 좌석은 남긴다. 예매보다 먼저 지운다.
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(
        """
        delete from ReservationSeatEntity s
        where s.performanceId = :performanceId
          and not exists (select 1 from ReservationEntity r where r.id = s.reservationId and (r.status = PENDING or (r.status = FAILED and r.paymentTransactionId is not null and r.paymentCancelledAt is null)))
        """,
    )
    fun deleteSettledByPerformanceId(performanceId: Long): Int

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("delete from ReservationSeatEntity s where s.reservationId = :reservationId")
    fun deleteAllByReservationId(reservationId: Long): Int
}
