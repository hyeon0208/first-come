# progress: my-bookings-test-timeout

- 2026-12-05 시작: CI 스파이크(run 47363159682)에서 "내 예매" 나가기 확인 테스트 2.2~4.0초(한도 5초). 시험 대상은 사용자가 고름(fewer-interventions 단계 7, 개입 수에 넣지 않음)
- 2026-12-05 원인 측정(로컬 단계별): 화면 전체 getByRole 한 번 약 145ms, within(dialog) 1ms. 첫 테스트가 화면 전체 질의 3번, 둘째 테스트가 대화상자 버튼을 화면 전체 findByRole로 기다림
- 2026-12-05 approved: intent and acceptance (3 items) by 사용자
- 2026-12-05 approval: T-007 intent와 수용 기준 3개(사용자 "추천데로 진행한다")
- 2026-12-05 대화상자 버튼은 within(findOpenDialog), '내 예매'는 한 번만 찾음(로컬 1.0→0.71초, 0.67→0.56초) → NOT VERIFIED: red 검사에서 exit-confirm-tests-pass가 red 커밋 9dd1b17에서도 통과(기준 설계 실수, mistake m-mx97y1vgp02). 승인된 기준 변경이라 사람 결정 대기
- 2026-12-05 approval: 수용 기준 3번 exit-confirm-tests-pass 삭제(기준 2개, 사용자 "진행해" = 추천안). 계획 밖(원인: pmx-plan에 "새 항목은 모두 red 커밋에서 실패해야 한다"가 없어 통과 확인용 항목을 넣음). 그 테스트는 frontend-check가 돌림(F5 좁은 기준)
- 2026-12-05 같은 구현, 기준 2개 → VERIFIED (4 checks, 9 acceptance items, 2 red checks, tests 325 → 325, evidence .pmaster/evidence/my-bookings-test-timeout/20261204-165316)
- 2026-12-05 judge: VERIFIED (5e28537, base main 3c7cea5, verify 6 checks pass, tests 325 → 325, audit-run PASS 0, 새 문맥 subagent가 judge.md 절차로 실행)
- 2026-12-05 self-correct: skipped (pmx-correct not installed). pmx-plan 규칙 한 줄 패치는 사람 적용 대기(보호 경로)
- 2026-12-05 approval: main 반영(사용자 PR #10 merge, 28f0aba)
