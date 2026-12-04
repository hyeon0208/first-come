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

- 띄우기: `scripts/check-compose.sh`. `docker compose up -d --build` 뒤 백엔드 헬스(`/actuator/health` UP)까지 기다리고 네 서비스(화면 :3000, 서버 :8080, 모의 결제 :8081, MySQL :3306)를 확인한다. `docker compose up --wait`만으로는 헬스를 기다리지 않아 바로 돌린 e2e가 502로 실패한다.
- e2e: `npm --prefix frontend run e2e`(띄운 뒤). `e2e/practice-line.spec.ts`는 상한 1과 빈 DB가 필요해 따로 돌린다: `docker compose down -v && BOOKING_MAX_ACTIVE_PERFORMANCES=1 scripts/check-compose.sh` → `cd frontend && npx --no-install playwright test e2e/practice-line.spec.ts` → `scripts/check-compose.sh`(기본 상한 5로 되돌림).
- 스키마(`V1__init.sql`)를 고친 뒤: `docker compose down -v` 후 다시 띄운다(Flyway 체크섬).
- 멈추기: `docker compose down`(DB를 지우려면 `-v`).
- 확인(2026-12-04): 위 순서로 compose 확인 통과, e2e 3개 중 practice-line 외 2개 통과, practice-line은 상한 1·빈 DB에서 통과.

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
