package io.github.hyeon0208.firstcome.reservation.application

import io.github.hyeon0208.firstcome.performance.PerformanceResult
import io.github.hyeon0208.firstcome.performance.application.BookingFacade
import io.github.hyeon0208.firstcome.performance.application.PerformanceWriteService
import io.github.hyeon0208.firstcome.performance.domain.PerformanceErrorCode
import io.github.hyeon0208.firstcome.reservation.domain.ReservationErrorCode
import io.github.hyeon0208.firstcome.reservation.domain.ReservationStatus
import io.github.hyeon0208.firstcome.reservation.infrastructure.JpaReservationRepository
import io.github.hyeon0208.firstcome.support.error.BusinessException
import io.github.hyeon0208.firstcome.support.error.ErrorCode
import io.github.hyeon0208.firstcome.support.test.BaseServiceTest
import io.kotest.assertions.throwables.shouldThrow
import io.kotest.matchers.shouldBe
import java.time.Duration
import java.time.LocalDateTime
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.jdbc.core.JdbcTemplate

// 결제 처리 기한을 선점 기한과 나눠도 그대로 지켜야 하는 규칙: 새 결제는 선점 기한 안에만 시작하고,
// 공연 시작·회차 종료는 확정할 때 다시 확인하며, 결과 불명과 취소 실패는 결제 대사가 맞춘다.
class PaymentDeadlineRegressionTest : BaseServiceTest() {
    @Autowired
    private lateinit var reservationRepository: JpaReservationRepository

    @Autowired
    private lateinit var reservationFacade: ReservationFacade

    @Autowired
    private lateinit var paymentReconciliationService: PaymentReconciliationService

    @Autowired
    private lateinit var performanceWriteService: PerformanceWriteService

    @Autowired
    private lateinit var bookingFacade: BookingFacade

    @Autowired
    private lateinit var jdbcTemplate: JdbcTemplate

    private fun errorCodeOf(block: () -> Unit): ErrorCode = shouldThrow<BusinessException>(block).errorCode

