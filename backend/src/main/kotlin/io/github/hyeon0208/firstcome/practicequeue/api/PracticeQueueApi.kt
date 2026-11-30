package io.github.hyeon0208.firstcome.practicequeue.api

import io.github.hyeon0208.firstcome.performance.application.dto.PracticeQueueStatus
import io.swagger.v3.oas.annotations.Operation
import io.swagger.v3.oas.annotations.responses.ApiResponse
import io.swagger.v3.oas.annotations.tags.Tag

@Tag(name = "PracticeQueue", description = "연습 시작 줄(동시 연습 상한이 차면 서는 줄)")
interface PracticeQueueApi {
    @Operation(
        summary = "내 줄 상태",
        description = "대기(순서·앞 인원·예상 대기), 차례(끝나는 시각), 차례 놓침, 빠짐, 없음 중 하나. 이 조회가 살아 있다는 신호다. 90초 동안 조회가 없으면 줄에서 빠진다.",
    )
    @ApiResponse(responseCode = "200", description = "조회 성공")
    fun getMyStatus(userId: Long): PracticeQueueStatus

    @Operation(summary = "줄 나가기", description = "줄의 내 자리를 지운다. 줄에 없어도 204다.")
    @ApiResponse(responseCode = "204", description = "나감")
    fun leave(userId: Long)
}
