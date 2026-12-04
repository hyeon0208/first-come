# 프론트엔드 레퍼런스 (React · Vite · TypeScript)

- 기준 버전: React 19.2, Vite 8.2 (확인 2026-12-04, 출처 https://react.dev/versions, https://vite.dev/releases)

이 문서는 코드를 복사하지 않고 이 저장소의 기존 파일을 가리킨다. 규칙과 기존 코드가 다르면 기존 코드가 맞고 이 문서를 고친다. 버전은 `frontend/package.json`에 있고 `scripts/verify`의 `reference-versions`가 위 줄과 비교한다. UI 컴포넌트는 `frontend/AGENTS.md`의 Astryx 규칙을 따른다.

## 폴더

- `app/`(진입·라우터·테마), `pages/`(경로마다 한 화면, 기능을 조립), `features/<기능>/`(화면 조각과 그 로직), `shared/`(`api`·`ui`·`hooks`·`time`, 기능에 묶이지 않는 것), `test/`(테스트 도우미).
- 본보기: `frontend/src/app/AppRouter.tsx`, `frontend/src/pages/PayPage.tsx`
- 기능은 `index.ts`로 공개한 것만 밖에서 쓴다(페이지는 `../features/<기능>`에서 가져온다).
- 본보기: `frontend/src/features/payment/index.ts`

## 서버 호출

- 서버 호출은 `shared/api/client.ts`의 `request` 한 곳을 거치고, 엔드포인트 함수는 `endpoints.ts`, 응답 타입은 `types.ts`에 손으로 적는다(OpenAPI 생성 타입 없음). 오류 응답은 `ApiError(status, code)`, 응답 없음은 `NetworkError`.
- 본보기: `frontend/src/shared/api/client.ts`, `frontend/src/shared/api/endpoints.ts`, `frontend/src/shared/api/types.ts`
- 화면은 오류 코드를 화면 상태로 바꾸는 순수 함수를 두고 그것을 테스트한다.
- 본보기: `frontend/src/features/payment/payOutcome.ts`
- 화면 요청은 캐시하지 않는다(`cache: 'no-store'`, 루트 `CLAUDE.md` 2026-12-01 줄).
- 본보기: `frontend/src/shared/api/client.ts`

## 상태와 문구

- 비동기 읽기는 `useAsync`, 현재 시각은 `useNow`·서버 시각(`shared/time`)으로 얻는다. 사용자에게 보일 공통 문구는 `shared/messages.ts`.
- 본보기: `frontend/src/shared/hooks/useAsync.ts`, `frontend/src/shared/time/serverTime.ts`, `frontend/src/shared/messages.ts`

## 테스트

- vitest + Testing Library, 테스트 파일은 대상 옆 `<이름>.test.ts(x)`, `describe`·`it` 이름은 한국어 문장. 테마가 필요한 컴포넌트는 `renderWithTheme`로 그린다.
- 본보기: `frontend/src/features/payment/payOutcome.test.ts`, `frontend/src/features/booking-timer/CountdownTimer.test.tsx`, `frontend/src/test/renderWithTheme.tsx`
- 비동기로 열리는 대화상자 안의 버튼은 `findByRole`로 기다리지 않는다. `within(await findOpenDialog()).getByRole(...)`로 확인한다(`frontend/src/test/findOpenDialog.ts`). 열리기 전에 실패하는 역할 질의가 무거워 느린 CI에서 1초를 넘긴다.
- `waitFor` 안에서 `getByRole`을 되풀이하지 않는다. 같은 요소를 한 번 찾아 두고 그 요소로 누르고 기다린다(`frontend/src/features/booking-shell/bookingShellFlow.test.tsx`의 멱등 키 테스트). 큰 화면에서는 역할 질의 한 번이 100ms를 넘는다.
- 입력칸 안내 문구(`TextInput`의 `status`)는 낭독 영역(`aria-live`)에도 한 프레임 뒤에 쓰이므로 화면 전체 `getByText`로 찾지 않는다. `toHaveAccessibleDescription`으로 확인한다(`frontend/src/features/nickname/NicknameForm.test.tsx`).
- e2e는 Playwright `frontend/e2e/*.spec.ts`(compose로 앱을 띄운 뒤, 테스트 수 비교 밖).
- 본보기: `frontend/e2e/booking.spec.ts`
