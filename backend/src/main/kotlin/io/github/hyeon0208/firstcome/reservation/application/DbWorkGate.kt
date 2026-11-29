package io.github.hyeon0208.firstcome.reservation.application

// DB를 쓰는 구간을 감싸는 문. 가상 경쟁자는 동시에 DB를 쓰는 수를 묶으려고 자기 문을 넘기고, 사용자 요청은 문 없이 지나간다.
// 결제 서버를 기다리는 동안에는 문을 지나지 않는다(그동안 DB 연결을 쓰지 않는다).
interface DbWorkGate {
    fun <T> pass(work: () -> T): T

    object Open : DbWorkGate {
        override fun <T> pass(work: () -> T): T = work()
    }
}
