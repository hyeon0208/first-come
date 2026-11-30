package io.github.hyeon0208.firstcome.performance.api

import io.github.hyeon0208.firstcome.performance.application.PerformanceWriteService
import io.github.hyeon0208.firstcome.performance.application.dto.CreatePerformanceRequest
import io.github.hyeon0208.firstcome.performance.application.dto.PerformanceResponse
import io.github.hyeon0208.firstcome.performance.application.dto.StartPracticeResult
import io.github.hyeon0208.firstcome.support.web.CurrentUserId
import org.springframework.http.HttpStatus
import org.springframework.http.ResponseEntity
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.ResponseStatus
import org.springframework.web.bind.annotation.RestController

@RestController
@RequestMapping("/api/v1/performances")
class PerformanceController(
    private val performanceWriteService: PerformanceWriteService,
) : PerformanceApi {
    @PostMapping
    override fun startPractice(@CurrentUserId userId: Long, @RequestBody request: CreatePerformanceRequest): ResponseEntity<Any> =
        when (val result = performanceWriteService.startPractice(userId, request)) {
            is StartPracticeResult.Created -> ResponseEntity.status(HttpStatus.CREATED).body(result.performance)
            is StartPracticeResult.Queued -> ResponseEntity.status(HttpStatus.ACCEPTED).body(result.queue)
        }

    @GetMapping("/current")
    override fun getCurrentPerformance(@CurrentUserId userId: Long): ResponseEntity<PerformanceResponse> =
        performanceWriteService.findCurrentPerformance(userId)?.let { ResponseEntity.ok(it) } ?: ResponseEntity.noContent().build()

    @PostMapping("/current/abandon")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    override fun abandonCurrentPerformance(@CurrentUserId userId: Long) {
        performanceWriteService.abandon(userId)
    }
}
