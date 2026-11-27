package io.github.hyeon0208.firstcome.performance.application.dto

// 회차 안 대기열에서의 내 상태. position이 0 이하가 되면 ENTERED로 바뀌고 좌석 선택 시간이 시작된다.
data class QueueResponse(
    val status: Status,
    // 나의 대기순서 = 줄 번호 − 지금까지 입장한 수. 입장했으면 0이다.
    val position: Long,
    // 지금 줄에 서 있는 전체 수(내 뒤 포함)
    val waitingCount: Long,
    // 줄에 선 순간의 대기순서. 진행 막대의 기준이다.
    val initialPosition: Long,
    // 몇 번째로 눌렀는가. 다시 줄을 서기 전에는 바뀌지 않는다.
    val lineNumber: Long,
    // 예매 오픈 뒤 몇 초에 눌렀는가
    val pressedSeconds: Double,
) {
    enum class Status {
        WAITING,
        ENTERED,
    }
}
