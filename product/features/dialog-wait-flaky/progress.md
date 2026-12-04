# progress: dialog-wait-flaky

- 2026-12-04 시작: PR #4 CI verify에서 bookingShellFlow.test.tsx 매진 테스트 2개 실패(T-004 범위 밖). 사람이 별도 작업 T-005로 정함(human interventions: 1, T-004 progress에 기록)
- 2026-12-04 원인 측정(로컬, 커밋하지 않는 임시 설정 asyncUtilTimeout=100ms): 원래 두 파일은 5번 중 0번 통과(대화상자 5곳 실패), findOpenDialog로 고친 시안은 10번 중 10번 통과. 50ms에서는 고친 시안도 실패(대화상자 밖 findByRole, 범위 밖)
- 2026-12-04 approved: intent and acceptance (2 items) by 사용자
- 2026-12-04 approval: T-005 수용 기준 2개, 범위 대화상자 버튼 5곳, 브랜치는 T-004 위에 쌓기(PR #5 대상 feat/T-004)
- 2026-12-04 대화상자 버튼 5곳을 findOpenDialog로 기다리게 바꾸고 레퍼런스에 두 줄(T-005 대화상자, T-004 입력칸 안내) → (red) → VERIFIED (human interventions: 1, 수용 기준 승인)
- 2026-12-04 judge: VERIFIED (e5d2ae6, base main, verify 6 checks pass, tests 323 -> 325, audit-run PASS 0 findings)
- 2026-12-04 self-correct: nothing due
- 2026-12-04 PR #5(대상 feat/T-004) CI 4개 job pass(Verify 포함). main 반영은 사람이: #4 merge 뒤 #5 대상이 main으로 바뀌면 #5 merge
- 2026-12-04 main 반영: PR #4가 #5보다 먼저 merge돼 T-005가 main에 빠짐 → main 위에 다시 올린 feat/T-005-to-main으로 새 PR(human interventions: 1, 반영 순서 어긋남)
- 2026-12-04 approval: main 반영(사용자 merge: #4, #6)