    init {
        given("사용자의 예매 가능 시간이 1초 전에 끝났을 때") {
            val userId = fixture.createUser()
            val performanceId = fixture.enterPerformance(userId)
            fixture.holdSeats(userId, performanceId, listOf(1, 2))
            testClock.advance(Duration.ofMinutes(7).plusSeconds(1))

            `when`("새로 결제를 요청하면") {
                val errorCode = errorCodeOf { fixture.reserve(userId, performanceId, "key-1") }

                then("결제 처리 기한 전이어도 결제를 부르지 않고 거절한다") {
                    errorCode shouldBe PerformanceErrorCode.TIME_OVER
                    fakePaymentClient.approvedRequests.size shouldBe 0
                }
            }
        }

        given("다른 참가자의 예매 가능 시간이 1초 전에 끝났을 때") {
            val userId = fixture.createUser()
            val performanceId = fixture.enterPerformance(userId)
            fixture.holdSeatsAs(performanceId, 1, listOf(1, 2))
            testClock.advance(Duration.ofMinutes(7).plusSeconds(1))

            `when`("새로 결제를 요청하면") {
                val errorCode = errorCodeOf { reservationFacade.reserve(performanceId, 1, "competitor-1") }

                then("결제를 부르지 않고 HOLD_EXPIRED로 거절한다") {
                    errorCode shouldBe ReservationErrorCode.HOLD_EXPIRED
                    fakePaymentClient.approvedRequests.size shouldBe 0
                }
            }
        }

        given("예매 가능 시간을 넘겨 결제하는 동안 공연이 시작될 때") {
            val userId = fixture.createUser()
            val performanceId = fixture.enterPerformance(userId)
            fixture.holdSeats(userId, performanceId, listOf(1, 2))
            jdbcTemplate.update("UPDATE performances SET start_at = ? WHERE id = ?", LocalDateTime.now(testClock).plusMinutes(7), performanceId)
            fakePaymentClient.beforeApprove = { testClock.advance(Duration.ofMinutes(7).plusSeconds(1)) }

            `when`("결제를 요청하면") {
                val errorCode = errorCodeOf { fixture.reserve(userId, performanceId, "key-1") }

                then("결제 처리 기한 안이어도 확정하지 않고 결제를 취소한다") {
                    errorCode shouldBe ReservationErrorCode.BOOKING_TIME_EXPIRED
                    val reservation = reservationRepository.findAll().single()
                    reservation.status shouldBe ReservationStatus.FAILED
                    fakePaymentClient.cancelledReservationIds shouldBe listOf(reservation.id)
                }
            }
        }

        given("예매 가능 시간을 넘겨 결제하는 동안 회차가 끝날 때") {
            val userId = fixture.createUser()
            val performanceId = fixture.enterPerformance(userId)
            fixture.holdSeats(userId, performanceId, listOf(1, 2))
            fakePaymentClient.beforeApprove = {
                testClock.advance(Duration.ofMinutes(7).plusSeconds(1))
                performanceWriteService.end(performanceId, PerformanceResult.ABANDONED)
            }

            `when`("결제를 요청하면") {
                errorCodeOf { fixture.reserve(userId, performanceId, "key-1") }

                then("확정하지 않고 결제를 취소하며 회차 결과는 중단 그대로다") {
                    val reservation = reservationRepository.findAll().single()
                    reservation.status shouldBe ReservationStatus.FAILED
                    fakePaymentClient.cancelledReservationIds shouldBe listOf(reservation.id)
                    fixture.recordResults(userId) shouldBe listOf("ABANDONED")
                }
            }
        }

        given("예매 가능 시간을 넘겨 결제가 거절될 때") {
            val userId = fixture.createUser()
            val performanceId = fixture.enterPerformance(userId)
            fixture.holdSeats(userId, performanceId, listOf(1, 2))
            fakePaymentClient.declinesPayment = true
            fakePaymentClient.beforeApprove = { testClock.advance(Duration.ofMinutes(7).plusSeconds(1)) }

            `when`("거절된 뒤 새 멱등 키로 다시 결제하면") {
                val first = errorCodeOf { fixture.reserve(userId, performanceId, "key-1") }
                fakePaymentClient.declinesPayment = false
                val retry = errorCodeOf { fixture.reserve(userId, performanceId, "key-2") }

                then("선점 기한이 되살아나지 않아 결제를 부르지 않고 거절한다") {
                    first shouldBe ReservationErrorCode.PAYMENT_DECLINED
                    retry shouldBe PerformanceErrorCode.TIME_OVER
                    fakePaymentClient.approvedRequests.size shouldBe 0
                }
            }
        }

        given("예매 가능 시간을 넘겨 결제했는데 승인 결과를 받지 못했을 때") {
            val userId = fixture.createUser()
            val performanceId = fixture.enterPerformance(userId)
            fixture.holdSeats(userId, performanceId, listOf(1, 2))
            fakePaymentClient.losesResponse = true
            fakePaymentClient.beforeApprove = { testClock.advance(Duration.ofMinutes(7).plusSeconds(1)) }

            `when`("새 멱등 키로 다시 결제하면") {
                val first = errorCodeOf { fixture.reserve(userId, performanceId, "key-1") }
                val retry = errorCodeOf { fixture.reserve(userId, performanceId, "key-2") }

                then("첫 결제를 취소하고, 다시 결제를 부르지 않고 거절한다") {
                    first shouldBe ReservationErrorCode.PAYMENT_UNAVAILABLE
                    retry shouldBe PerformanceErrorCode.TIME_OVER
                    fakePaymentClient.approvedRequests.size shouldBe 1
                    fakePaymentClient.cancelledReservationIds shouldBe listOf(reservationRepository.findAll().single().id)
                }
            }
        }

        given("예매 가능 시간을 넘겨 결제했는데 승인 결과도 받지 못하고 취소도 실패했을 때") {
            val userId = fixture.createUser()
            val performanceId = fixture.enterPerformance(userId)
            fixture.holdSeats(userId, performanceId, listOf(1, 2))
            fakePaymentClient.losesResponse = true
            fakePaymentClient.failsToCancel = true
            fakePaymentClient.beforeApprove = { testClock.advance(Duration.ofMinutes(7).plusSeconds(1)) }
            errorCodeOf { fixture.reserve(userId, performanceId, "key-1") }
            fakePaymentClient.failsToCancel = false

            `when`("결제 처리 기한 전에 결제 대사가 돌면") {
                paymentReconciliationService.reconcile()

                then("결제가 진행 중일 수 있어 건드리지 않는다") {
                    reservationRepository.findAll().single().status shouldBe ReservationStatus.PENDING
                    fakePaymentClient.cancelledReservationIds shouldBe emptyList()
                }
            }

            `when`("결제 처리 기한이 지나 회차가 끝난 뒤 결제 대사가 돌면") {
                testClock.advance(Duration.ofMinutes(1))
                val errorCode = errorCodeOf { bookingFacade.getState(userId, performanceId) }
                paymentReconciliationService.reconcile()

                then("결제를 취소하고 예매를 실패로 맞춘다") {
                    errorCode shouldBe PerformanceErrorCode.TIME_OVER
                    val reservation = reservationRepository.findAll().single()
                    reservation.status shouldBe ReservationStatus.FAILED
                    fakePaymentClient.cancelledReservationIds shouldBe listOf(reservation.id)
                }
            }
        }

        given("승인이 결제 처리 기한을 넘겨 왔는데 취소도 실패했을 때") {
            val userId = fixture.createUser()
            val performanceId = fixture.enterPerformance(userId)
            fixture.holdSeats(userId, performanceId, listOf(1, 2))
            fakePaymentClient.beforeApprove = { testClock.advance(Duration.ofMinutes(8).plusSeconds(1)) }
            fakePaymentClient.failsToCancel = true
            errorCodeOf { fixture.reserve(userId, performanceId, "key-1") }
            fakePaymentClient.failsToCancel = false

            `when`("결제 대사가 돌면") {
                paymentReconciliationService.reconcile()

                then("남은 승인을 취소하고 취소 시각을 남긴다") {
                    val reservation = reservationRepository.findAll().single()
                    fakePaymentClient.cancelledReservationIds shouldBe listOf(reservation.id)
                    (reservation.paymentCancelledAt != null) shouldBe true
                }
            }
        }

        given("선점 1분 뒤 결제가 거절됐고, 새 멱등 키로 다시 한 결제의 승인은 첫 선점의 결제 처리 기한을 1초 넘겨 올 때") {
            val userId = fixture.createUser()
            val performanceId = fixture.enterPerformance(userId)
            fixture.holdSeats(userId, performanceId, listOf(1, 2))
            testClock.advance(Duration.ofMinutes(1))
            fakePaymentClient.declinesPayment = true
            errorCodeOf { fixture.reserve(userId, performanceId, "key-1") }
            fakePaymentClient.declinesPayment = false
            fakePaymentClient.beforeApprove = { testClock.advance(Duration.ofMinutes(7).plusSeconds(1)) }

            `when`("다시 결제하면") {
                val errorCode = errorCodeOf { fixture.reserve(userId, performanceId, "key-2") }

                then("재시도로 기한이 늘지 않아 확정하지 않고 결제를 취소한다") {
                    errorCode shouldBe ReservationErrorCode.BOOKING_TIME_EXPIRED
                    fakePaymentClient.approvedRequests.size shouldBe 1
                    fakePaymentClient.cancelledReservationIds shouldBe fakePaymentClient.approvedRequests.map { it.reservationId }
                }
            }
        }

        given("다른 참가자가 기한 안에 시작한 결제의 승인이 예매 가능 시간을 1초 넘겨 올 때") {
            val userId = fixture.createUser()
            val performanceId = fixture.enterPerformance(userId)
            fixture.holdSeatsAs(performanceId, 1, listOf(1, 2))
            fakePaymentClient.beforeApprove = { testClock.advance(Duration.ofMinutes(7).plusSeconds(1)) }

            `when`("그 참가자가 결제하면") {
                val response = reservationFacade.reserve(performanceId, 1, "competitor-1")

                then("사용자와 같은 규칙으로 확정된다") {
                    response.status shouldBe ReservationStatus.CONFIRMED
                    fakePaymentClient.cancelledReservationIds shouldBe emptyList()
                }
            }
        }
    }
}
