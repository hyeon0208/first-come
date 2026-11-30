package io.github.hyeon0208.firstcome.practicequeue.application

import java.time.Duration
import org.springframework.boot.context.properties.ConfigurationProperties

// 연습 시작 줄 설정. 뜻과 값은 application.yml의 practice-queue 항목에 있다.
@ConfigurationProperties("practice-queue")
data class PracticeQueueProperties(
    val silentAfter: Duration,
    val turnDuration: Duration,
    val admitInterval: Duration,
    val admitEnabled: Boolean,
)
