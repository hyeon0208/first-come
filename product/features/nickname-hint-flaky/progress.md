# progress: nickname-hint-flaky

- 2026-12-04 approved: intent and acceptance (3 items) by 사용자
- 2026-12-04 approval: 수용 기준 3개(같은 질문에서 graphify-out/을 .git/info/exclude에 넣는 것도 승인받았으나 guard가 보호 경로로 막음 → 사람이 직접 처리해야 함)
- 2026-12-04 테스트가 낭독 영역(aria-live)에 문구가 나간 뒤 입력칸 설명으로 안내 문구를 확인 → INCONCLUSIVE(flaky) → VERIFIED (human interventions: 1, 수용 기준 승인)
- 2026-12-04 judge: VERIFIED (ac36211, base main, verify 6 checks pass, audit-run PASS 0 findings)
- 2026-12-04 self-correct: nothing due
- 2026-12-04 human intervention: graphify-out/을 사람이 .git/info/exclude에 넣음(계획 밖. 원인: 추적 안 된 graphify-out/ 때문에 land가 깨끗한 트리를 요구하는데, agent의 exclude 쓰기는 guard가 보호 경로로 막음)
- 2026-12-04 land: verify VERIFIED, audit-run PASS(0), main 그대로(mainAutoCommit false)
- 2026-12-04 approval: push·PR 열기(main 반영 단계에 딸림. main merge는 사람이 함)
- 2026-12-04 PR #4 CI verify: NOT VERIFIED. 실패는 이 변경 밖의 기존 테스트 bookingShellFlow.test.tsx "매진 안내의 기록 줄"(findByRole '결과 보기' 1초 초과, attempt 1에서 2개·attempt 2에서 1개). 같은 PR의 frontend job·로컬 verify·judge는 통과. (human interventions: 1, 처리 방향 결정: 별도 작업 T-005)
- 2026-12-04 approval: main 반영(사용자 merge: #4, #6)
