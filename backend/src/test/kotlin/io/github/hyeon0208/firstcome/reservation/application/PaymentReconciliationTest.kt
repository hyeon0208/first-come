package io.github.hyeon0208.firstcome.reservation.application

import io.github.hyeon0208.firstcome.performance.ParticipantNo
import io.github.hyeon0208.firstcome.performance.PerformanceResult
import io.github.hyeon0208.firstcome.performance.application.PerformanceWriteService
import io.github.hyeon0208.firstcome.reservation.application.dto.ReservationStart
import io.github.hyeon0208.firstcome.support.error.BusinessException
import io.github.hyeon0208.firstcome.support.test.BaseServiceTest
import io.kotest.assertions.throwables.shouldThrow
import io.kotest.matchers.collections.shouldBeEmpty
import io.kotest.matchers.shouldBe
import io.kotest.matchers.shouldNotBe
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.jdbc.core.JdbcTemplate

// 결제 대사(followup B1·B2): 결제 서버에는 승인이 남았을 수 있는데 우리 DB에서 확정되지 않은 예매를 나중에 찾아 취소한다.
// 그 순간 바로잡을 수 없는 경우(서버가 꺼짐, 실패 처리 자체가 DB 오류, 취소 실패)를 대신해 "결제 대기로 남은 예매"를 만든다.
class PaymentReconciliationTest : BaseServiceTest() {
    @Autowired
    private lateinit var reservationWriteService: ReservationWriteService

    @Autowired
    private lateinit var reservationFacade: ReservationFacade

    @Autowired
    private lateinit var paymentReconciliationService: PaymentReconciliationService

    @Autowired
    private lateinit var performanceWriteService: PerformanceWriteService

    @Autowired
    private lateinit var jdbcTemplate: JdbcTemplate

    private fun startPending(performanceId: Long): Long =
        (reservationWriteService.startReservation(performanceId, ParticipantNo.USER, "key-$performanceId") as ReservationStart.Pending).pending.reservationId

    private fun reservation(reservationId: Long): Map<String, Any?>? =
        jdbcTemplate.queryForList("SELECT status, payment_cancelled_at FROM reservations WHERE id = ?", reservationId).firstOrNull()

