package io.github.hyeon0208.firstcome.performance.application

import io.github.hyeon0208.firstcome.performance.Difficulty
import io.github.hyeon0208.firstcome.performance.application.dto.CreatePerformanceRequest
import io.github.hyeon0208.firstcome.performance.application.dto.PracticeQueueStatus

// 연습 시작 줄. 회차를 만들 때 이 모듈이 부르는 일만 모았다.
// 구현은 practicequeue 모듈에 있다. 그 모듈이 이 모듈(회차 수, 회차 만들기 잠금)을 참조하므로 이 모듈은 인터페이스만 둔다.
// 회차 만들기 잠금을 잡은 트랜잭션 안에서 부른다.
interface PracticeQueue {
    // 차례를 쥐고 있고 아직 끝나는 시각 전이면, 줄 설 때 고른 공연·난이도. 아니면 null
    fun heldTurn(userId: Long): CreatePerformanceRequest?

    // 차례를 쥔(끝나는 시각 전) 사람 수. 이 자리는 비어 있어도 다른 사람이 쓰지 못한다.
    fun turnHolderCount(): Int

    // 줄에서 기다리는 사람 수
    fun waitingCount(): Int

    // 줄 맨 뒤에 세운다. 이미 서 있으면(대기·차례) 그 자리 그대로 둔다.
    fun join(userId: Long, showId: Long, difficulty: Difficulty): PracticeQueueStatus

    // 사용자의 줄 행을 지운다(차례를 써서 회차를 만들었거나, 줄을 거치지 않고 회차를 만들었을 때).
    fun remove(userId: Long)
}
