# progress: my-bookings-test-timeout

- 2026-12-05 시작: CI 스파이크(run 47363159682)에서 "내 예매" 나가기 확인 테스트 2.2~4.0초(한도 5초). 시험 대상은 사용자가 고름(fewer-interventions 단계 7, 개입 수에 넣지 않음)
- 2026-12-05 원인 측정(로컬 단계별): 화면 전체 getByRole 한 번 약 145ms, within(dialog) 1ms. 첫 테스트가 화면 전체 질의 3번, 둘째 테스트가 대화상자 버튼을 화면 전체 findByRole로 기다림
- 2026-12-05 approved: intent and acceptance (3 items) by 사용자
- 2026-12-05 approval: T-007 intent와 수용 기준 3개(사용자 "추천데로 진행한다")
