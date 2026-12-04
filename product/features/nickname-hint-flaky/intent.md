# 닉네임 안내 문구 테스트 flaky 수정 (버그)

- 상태: 승인(2026-12-04)
- 날짜: 2026-12-04
- 종류: 버그(`acceptance.json`의 `"kind": "bug"`)

## 무엇

`frontend/src/features/nickname/NicknameForm.test.tsx`의 "비어 있으면 시작하기가 꺼져 있고, 1자를 넣으면 안내 문구가 보인다"가 가끔 `TestingLibraryElementError: Found multiple elements with the text: 닉네임은 2~12자로 입력해 주세요.`로 실패한다(2026-12-04 verify 4번 중 1번, flaky → INCONCLUSIVE). 이 테스트가 늘 같은 결과를 내도록 고친다. 테스트를 지우거나 skip하지 않는다.

## 원인 (확인함)

- 닉네임 입력칸(`@astryxdesign/core` `TextInput` → `Field` → `FieldStatus`)은 안내 문구를 입력칸 아래에 그리고, 같은 문구를 화면 낭독기용 숨은 영역(`document.body`에 붙는 `aria-live="assertive"` `role="alert"` div)에도 쓴다(`useFieldStatusAnnouncement` → `useAnnounce`).
- 낭독 영역에는 `requestAnimationFrame` 한 프레임 뒤에 문구가 들어가고 2초 뒤 지워진다.
- 테스트는 입력 직후 `screen.getByText(문구)`로 화면 전체에서 문구를 하나만 찾는다. 단언이 그 프레임 전에 돌면 하나(통과), 뒤에 돌면 둘(실패)이다. verify처럼 Gradle 테스트와 함께 돌아 느려지면 프레임이 먼저 와서 실패한다. vitest만 따로 돌리면 빨라서 통과한다.
- 재현: 입력 뒤 낭독 영역에 문구가 들어올 때까지 기다리면 매번 같은 오류로 실패한다(임시 테스트로 확인).

## 고치는 방향

- 화면 코드(`NicknameForm.tsx`)와 낭독 동작은 그대로 둔다. 낭독은 접근성 동작이라 맞다. 틀린 것은 테스트의 모호한 질의다.
- 테스트는 낭독 영역에 문구가 나갈 때까지 기다린 뒤(가장 나쁜 타이밍을 늘 재현, 낭독이 되는지도 함께 확인) 안내 문구를 "닉네임 입력칸에 딸린 설명"(`aria-describedby`, `toHaveAccessibleDescription`)으로 확인한다. 테스트 이름은 그대로 둔다.

## 범위 밖

- 디자인 라이브러리 수정, 화면 동작 변경.
- 다른 테스트: `practiceStart.test.tsx`의 `InProgressBanner` 문구는 Banner가 기본으로 낭독하지 않아(`role="alert"` 없음) 같은 위험이 없다. 그 밖에 낭독하는 컴포넌트(Toast 등)를 쓰는 테스트는 이번에 찾지 않았다.

## 열린 질문

- 없음.
