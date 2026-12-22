# 백엔드 테스트가 고정 시간을 기다려 느리고 흔들리던 문제 (버그)

- 상태: PR에서 사용자가 확인
- 날짜: 2026-12-22
- 종류: 버그(`acceptance.json`의 `"kind": "bug"`)

## 무엇

`CompetitorTakesSeatTest`의 "DB에서 끝난 것을 보고 남은 가상 경쟁자가 더 들어오지 않는다"가 느린 환경에서 실패한다(2026-12-22 PR #13 CI, 로컬).

## 원인

1초마다 도는 종료 확인이 끝났으리라 보고 1.5초만 기다린다. 확인이 그보다 늦으면 아직 들어오는 중에 수를 센다(추정: 실패한 단언의 위치와 느린 실행 시간에서).

같은 방식(`Thread.sleep`)으로 기다리는 테스트가 더 있다: `CompetitorDbLimitTest`, `CompetitorQuitTest`, `SchedulerLockTest`, `HttpPaymentClientTest`. `PracticeQueueTest`는 걸린 시간이 2초보다 짧은지로 판정한다.

## 고치는 방향

실제 시간을 기다리지 않는다. 일어나기를 기다리는 곳은 Awaitility, 느린 상대를 흉내 내는 곳은 `CountDownLatch`를 쓴다. "더 일어나지 않는다"는 시간을 두고 보지 않고, 남은 예약 수처럼 바로 확인되는 상태로 본다.
