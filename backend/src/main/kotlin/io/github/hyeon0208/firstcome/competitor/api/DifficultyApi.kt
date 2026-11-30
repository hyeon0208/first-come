package io.github.hyeon0208.firstcome.competitor.api

import io.github.hyeon0208.firstcome.competitor.application.dto.DifficultyResponse
import io.swagger.v3.oas.annotations.Operation
import io.swagger.v3.oas.annotations.responses.ApiResponse
import io.swagger.v3.oas.annotations.tags.Tag

@Tag(name = "Difficulty", description = "난이도(가상 경쟁자의 수와 속도)")
interface DifficultyApi {
    @Operation(
        summary = "난이도 목록",
        description = "난이도마다 가상 경쟁자 수, 들어오는 데 걸리는 시간, 회차 안 대기열 길이와 기다리는지 여부를 돌려준다.",
    )
    @ApiResponse(responseCode = "200", description = "조회 성공")
    fun getDifficulties(): List<DifficultyResponse>
}
