package io.github.hyeon0208.firstcome.performance.application.dto

// 좌석 상태. 화면은 선택 가능, 선택 불가, 내 선택 세 가지만 구분한다(판매됨과 남이 선점함을 구분하지 않는다).
// soldOut은 모든 좌석이 예매 완료일 때만 참이다. 선택 가능한 좌석이 없어도 누가 쥐고 있는 좌석이 있으면 거짓이다.
data class SeatStatusesResponse(
    val unavailableSeatIds: List<Long>,
    val mySeatIds: List<Long>,
    val soldOut: Boolean,
)
