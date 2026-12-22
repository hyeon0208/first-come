# progress: competitor-stop-test-flaky

- 2026-12-22 approval: 고치는 것 by 사용자("고쳐"). 수용 기준은 PR에서 확인
- 2026-12-22 수용 기준 추가. 구현 전에는 앞의 grep에서 실패한다 (human interventions: 0, none)
- 2026-12-22 수정. 로컬에서 테스트 안 함(Docker 꺼 둠), PR CI로 확인
- 2026-12-22 사용자 교정: 실제로 기다리지 말고 Awaitility·CountDownLatch를 쓴다. 결정적이지 않은 테스트가 문제다. 범위를 백엔드 테스트 전체로 넓히고 수용 기준(아직 머지 전)의 verify도 바꿈. 로컬은 컴파일과 `HttpPaymentClientTest`만(Docker 꺼 둠), PR CI로 확인 (human interventions: 1, 테스트 방식 교정)
