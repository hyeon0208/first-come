package io.github.hyeon0208.firstcome.competitor.application

import io.github.hyeon0208.firstcome.reservation.application.DbWorkGate
import java.util.concurrent.Semaphore
import org.springframework.stereotype.Component

// 서버 전체의 가상 경쟁자가 동시에 DB를 쓰는 수의 상한. 커넥션 풀보다 작게 잡아 사용자 요청이 쓸 연결을 남긴다.
// 허가는 DB를 쓰는 동안에만 쥔다. 쉬는 시간과 결제 서버를 기다리는 동안에는 쥐지 않는다.
@Component
class CompetitorDbGate(competitorProperties: CompetitorProperties) : DbWorkGate {
    private val permits = Semaphore(competitorProperties.maxConcurrentDbWork, true)

    override fun <T> pass(work: () -> T): T {
        permits.acquire()
        try {
            return work()
        } finally {
            permits.release()
        }
    }
}
