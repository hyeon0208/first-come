package io.github.hyeon0208.firstcome.competitor.domain

import java.time.Duration

// 가상 경쟁자 한 명의 계획: 예매 오픈 뒤 언제 들어와서 몇 석을 노리는가, 끝까지 결제하는가.
// pickSeed는 그 경쟁자가 좌석을 고를 때 쓰는 난수 씨앗이다.
// quitStage가 있으면 결제 전에 그 단계에서 그만둔다. 들어올 때 한 번 정하고 바꾸지 않는다.
data class CompetitorPlan(
    val participantNo: Int,
    val arrivalOffset: Duration,
    val wantedSeats: Int,
    val pickSeed: Long,
    val quitStage: QuitStage?,
)
