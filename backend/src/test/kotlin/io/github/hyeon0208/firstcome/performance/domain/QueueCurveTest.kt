package io.github.hyeon0208.firstcome.performance.domain

import io.kotest.core.spec.style.BehaviorSpec
import io.kotest.matchers.doubles.shouldBeBetween
import io.kotest.matchers.longs.shouldBeBetween
import io.kotest.matchers.longs.shouldBeLessThanOrEqual
import io.kotest.matchers.shouldBe
import io.kotest.matchers.shouldNotBe

// 회차 안 대기열의 숫자. 기대값은 load-improvement design 5장 "반응 시간별 줄 번호와 입장" 표와 "불규칙하게 줄어드는 모양" 조건 1~5다.
class QueueCurveTest : BehaviorSpec({
    fun hard(seed: Long = 1) = QueueCurve(length = 300_000, tauSeconds = 10.0, drainRate = 3_000, poolSize = 1_000, seed = seed)
    fun normal(seed: Long = 1) = QueueCurve(length = 30_000, tauSeconds = 30.0, drainRate = 100, poolSize = 1_000, seed = seed)
    fun easy() = QueueCurve(length = 200, tauSeconds = 100.0, drainRate = null, poolSize = 1_000, seed = 1)

    // 표의 "약 N번"과 2% 안에서 같은가.
    infix fun Long.shouldBeAbout(expected: Long) = this.shouldBeBetween(expected * 98 / 100, expected * 102 / 100)

    given("어려움(줄 30만 명, 몰리는 시간 10초)에서") {
        `when`("예매하기를 누른 시각마다 줄 번호를 구하면") {
            then("빨리 누를수록 앞 번호이고, 5초를 넘기면 10만 번대다") {
                hard().lineNumber(0.03) shouldBeLessThanOrEqual 1_000
                hard().lineNumber(0.1) shouldBeAbout 3_000
                hard().lineNumber(0.2) shouldBeAbout 5_900
                hard().lineNumber(0.5) shouldBeAbout 14_600
                hard().lineNumber(1.0) shouldBeAbout 28_500
                hard().lineNumber(2.0) shouldBeAbout 54_400
                hard().lineNumber(3.0) shouldBeAbout 77_800
                hard().lineNumber(5.0) shouldBeAbout 118_000
                hard().lineNumber(10.0) shouldBeAbout 190_000
            }
        }

        `when`("0.03초에 누르면(줄 번호가 입장 풀 1,000명 안)") {
            val curve = hard()
            then("대기순서가 0 이하라 바로 입장한다") {
                curve.position(curve.lineNumber(0.03), 0.03) shouldBeLessThanOrEqual 0
            }
        }

        `when`("0.5초에 누르면") {
            val curve = hard()
            val lineNumber = curve.lineNumber(0.5)

            then("첫 대기순서는 줄 번호에서 입장 풀과 그때까지 빠진 수(0.5초 동안 0~4,500명)를 뺀 값이다") {
                curve.position(lineNumber, 0.5).shouldBeBetween(9_100, 13_700)
            }
        }

        `when`("5초에 눌러 줄 번호 약 11만 8천 번을 받으면") {
            val lineNumber = hard().lineNumber(5.0)

            then("씨앗 500개에서 입장 시각은 평균(약 39초)의 0.5~1.5배 안이다(20~59초)") {
                (1L..500L).forEach { seed ->
                    val seeded = hard(seed)
                    val enteredAt = (10..200).map { it / 2.0 }.first { seeded.position(lineNumber, it) <= 0 }
                    enteredAt.shouldBeBetween(20.0, 59.0, 0.0)
                }
            }
        }

        `when`("5초에 누르고 기다리면") {
            val curve = hard(seed = 7)
            val lineNumber = curve.lineNumber(5.0)
            val positions = (50..700).map { curve.position(lineNumber, it / 10.0) }

            then("대기순서는 멈추거나 줄어들 뿐 늘지 않고, 끝내 0 이하가 된다") {
                positions.zipWithNext().all { (before, after) -> after <= before } shouldBe true
                positions.last() shouldBeLessThanOrEqual 0
            }
            then("현재 대기인원은 내 뒤까지 센 수라 대기순서보다 크다") {
                (curve.waitingCount(6.0) > curve.position(lineNumber, 6.0)) shouldBe true
            }
        }
    }

    given("보통(줄 3만 명, 몰리는 시간 30초)에서") {
        `when`("예매하기를 누른 시각마다 줄 번호를 구하면") {
            then("1초 안이면 입장 풀 안이고, 늦을수록 뒤 번호다") {
                normal().lineNumber(1.0) shouldBeLessThanOrEqual 1_000
                normal().lineNumber(2.0) shouldBeAbout 1_900
                normal().lineNumber(3.0) shouldBeAbout 2_900
                normal().lineNumber(5.0) shouldBeAbout 4_600
                normal().lineNumber(10.0) shouldBeAbout 8_500
                normal().lineNumber(20.0) shouldBeAbout 14_600
                normal().lineNumber(30.0) shouldBeAbout 19_000
            }
        }
    }

    given("쉬움(줄 200명, 입장 풀 1,000명)에서") {
        `when`("언제 누르든") {
            then("줄이 풀보다 짧아 바로 입장한다") {
                listOf(0.0, 5.0, 60.0, 600.0).forEach { t ->
                    easy().position(easy().lineNumber(t), t) shouldBeLessThanOrEqual 0
                }
            }
        }
    }

    given("풀에서 빠지는 속도의 초별 배수 600초를 씨앗 300개로 만들면") {
        val patterns = (1L..300L).map { DrainPattern.multipliers(it, 600) }

        `when`("배수를 보면") {
            then("0~3 사이이고 평균은 1 안팎이다") {
                patterns.forEach { pattern ->
                    pattern.all { it in 0.0..3.0 } shouldBe true
                    pattern.take(600).average().shouldBeBetween(0.9, 1.1, 0.0)
                }
            }
            then("멈춤(배수 0)은 2~5초 이어지고, 멈춤이 섞여 있다") {
                patterns.forEach { pattern ->
                    val pauses = pauseLengths(pattern.take(600))
                    (pauses.isNotEmpty()) shouldBe true
                    pauses.all { it in 2..5 } shouldBe true
                }
            }
            then("오픈 5초 뒤부터 누적이 평균의 0.67~2배 안에 있다") {
                patterns.forEach { pattern ->
                    var sum = 0.0
                    pattern.take(600).forEachIndexed { index, multiplier ->
                        sum += multiplier
                        val second = index + 1
                        if (second >= 5) sum.shouldBeBetween(0.67 * second - 1e-9, 2.0 * second + 1e-9, 0.0)
                    }
                }
            }
        }

        `when`("같은 씨앗으로 다시 만들면") {
            then("같은 열이 나오고, 길이를 늘려도 앞부분은 같다. 다른 씨앗이면 다르다") {
                DrainPattern.multipliers(1, 600) shouldBe patterns[0]
                DrainPattern.multipliers(1, 900).take(600) shouldBe patterns[0].take(600)
                patterns[1].take(600) shouldNotBe patterns[0].take(600)
            }
        }
    }
})

// 끝에 걸친 멈춤은 잘렸을 수 있어 세지 않는다.
private fun pauseLengths(pattern: List<Double>): List<Int> {
    val lengths = mutableListOf<Int>()
    var run = 0
    pattern.forEach { multiplier ->
        if (multiplier == 0.0) {
            run++
        } else {
            if (run > 0) lengths += run
            run = 0
        }
    }
    return lengths
}
