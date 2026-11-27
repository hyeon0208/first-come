package io.github.hyeon0208.firstcome.competitor.domain

// 결제 전에 그만두는 가상 경쟁자가 멈추는 단계. 그 단계에 들어가면 다음으로 넘어가지 않고 머물다 좌석을 놓고 떠난다.
enum class QuitStage {
    // 좌석을 가선점하고 선택 완료를 누르지 않는다
    AFTER_PRESELECT,

    // 선점한 뒤 가격 선택·예매 정보 입력에서 멈춘다
    AFTER_HOLD,

    // 결제 화면까지 가서 결제를 누르지 않는다
    BEFORE_PAYMENT,
}
