package io.github.hyeon0208.firstcome.support.test

import org.springframework.boot.test.context.TestConfiguration
import org.springframework.boot.testcontainers.service.connection.ServiceConnection
import org.springframework.context.annotation.Bean
import org.testcontainers.containers.GenericContainer
import org.testcontainers.utility.DockerImageName

// 연습 시작 줄의 Redis 구현을 검사할 때만 붙인다(practice-queue.store=redis).
@TestConfiguration(proxyBeanMethods = false)
class RedisContainerConfiguration {
    @Bean
    @ServiceConnection(name = "redis")
    fun redisContainer(): GenericContainer<*> =
        GenericContainer(DockerImageName.parse("redis:7.4")).withExposedPorts(6379)
}
