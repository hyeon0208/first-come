# 백엔드 레퍼런스 (Kotlin · Spring Boot)

- 기준 버전: Spring Boot 4.1, Kotlin 2.3, Java 25 (확인 2026-12-04, 출처 https://docs.spring.io/spring-boot/system-requirements.html, https://kotlinlang.org/docs/releases.html)

이 문서는 코드를 복사하지 않고 이 저장소의 기존 파일을 가리킨다. 규칙과 기존 코드가 다르면 기존 코드가 맞고 이 문서를 고친다. 각 규칙의 본보기 파일을 먼저 읽고 같은 방식으로 쓴다. 버전은 루트 `build.gradle.kts`(Spring Boot·Kotlin)와 `backend/build.gradle.kts`(`jvmVersion`)에 있고 `scripts/verify`의 `reference-versions`가 위 줄과 비교한다.

## 모듈과 패키지

- 기능마다 최상위 패키지 하나(모듈)를 두고, 그 안을 `api`·`application`(+`application/dto`)·`domain`·`infrastructure`로 나눈다. 공통은 `support/`(`config`·`web`·`error`·`domain`).
- 본보기: `backend/src/main/kotlin/io/github/hyeon0208/firstcome/reservation/api/ReservationController.kt`, `backend/src/main/kotlin/io/github/hyeon0208/firstcome/reservation/application/ReservationWriteService.kt`
- 모듈 경계는 Spring Modulith가 검사한다. 다른 모듈이 쓸 패키지는 `ModuleMetadata`(`@PackageInfo` + `@NamedInterface`)로 공개하고, 공개하지 않은 패키지는 다른 모듈에서 쓰지 않는다. 경계 검사 테스트는 고치지 않는다.
- 본보기: `backend/src/main/kotlin/io/github/hyeon0208/firstcome/reservation/application/ModuleMetadata.kt`, `backend/src/test/kotlin/io/github/hyeon0208/firstcome/ModularityTest.kt`
- 모듈 사이의 알림은 모듈 최상위 패키지의 이벤트 data class로 보내고, 받는 모듈의 application 서비스가 `@EventListener`로 받는다.
- 본보기: `backend/src/main/kotlin/io/github/hyeon0208/firstcome/performance/PerformanceEnded.kt`, `backend/src/main/kotlin/io/github/hyeon0208/firstcome/record/application/RecordWriteService.kt`

## API

- 컨트롤러는 OpenAPI 설명을 담은 `<기능>Api` 인터페이스를 구현하고, 경로는 `/api/v1/<복수 명사>`. 사용자는 `@CurrentUserId`, 회차는 `X-Practice-Run` 헤더(`PracticeRunHeader`)로 받는다. 오류 응답은 `@ApiResponse`에 오류 코드와 함께 적는다.
- 본보기: `backend/src/main/kotlin/io/github/hyeon0208/firstcome/reservation/api/ReservationApi.kt`, `backend/src/main/kotlin/io/github/hyeon0208/firstcome/reservation/api/ReservationController.kt`, `backend/src/main/kotlin/io/github/hyeon0208/firstcome/support/web/CurrentUserId.kt`
- API 응답은 캐시하지 않는다(`NoStoreFilter`, 루트 `CLAUDE.md` 2026-12-01 줄).
- 본보기: `backend/src/main/kotlin/io/github/hyeon0208/firstcome/support/web/NoStoreFilter.kt`

## 서비스와 트랜잭션

- 읽기와 쓰기를 `<기능>ReadService`·`<기능>WriteService`로 나누고, 외부 호출(결제)처럼 트랜잭션 밖에서 해야 하는 순서는 `<기능>Facade`가 묶는다. 결제 뒤 확정 단계에서 앞서 확인한 조건을 다시 확인한다.
- 본보기: `backend/src/main/kotlin/io/github/hyeon0208/firstcome/reservation/application/ReservationFacade.kt`, `backend/src/main/kotlin/io/github/hyeon0208/firstcome/reservation/application/ReservationReadService.kt`, `backend/src/main/kotlin/io/github/hyeon0208/firstcome/reservation/application/ReservationWriteService.kt`
- 외부 시스템은 application의 인터페이스로 두고 구현은 infrastructure에 둔다.
- 본보기: `backend/src/main/kotlin/io/github/hyeon0208/firstcome/reservation/application/PaymentClient.kt`, `backend/src/main/kotlin/io/github/hyeon0208/firstcome/reservation/infrastructure/HttpPaymentClient.kt`
- 시각은 주입한 `Clock`으로만 얻는다(테스트는 `TestClock`).
- 본보기: `backend/src/main/kotlin/io/github/hyeon0208/firstcome/support/config/TimeConfiguration.kt`

## 도메인과 영속성

- 엔티티는 `<이름>Entity`, `BaseEntity`를 상속, 테이블 이름은 `@Table`로 복수형. 규칙 검사는 `requireRule`로 한다(위반은 400).
- 본보기: `backend/src/main/kotlin/io/github/hyeon0208/firstcome/reservation/domain/ReservationEntity.kt`, `backend/src/main/kotlin/io/github/hyeon0208/firstcome/support/domain/BaseEntity.kt`, `backend/src/main/kotlin/io/github/hyeon0208/firstcome/support/error/RequireRule.kt`
- 저장소는 infrastructure의 `Jpa<이름>Repository`(Spring Data). 동시성이 걸린 상태 변경은 조건부 UPDATE나 `@Lock`으로 한다(좌석은 루트 `AGENTS.md`의 조건부 UPDATE 규칙).
- 본보기: `backend/src/main/kotlin/io/github/hyeon0208/firstcome/reservation/infrastructure/JpaReservationRepository.kt`
- 스키마는 배포 전까지 `V1__init.sql` 하나만 고친다(루트 `CLAUDE.md`).
- 본보기: `backend/src/main/resources/db/migration/V1__init.sql`

## 오류

- 모듈마다 `<기능>ErrorCode` enum이 `ErrorCode`(HTTP 상태 + 사용자에게 보일 한국어 문구)를 구현하고, `BusinessException(errorCode)`으로 던진다. 응답 변환은 `GlobalExceptionHandler` 한 곳.
- 본보기: `backend/src/main/kotlin/io/github/hyeon0208/firstcome/reservation/domain/ReservationErrorCode.kt`, `backend/src/main/kotlin/io/github/hyeon0208/firstcome/support/error/BusinessException.kt`, `backend/src/main/kotlin/io/github/hyeon0208/firstcome/support/error/GlobalExceptionHandler.kt`

## 테스트

- 모든 테스트는 Kotest `BehaviorSpec`(given/when/then, 이름은 한국어 문장). 스프링이 필요한 테스트는 `BaseServiceTest`(서비스)·`BaseControllerTest`(MockMvc HTTP)를 상속하고, 실제 MySQL·Redis를 Testcontainers로 띄운다. 준비는 `TestFixture`로 한다. 한 `given` 안의 `when`들은 상태를 공유하므로 처음 상태가 다르면 `given`을 나눈다(루트 `CLAUDE.md`).
- 본보기: `backend/src/test/kotlin/io/github/hyeon0208/firstcome/reservation/application/ReservationFacadeTest.kt`, `backend/src/test/kotlin/io/github/hyeon0208/firstcome/support/test/BaseSpringTest.kt`, `backend/src/test/kotlin/io/github/hyeon0208/firstcome/support/test/TestFixture.kt`
- HTTP 흐름 테스트
- 본보기: `backend/src/test/kotlin/io/github/hyeon0208/firstcome/api/BookingFlowApiTest.kt`
- 동시성 테스트는 `ConcurrentRunner`로 같은 순간에 요청을 몰아 결과(한 건만 성공 등)를 확인한다.
- 본보기: `backend/src/test/kotlin/io/github/hyeon0208/firstcome/reservation/application/ReservationSinglePaymentConcurrencyTest.kt`, `backend/src/test/kotlin/io/github/hyeon0208/firstcome/support/test/ConcurrentRunner.kt`
- 테스트에서 `Thread.sleep`으로 실제 시간을 기다리지 않는다. 느려지고, 실행 환경에 따라 결과가 달라진다. 일어나기를 기다릴 때는 Awaitility로 그 조건을, 스레드 사이의 순서는 `CountDownLatch`로 맞춘다. "더 일어나지 않는다"는 시간을 두고 보지 말고 바로 확인되는 상태(남은 예약 수 등)로 본다. 주기 작업은 간격을 길게 두고 직접 부른다. 실제 시간을 재는 측정(`DifficultyCalibrationTest`)만 예외다.
- 본보기: `backend/src/test/kotlin/io/github/hyeon0208/firstcome/competitor/application/CompetitorTakesSeatTest.kt`, `backend/src/test/kotlin/io/github/hyeon0208/firstcome/competitor/application/CompetitorDbLimitTest.kt`
- 스프링 없는 도메인 테스트는 `BehaviorSpec`을 바로 상속한다.
- 본보기: `backend/src/test/kotlin/io/github/hyeon0208/firstcome/performance/domain/QueueCurveTest.kt`
- acceptance `verify` 명령은 `./gradlew :backend:test --tests '<패키지 포함 클래스 이름>'`처럼 정확한 이름을 쓴다(루트 Gradle wrapper).
