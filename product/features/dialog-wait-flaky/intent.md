# 대화상자 버튼을 기다리는 테스트 flaky 수정 (버그)

- 상태: 승인(2026-12-04)
- 날짜: 2026-12-04
- 종류: 버그(`acceptance.json`의 `"kind": "bug"`)

## 무엇

PR #4의 CI verify에서 `frontend/src/features/booking-shell/bookingShellFlow.test.tsx`의 "줄에 선 적이 없는 회차면 기록 줄을 넣지 않는다", "결과를 받지 못해도 매진 안내는 기록 줄 없이 뜬다"가 `Unable to find role="button" and name "결과 보기"`로 실패했다(attempt 1에서 2개, attempt 2에서 1개). 같은 PR의 frontend job, 로컬 verify, judge에서는 통과했다. 이 테스트들이 느린 환경에서도 같은 결과를 내도록 고친다. 테스트를 지우거나 skip하지 않는다.

## 원인 (확인함)

- 안내 대화상자(`NoticeDialog` → `@astryxdesign/core` `Dialog`)는 닫혀 있을 때도 내용이 문서에 있다. 매진 응답을 받아 상태가 바뀐 뒤에 다시 그려지면서 `showModal()`로 열린다.
- 테스트는 `findByRole('button', { name: '결과 보기' })`로 기다린다. 대화상자가 열리기 전에는 역할 질의가 실패하는데, 실패하는 질의 한 번이 이 화면에서 약 240ms(로컬) 동안 이벤트 루프를 막는다. 그 사이 대화상자를 여는 다시 그리기가 밀린다.
  - 로컬 측정: 싼 신호로 기다리면 대화상자가 그린 뒤 약 140ms에 열리고, `findByRole`로 기다리면 약 510ms에 열려 650ms에 찾는다.
- CI는 로컬보다 약 3배 느려서(같은 테스트가 612ms → 1,885~2,027ms) 기본 대기 1초를 넘긴다.
- 같은 모양(비동기로 열리는 대화상자의 버튼을 `findByRole`로 기다림)이 `frontend/src/pages/waitingPage.test.tsx`에 3곳 더 있다. 테스트 대기 예산을 100ms로 줄여(느린 환경 흉내) 돌리면 이 5곳이 매번 실패한다(5번 중 0번 통과).

## 고치는 방향

- 화면 코드는 그대로 둔다. 틀린 것은 테스트의 기다리는 방식이다.
- 테스트 도우미 `frontend/src/test/findOpenDialog.ts`: 열린 `<dialog>`가 생길 때까지 `querySelector`로 싸게 기다려 그 요소를 돌려준다.
- 5곳은 `within(await findOpenDialog()).getByRole('button', { name })`으로 바꾼다. 열린 대화상자 안에서 한 번만 역할을 확인하므로 "열렸는지 버튼이 보이는지로 확인"하는 뜻은 그대로다. 테스트 이름과 단언 수는 그대로다.
- 레퍼런스(`docs/reference-code/frontend/react-vite/[CONTEXT]_guidelines.md`) 테스트 줄에 이 방식을 한 줄 더한다.
- 로컬 측정(커밋하지 않는 임시 설정으로 대기 예산 100ms): 원래 테스트는 5번 중 0번, 고친 테스트는 10번 중 10번 통과했다. 진짜 증거는 PR의 CI verify다.

## 범위 밖

- 대화상자가 아닌 `findByRole` 대기(제목 '티켓 결제', 라디오 '카드', '다시 시도', '예매 종료하기' 등 10곳). 100ms 예산에서는 실패하지 않았다. 50ms 예산에서는 고친 뒤에도 실패가 남아, 더 느린 환경에서는 같은 위험이 남는다(남은 위험).
- 대기 예산(`asyncUtilTimeout`)을 늘리는 것: 원인을 가리고 여유만 늘린다.
- verify가 Gradle과 프론트 검사를 어떻게 돌리는지(보호 경로 `scripts/`).

## 열린 질문

- 없음.
