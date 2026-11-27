package io.github.hyeon0208.firstcome.performance.domain

import kotlin.math.exp
import kotlin.math.floor
import kotlin.random.Random

// 회차 안 대기열. 줄에 서는 것은 숫자뿐인 가상 대기자라 저장하지 않고 모두 계산한다.
// t는 예매 오픈 뒤 지난 초다. 회차의 씨앗과 시각만으로 구하므로 어느 서버가 답해도 같다.
// - 줄에 선 수 N(t) = L × (1 − e^(−t/τ)): 처음에 가장 많이 몰리고 점점 줄어든다.
// - 줄 번호 = 누른 순간의 N + 1. 바뀌지 않는다.
// - 입장한 수 A(t) = 입장 풀 P + 풀에서 빠진 수 D(t).
// - 대기순서 = 줄 번호 − A(t). 0 이하면 입장한다.
class QueueCurve(
    private val length: Int,
    private val tauSeconds: Double,
    private val drainRate: Int?,
    private val poolSize: Int,
    private val seed: Long,
) {
    fun joinedCount(t: Double): Long =
        floor(length * (1 - exp(-t.coerceAtLeast(0.0) / tauSeconds))).toLong()

    fun lineNumber(t: Double): Long =
        joinedCount(t) + 1

    fun admittedCount(t: Double): Long =
        poolSize + drainedCount(t)

    // 0 이하면 입장이다.
    fun position(lineNumber: Long, t: Double): Long =
        lineNumber - admittedCount(t)

    // 지금 줄에 서 있는 전체 수(내 뒤 포함).
    fun waitingCount(t: Double): Long =
        (joinedCount(t) - admittedCount(t)).coerceAtLeast(0)

    // 풀에서 빠진 수. 1초마다 빠지는 수 = 평균 속도 × 배수이고, 초 사이는 직선으로 잇는다.
    // 빠지는 속도가 없는 난이도(줄이 풀보다 짧다)는 0이다.
    private fun drainedCount(t: Double): Long {
        if (drainRate == null || t <= 0) {
            return 0
        }
        val wholeSeconds = floor(t).toInt()
        val multipliers = DrainPattern.multipliers(seed, wholeSeconds + 1)
        val drained = multipliers.take(wholeSeconds).sum() + multipliers[wholeSeconds] * (t - wholeSeconds)
        return floor(drainRate * drained).toLong()
    }
}

// 풀에서 빠지는 속도의 초별 배수. 평균은 1이지만 일정하지 않다: 2~5초 멈췄다가 한꺼번에 빠지는 구간이 섞인다.
// 같은 씨앗이면 같은 열이 나온다.
object DrainPattern {
    // 가상 경쟁자 계획이 쓰는 난수 열과 겹치지 않게 회차 씨앗에 섞는 값.
    private const val SEED_SALT = 0x51ED270B4F3A9C15L
    private const val NORMAL_MIN = 0.6
    private const val NORMAL_MAX = 1.4

    // 오픈 5초 뒤부터 누적이 평균의 0.67~2배 안에 있어야 한다. 같은 줄 번호의 입장 시각이 평균의 약 0.5~1.5배가 된다.
    private const val BOUND_FROM_SECOND = 5
    private const val LOWER_BOUND = 0.67
    private const val UPPER_BOUND = 2.0

    // 멈춘 초 수 → 그것을 갚는 배수. 묶음마다 평균이 1이다.
    private val REPAYMENTS = mapOf(
        2 to listOf(3.0),
        3 to listOf(3.0, 2.0),
        4 to listOf(3.0, 3.0),
        5 to listOf(3.0, 3.0, 2.0),
    )

    fun multipliers(seed: Long, seconds: Int): List<Double> {
        val random = Random(seed xor SEED_SALT)
        val result = ArrayList<Double>(seconds + 8)
        var sum = 0.0
        while (result.size < seconds) {
            val bundle = if (random.nextBoolean()) pauseBundle(random) else normalBundle(random)
            val accepted = if (fits(result, sum, bundle)) bundle else listOf(boundedNormal(random, result.size + 1, sum))
            result += accepted
            sum += accepted.sum()
        }
        return result
    }

    private fun normalBundle(random: Random): List<Double> =
        List(random.nextInt(1, 4)) { random.nextDouble(NORMAL_MIN, NORMAL_MAX) }

    private fun pauseBundle(random: Random): List<Double> {
        val pauseSeconds = random.nextInt(2, 6)
        val pause = List(pauseSeconds) { 0.0 }
        val repayment = REPAYMENTS.getValue(pauseSeconds)
        return if (random.nextBoolean()) pause + repayment else repayment + pause
    }

    // 멈춤이 앞 멈춤과 이어 붙거나, 붙였을 때 누적이 범위를 벗어나면 그 묶음은 쓰지 않는다.
    private fun fits(previous: List<Double>, previousSum: Double, bundle: List<Double>): Boolean {
        if (previous.lastOrNull() == 0.0 && bundle.first() == 0.0) {
            return false
        }
        var sum = previousSum
        bundle.forEachIndexed { index, multiplier ->
            sum += multiplier
            val second = previous.size + index + 1
            if (second >= BOUND_FROM_SECOND && (sum < LOWER_BOUND * second || sum > UPPER_BOUND * second)) {
                return false
            }
        }
        return true
    }

    // 묶음 대신 넣는 보통 1초. 이 1초로도 범위를 벗어나지 않게 맞춘다.
    private fun boundedNormal(random: Random, second: Int, previousSum: Double): Double {
        val multiplier = random.nextDouble(NORMAL_MIN, NORMAL_MAX)
        if (second < BOUND_FROM_SECOND) {
            return multiplier
        }
        return multiplier.coerceIn(LOWER_BOUND * second - previousSum, UPPER_BOUND * second - previousSum).coerceAtLeast(0.0)
    }
}
