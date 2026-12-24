package io.github.hyeon0208.firstcome.competitor.application

import java.util.concurrent.ScheduledThreadPoolExecutor
import org.springframework.test.util.ReflectionTestUtils

fun CompetitorRunner.pendingArrivalCount(): Int =
    (ReflectionTestUtils.getField(this, "scheduler") as ScheduledThreadPoolExecutor).queue.size
