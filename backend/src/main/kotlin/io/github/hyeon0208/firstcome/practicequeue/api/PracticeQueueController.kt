package io.github.hyeon0208.firstcome.practicequeue.api

import io.github.hyeon0208.firstcome.performance.application.dto.PracticeQueueStatus
import io.github.hyeon0208.firstcome.practicequeue.application.PracticeQueueService
import io.github.hyeon0208.firstcome.support.web.CurrentUserId
import org.springframework.http.HttpStatus
import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.ResponseStatus
import org.springframework.web.bind.annotation.RestController

@RestController
@RequestMapping("/api/v1/practice-queue")
class PracticeQueueController(
    private val practiceQueueService: PracticeQueueService,
) : PracticeQueueApi {
    @GetMapping("/me")
    override fun getMyStatus(@CurrentUserId userId: Long): PracticeQueueStatus =
        practiceQueueService.getStatus(userId)

    @DeleteMapping("/me")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    override fun leave(@CurrentUserId userId: Long) {
        practiceQueueService.leave(userId)
    }
}