    init {
        given("결제 도중 서버가 꺼져 예매가 결제 대기로 남고, 회차는 끝났을 때") {
            val userId = fixture.createUser()
            val performanceId = fixture.enterPerformance(userId)
            fixture.holdSeats(userId, performanceId, listOf(1))
            val reservationId = startPending(performanceId)
            performanceWriteService.end(performanceId, PerformanceResult.ABANDONED)

            `when`("대사 작업이 돌면") {
                paymentReconciliationService.reconcile()

                then("결제 서버에 그 예매 번호로 취소를 보내고, 예매를 실패로 바꾸며 취소 시각을 남긴다") {
                    fakePaymentClient.cancelledReservationIds shouldBe listOf(reservationId)
                    reservation(reservationId)?.get("status") shouldBe "FAILED"
                    reservation(reservationId)?.get("payment_cancelled_at") shouldNotBe null
                }
            }

            `when`("한 번 더 돌면") {
                fakePaymentClient.cancelledReservationIds.clear()
                paymentReconciliationService.reconcile()

                then("이미 맞춘 예매라 다시 취소하지 않는다") {
                    fakePaymentClient.cancelledReservationIds.shouldBeEmpty()
                }
            }
        }

        given("예매가 결제 대기인데 회차가 아직 진행 중일 때(결제가 진행 중일 수 있다)") {
            val userId = fixture.createUser()
            val performanceId = fixture.enterPerformance(userId)
            fixture.holdSeats(userId, performanceId, listOf(1))
            val reservationId = startPending(performanceId)

            `when`("대사 작업이 돌면") {
                paymentReconciliationService.reconcile()

                then("건드리지 않는다") {
                    fakePaymentClient.cancelledReservationIds.shouldBeEmpty()
                    reservation(reservationId)?.get("status") shouldBe "PENDING"
                }
            }
        }

        given("결제는 승인됐는데 확정하지 못했고, 그 결제의 취소도 실패했을 때") {
            val userId = fixture.createUser()
            val performanceId = fixture.enterPerformance(userId)
            fixture.holdSeats(userId, performanceId, listOf(1))
            // 결제가 승인되는 사이 회차가 끝나 확정할 수 없다.
            fakePaymentClient.beforeApprove = { performanceWriteService.end(performanceId, PerformanceResult.ABANDONED) }
            fakePaymentClient.failsToCancel = true
            shouldThrow<BusinessException> { reservationFacade.reserve(userId, performanceId, "key") }
            val reservationId = jdbcTemplate.queryForObject("SELECT id FROM reservations WHERE performance_id = ?", Long::class.java, performanceId)!!

            `when`("결제 서버가 돌아온 뒤 대사 작업이 돌면") {
                fakePaymentClient.failsToCancel = false
                paymentReconciliationService.reconcile()

                then("남은 결제를 취소하고 취소 시각을 남긴다") {
                    fakePaymentClient.cancelledReservationIds shouldBe listOf(reservationId)
                    reservation(reservationId)?.get("status") shouldBe "FAILED"
                    reservation(reservationId)?.get("payment_cancelled_at") shouldNotBe null
                }
            }
        }

        given("확정하지 못한 결제를 그 자리에서 취소했을 때") {
            val userId = fixture.createUser()
            val performanceId = fixture.enterPerformance(userId)
            fixture.holdSeats(userId, performanceId, listOf(1))
            fakePaymentClient.beforeApprove = { performanceWriteService.end(performanceId, PerformanceResult.ABANDONED) }
            shouldThrow<BusinessException> { reservationFacade.reserve(userId, performanceId, "key") }
            val reservationId = jdbcTemplate.queryForObject("SELECT id FROM reservations WHERE performance_id = ?", Long::class.java, performanceId)!!

            `when`("대사 작업이 돌면") {
                fakePaymentClient.cancelledReservationIds.clear()
                paymentReconciliationService.reconcile()

                then("취소 시각이 이미 남아 있어 다시 취소하지 않는다") {
                    reservation(reservationId)?.get("payment_cancelled_at") shouldNotBe null
                    fakePaymentClient.cancelledReservationIds.shouldBeEmpty()
                }
            }
        }

        given("결제 대기로 남은 예매가 있는 회차의 데이터를 지울 때") {
            val userId = fixture.createUser()
            val performanceId = fixture.enterPerformance(userId)
            fixture.holdSeats(userId, performanceId, listOf(1))
            val reservationId = startPending(performanceId)
            performanceWriteService.end(performanceId, PerformanceResult.ABANDONED)
            performanceWriteService.purge(performanceId)

            `when`("회차 데이터가 지워지면") {
                then("맞추지 않은 예매는 남긴다") {
                    reservation(reservationId)?.get("status") shouldBe "PENDING"
                }
            }

            `when`("대사 작업이 돌면") {
                paymentReconciliationService.reconcile()

                then("취소한 뒤, 회차가 이미 지워졌으므로 예매와 예매 좌석을 지운다") {
                    fakePaymentClient.cancelledReservationIds shouldBe listOf(reservationId)
                    reservation(reservationId) shouldBe null
                    jdbcTemplate.queryForObject("SELECT COUNT(*) FROM reservation_seats WHERE reservation_id = ?", Long::class.java, reservationId) shouldBe 0L
                }
            }
        }

        given("회차 데이터를 지울 때 결제 대기로 남긴 예매에, 그 뒤 늦게 온 결제 결과가 처리됐을 때") {
            val userId = fixture.createUser()
            val performanceId = fixture.enterPerformance(userId)
            fixture.holdSeats(userId, performanceId, listOf(1))
            val reservationId = startPending(performanceId)
            performanceWriteService.end(performanceId, PerformanceResult.ABANDONED)
            performanceWriteService.purge(performanceId)
            // 화면 흐름(ReservationFacade)이 늦게 결과를 받아 실패로 바꾸고 취소까지 마쳤다. 이제 대사 대상이 아니다.
            val pending = io.github.hyeon0208.firstcome.reservation.application.dto.PendingReservation(reservationId, performanceId, ParticipantNo.USER, 1, 0)
            reservationWriteService.failIfPending(pending, "LATE-APPROVAL", timedOut = false)
            reservationWriteService.markPaymentCancelled(reservationId)

            `when`("대사 작업이 돌면") {
                paymentReconciliationService.reconcile()

                then("다시 취소하지 않고, 회차가 없으므로 남은 예매와 예매 좌석을 지운다") {
                    fakePaymentClient.cancelledReservationIds.shouldBeEmpty()
                    reservation(reservationId) shouldBe null
                    jdbcTemplate.queryForObject("SELECT COUNT(*) FROM reservation_seats WHERE reservation_id = ?", Long::class.java, reservationId) shouldBe 0L
                }
            }
        }

        given("대사 작업 중 결제 취소가 실패할 때") {
            val userId = fixture.createUser()
            val performanceId = fixture.enterPerformance(userId)
            fixture.holdSeats(userId, performanceId, listOf(1))
            val reservationId = startPending(performanceId)
            performanceWriteService.end(performanceId, PerformanceResult.ABANDONED)
            fakePaymentClient.failsToCancel = true

            `when`("대사 작업이 돌면") {
                paymentReconciliationService.reconcile()

                then("예매를 결제 대기로 두어 다음 차례에 다시 시도한다") {
                    reservation(reservationId)?.get("status") shouldBe "PENDING"
                    reservation(reservationId)?.get("payment_cancelled_at") shouldBe null
                }
            }
        }
    }
}
