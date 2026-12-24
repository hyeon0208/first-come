# Tasks

승인된 `product/PRODUCT.md`와 `PLAN.md`를 작업으로 나눈다. 스킬은 `SKILLS.md`에서 고른다. 절 제목과 `-> verify:` 같은 필드 이름은 `scripts/verify`가 읽으므로 영어로 둔다. In Progress에는 한 번에 하나만 두고, 있으면 Stop hook이 세션 종료 전에 `scripts/verify`를 돌린다.

## Planned

## In Progress

## Completed

- [x] T-014 [be·fe·docs] 낡은 문서, 볼 수 없는 문서 참조, 죽은 코드, 디자인 시스템 규칙 위반 정리(리팩터링, 스킬: pmx-run·be-feat·fe-feat) -> verify: `scripts/verify` VERIFIED, judge VERIFIED, PR CI verify 통과 -> commit: refactor: 컨벤션 정리
- [x] T-013 [be] 시작 전에 끝난 회차에도 가상 경쟁자가 들어오던 문제(버그, 스킬: pmx-run·be-feat) -> feature: competitor-start-guard -> verify: `scripts/verify` VERIFIED, judge VERIFIED, PR CI verify 통과 -> commit: fix(be): 시작 전에 끝난 회차에도 가상 경쟁자가 들어오던 문제
- [x] T-011 [be] 결제 확정과 진행 중 회차 조회가 겹치면 교착으로 409가 나던 문제(버그, 스킬: pmx-run·be-feat) -> feature: current-performance-deadlock -> verify: `scripts/verify` VERIFIED, judge VERIFIED, PR CI verify 통과 -> commit: fix(be): 진행 중 회차 조회와 회차 종료의 잠금 순서가 반대라 교착하던 문제
- [x] T-012 [be] 회차 좌석 1,008행이 INSERT 1,008문장으로 나가던 문제(버그, 스킬: pmx-run·be-feat) -> feature: seat-batch-insert -> verify: `scripts/verify` VERIFIED, judge VERIFIED, PR CI verify 통과 -> commit: perf(be): 회차 좌석 1,008행을 INSERT 한 문장으로 보내도록 수정
- [x] T-010 [fe] 결제 결과를 기다리는 동안 화면이 시간 종료로 잘못 알리는 문제(버그, 스킬: pmx-plan·pmx-run·fe-feat) -> feature: pay-result-wait -> verify: 최신 pmaster `scripts/verify --root` VERIFIED(커밋 없음) -> commit: fix(fe): 결제 중인 예매를 시간 종료로 잘못 알리던 문제
- [x] T-009 [be] 선점 기한 안에 시작한 결제의 처리 기한 분리(기능, 스킬: pmx-plan·pmx-run·be-feat) -> feature: payment-deadline -> verify: 최신 pmaster `scripts/verify --root` VERIFIED(커밋 없음) -> commit: feat(be): 결제 처리 기한을 선점 기한과 분리
- [x] T-001 [docs] 제품 정책 확정(기존 README·기획 문서에서 만든 초안) -> verify: 사람이 `product/PRODUCT.md` 승인 -> commit: feat: 제품 정책
- [x] T-002 [docs] 기존 코드를 가리키는 레퍼런스 확정 -> verify: 사람이 `docs/reference-code/` 승인, `npm run check:docs` -> commit: feat: 레퍼런스 코드
- [x] T-020 [be] 동시 연습 상한 테스트가 느린 환경에서 실패하던 문제(버그, 스킬: pmx-run·be-feat) -> feature: limit-test-lock-wait -> verify: 수용 기준 통과, PR CI `verify` 통과 -> commit: fix(be): 동시 연습 상한 테스트가 DB 잠금 대기 3초에 걸려 실패하던 문제
- [x] T-003 [docs] `PLAN.md` "Differences from pmaster"에서 고칠 항목 고르기 -> verify: 사람이 고른 항목을 `PLAN.md`에 표시 -> commit: 고른 항목마다 별도 커밋
- [x] T-019 [be] 백엔드 테스트가 고정 시간을 기다려 느리고 흔들리던 문제(버그, 스킬: pmx-run·be-feat) -> feature: competitor-stop-test-flaky -> verify: 수용 기준 통과, PR CI `verify` 통과 -> commit: fix(be): 백엔드 테스트가 고정 시간을 기다려 느리고 흔들리던 문제
- [x] T-004 [fe] 닉네임 안내 문구 테스트 flaky 수정(버그, 스킬: pmx-run·fe-feat) -> feature: nickname-hint-flaky -> verify: `scripts/verify` VERIFIED, judge VERIFIED -> commit: fix(fe): 닉네임 안내 문구 테스트가 낭독 영역 문구와 겹쳐 실패하던 문제
- [x] T-018 [fe] 홈에서 "처음부터 다시"가 실패해도 안내가 없던 문제(버그, 스킬: pmx-run·fe-feat) -> feature: home-restart-failure -> verify: 수용 기준 통과, PR CI `verify` 통과 -> commit: fix(fe): 홈에서 "처음부터 다시"가 실패해도 안내가 없던 문제
- [x] T-005 [fe] 대화상자 버튼을 기다리는 테스트 flaky 수정(버그, 스킬: pmx-run·fe-feat) -> feature: dialog-wait-flaky -> verify: `scripts/verify` VERIFIED, judge VERIFIED, PR CI verify 통과 -> commit: fix(fe): 대화상자 버튼을 역할 질의로 기다려 느린 환경에서 실패하던 테스트
- [x] T-017 [fe] 서버에 닿지 못하면 로그아웃된 것처럼 보이던 문제(버그, 스킬: pmx-run·fe-feat) -> feature: session-network-error -> verify: 수용 기준 통과, PR CI `verify` 통과 -> commit: fix(fe): 서버에 닿지 못하면 닉네임 입력 화면으로 보내던 문제
- [x] T-006 [fe] 결제 멱등 키 테스트가 느린 CI에서 5초를 넘기는 문제(버그, 스킬: pmx-run·fe-feat) -> feature: pay-test-timeout -> verify: `scripts/verify` VERIFIED, judge VERIFIED, PR CI verify 통과 -> commit: fix(fe): 결제 멱등 키 테스트가 역할 질의를 되풀이해 느린 CI에서 시간 초과되던 문제
- [x] T-016 [fe] 대기열에서 나가는 중에 좌석 화면으로 넘어가던 문제(버그, 스킬: pmx-run·fe-feat) -> feature: waiting-leave-enter -> verify: 수용 기준 통과, PR CI `verify` 통과 -> commit: fix(fe): 대기열에서 나가는 중에 좌석 화면으로 넘어가던 문제
- [x] T-007 [fe] '내 예매' 나가기 확인 테스트가 느린 CI에서 5초 한도에 가까운 문제(버그, 스킬: pmx-run·fe-feat) -> feature: my-bookings-test-timeout -> verify: `scripts/verify` VERIFIED, judge VERIFIED, PR CI verify 통과 -> commit: fix(fe): '내 예매' 나가기 확인 테스트가 화면 전체 역할 질의를 되풀이해 느린 CI에서 한도에 가깝던 문제
- [x] T-015 [docs] 백업 주기와 제품 목적 문장 정정, 쓰지 않는 검사 안내 제거 -> verify: `npm run check:docs`, 맥미니 crontab과 비교 -> commit: docs: 백업 주기와 제품 목적 문장 정정
