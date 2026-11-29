package io.github.hyeon0208.firstcome.competitor.application

import com.zaxxer.hikari.HikariDataSource
import io.github.hyeon0208.firstcome.support.test.BaseSpringTest
import io.github.hyeon0208.firstcome.support.test.MySqlContainerConfiguration
import io.github.hyeon0208.firstcome.support.test.TestBeanConfiguration
import io.kotest.matchers.ints.shouldBeGreaterThan
import io.kotest.matchers.ints.shouldBeLessThanOrEqual
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import javax.sql.DataSource
import kotlin.concurrent.thread
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.context.annotation.Import
import org.springframework.test.context.ActiveProfiles

// 가상 경쟁자가 한꺼번에 몰려도 동시에 DB를 쓰는 수는 상한을 넘지 않는다. 결제 서버를 기다리는 동안에는 허가를 쥐지 않는다.
@SpringBootTest(
    properties = [
        "competitor.enabled=true",
        "competitor.max-concurrent-db-work=2",
        "booking.open-delay=0s",
        "competitor.press-interval-min=0ms",
        "competitor.press-interval-max=0ms",
        "competitor.checkout-delay-min=0ms",
        "competitor.checkout-delay-max=0ms",
        "competitor.difficulties.easy.count=80",
        "competitor.difficulties.easy.arrival-window=100ms",
        "competitor.difficulties.easy.quit-rate=0.0",
    ],
)
@ActiveProfiles("test")
@Import(TestBeanConfiguration::class, MySqlContainerConfiguration::class)
class CompetitorDbLimitTest : BaseSpringTest() {
    @Autowired
    private lateinit var dataSource: DataSource

    init {
        given("가상 경쟁자 80명이 0.1초 사이에 들어오고 동시 DB 작업 상한이 2인 회차에서") {
            val pool = dataSource.unwrap(HikariDataSource::class.java).hikariPoolMXBean
            val paying = AtomicInteger()
            val maxPaying = AtomicInteger()
            fakePaymentClient.beforeApprove = {
                maxPaying.accumulateAndGet(paying.incrementAndGet(), ::maxOf)
                Thread.sleep(1_000)
                paying.decrementAndGet()
            }
            val userId = fixture.createUser()

            `when`("가상 경쟁자들이 좌석을 잡고 결제까지 가는 동안") {
                val isSampling = AtomicBoolean(true)
                var maxActive = 0
                val sampler = thread {
                    while (isSampling.get()) {
                        maxActive = maxOf(maxActive, pool.activeConnections)
                        Thread.sleep(1)
                    }
                }
                fixture.createPerformance(userId)
                val deadline = System.currentTimeMillis() + 30_000
                while (fakePaymentClient.approvedRequests.size < 80 && System.currentTimeMillis() < deadline) Thread.sleep(50)
                isSampling.set(false)
                sampler.join()

                // 풀은 10개다. 상한이 없으면 10개가 모두 찬다.
                then("쓰는 중인 DB 연결은 상한 2에 회차를 만드는 연결 하나를 더한 3을 넘지 않는다") {
                    maxActive shouldBeLessThanOrEqual 3
                }
                then("결제 서버를 기다리는 가상 경쟁자는 상한보다 많다(기다리는 동안 허가를 쥐지 않는다)") {
                    maxPaying.get() shouldBeGreaterThan 2
                }
                then("모두 예매까지 간다") {
                    fakePaymentClient.approvedRequests.size shouldBeGreaterThan 79
                }
            }
        }
    }
}
