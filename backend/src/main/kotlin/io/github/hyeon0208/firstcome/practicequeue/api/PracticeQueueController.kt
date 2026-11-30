package io.github.hyeon0208.firstcome.practicequeue.api

import io.github.hyeon0208.firstcome.performance.application.dto.PracticeQueueStatus
import io.github.hyeon0208.firstcome.practicequeue.application.PracticeQueueEvents
import io.github.hyeon0208.firstcome.practicequeue.application.PracticeQueueService
import io.github.hyeon0208.firstcome.support.web.CurrentUserId
import jakarta.servlet.http.HttpServletResponse
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.ResponseStatus
import org.springframework.web.bind.annotation.RestController
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter

@RestController
@RequestMapping("/api/v1/practice-queue")
class PracticeQueueController(
    private val practiceQueueService: PracticeQueueService,
    private val practiceQueueEvents: PracticeQueueEvents,
) : PracticeQueueApi {
    @GetMapping("/me")
    override fun getMyStatus(@CurrentUserId userId: Long): PracticeQueueStatus =
        practiceQueueService.getStatus(userId)

    // 프록시(nginx)가 응답을 모아 두지 않고 바로 흘려보내게 한다.
    @GetMapping("/events", produces = [MediaType.TEXT_EVENT_STREAM_VALUE])
    override fun events(@CurrentUserId userId: Long, response: HttpServletResponse): SseEmitter {
        response.setHeader("X-Accel-Buffering", "no")
        return practiceQueueEvents.connect(userId)
    }

    @DeleteMapping("/me")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    override fun leave(@CurrentUserId userId: Long) {
        practiceQueueService.leave(userId)
    }
}
