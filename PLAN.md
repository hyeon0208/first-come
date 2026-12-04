# Plan

first-come-practice의 기술·플랫폼 결정을 적는다. 제품 정책은 `product/PRODUCT.md`에 있다. 이미 있던 프로젝트에 pmaster를 연결했다(`scripts/pmx-init --adopt`). 기존 코드가 컨벤션의 기준이고, `docs/reference-code/`는 그 코드를 가리킨다.

## Stack

- 백엔드: spring-boot
- 프론트엔드: react-vite
- 디자인: none
- 인프라: none

## Checks

`scripts/verify`는 기본 백엔드·프론트 검사 대신 `workflow.config.json`의 `checks`를 돌린다(바뀐 경로가 `paths`에 걸릴 때, `--all`이면 전부).

- `gradle-test`: `cd . && ./gradlew test --no-daemon` (`backend/`, `payment-mock/`, `gradle/`, `build.gradle.kts`, `settings.gradle.kts`, `gradlew`, `gradlew.bat`)
- `frontend-check`: `cd frontend && npm run check` (`frontend/`)

## Local run

앱을 띄우는 명령. `verify`·`design-sync` 스킬은 이 절이 있으면 `scripts/dev-up` 대신 이 명령을 쓴다. 절 제목은 스킬이 찾으므로 영어로 둔다.

- `docker compose up -d --build` (확인 필요: README·CLAUDE.md의 실제 절차로 고친다)

## Differences from pmaster

pmaster 기준과 다른 점. 고칠 항목은 사람이 고르고, 고친 것은 연결과 별도 커밋으로 낸다. 고르지 않은 항목은 그대로 둔다.

- `CLAUDE.md`의 4줄이 `AGENTS.md`와 같다(연결 뒤 `@AGENTS.md`로 두 번 읽힘).
- 테스트 수 비교에 들어가지 않는 테스트 파일 2개(예: `frontend/e2e/booking.spec.ts`).
- 보호 경로가 되는 기존 파일 8개(agent가 고치지 못함): `.github/workflows/ci.yml`, `frontend/eslint.config.js`, `scripts/backup-db.sh`, `scripts/check-compose.sh`, `scripts/check-k8s-failover.sh`, `scripts/check-no-traces.sh`, `scripts/check-payment-timeout.sh`, `scripts/check-redis-down.sh`.
- 아키텍처 검사는 pmaster의 Konsist(`src/test/kotlin/**/architecture/`, 보호 경로) 대신 Spring Modulith `ModularityTest.kt`(모듈 경계·순환 의존)다. 이 파일은 보호 경로가 아니다(adopt 분석이 폴더 이름으로만 찾아 처음에 "없다"로 잘못 적었다, 2026-12-04 레퍼런스 작성 때 고침).
- 프론트 eslint 경계 규칙(`eslint.rules.*`)이 없다.
- API 계약 검사(`check:api`, OpenAPI → 프론트 타입)가 없다.
- 루트 `.dockerignore`가 `node_modules`·`.claude`·`.pmaster`를 막지 않아, 루트를 build context로 쓰면 함께 보내진다.
- 레퍼런스 차이(2026-12-04, `docs/reference-code/`): 백엔드는 계층 패키지 안에 `application/dto`를 두고, 읽기·쓰기 서비스를 나누며 외부 호출은 Facade가 트랜잭션 밖에서 묶는다. 엔티티 이름에 `Entity`를 붙인다. 테스트는 모두 실제 MySQL·Redis(Testcontainers)다(pmaster는 H2).
- 레퍼런스 차이: 프론트 API 타입은 OpenAPI에서 생성하지 않고 `shared/api/types.ts`에 손으로 적는다(pmaster는 `openapi.json` → `schema.d.ts`, `check:api`). 백엔드 응답이 바뀌면 타입이 어긋나도 검사가 잡지 못한다.

- 2026-12-04 사용자 결정: 위 항목 중 지금 고칠 것은 없다(모두 그대로 두고 기록으로 남김).

## Workflow

- 브랜치 전략: `main`(`workflow.config.json`, `docs/configuration.md` 참고).
- 문서 언어: `ko`.
