# 선착순 연습장

콘서트 좌석 예매를 처음부터 끝까지 연습해 보는 사이트다. 닉네임만 넣으면 나만의 회차(좌석 1,008석)가 만들어지고, 서버가 움직이는 가상 경쟁자와 같은 좌석을 두고 겨룬다. 가상 경쟁자는 화면 연출이 아니라 사용자와 같은 경로로 좌석을 가져가므로, 이미 잡힌 좌석을 누르면 서버가 거절한다.

## 실행

```bash
docker compose up -d --build
```

- 화면: http://localhost:3000
- 서버: http://localhost:8080 (API 문서 http://localhost:8080/swagger-ui.html)
- 모의 결제 서버: localhost:8081, MySQL: localhost:3306 (둘 다 이 컴퓨터에서만 열린다)

스키마(`backend/src/main/resources/db/migration/V1__init.sql`)는 배포 전까지 한 파일을 고쳐 쓴다. 고친 뒤에는 로컬 DB를 지우고 다시 띄운다.

```bash
docker compose down -v
docker compose up -d --build
```

## 운영 백업(맥미니)

운영 MySQL을 `backups/<날짜>.sql.gz`로 덤프한다. 14일 지난 파일은 지운다. `backups/`는 git과 Docker 빌드에서 제외된다.

```bash
scripts/backup-db.sh                # 지금 한 번 덤프
ls -lh backups/                     # 파일이 생기고 크기가 0이 아닌지 확인
```

주 1회(일요일 새벽 4시) 돌리려면 `crontab -e`에 넣는다. 경로의 `<사용자명>`은 맥미니 사용자 이름이다.

```
0 4 * * 0 /Users/<사용자명>/first-come/scripts/backup-db.sh >> /Users/<사용자명>/first-come/backups/backup.log 2>&1
```

복원은 덤프를 풀어 mysql에 넣는다. 스키마가 이미 있으면 먼저 DB를 비운다.

```bash
gunzip < backups/2026-12-06.sql.gz | docker compose -p first-come-prod --env-file .env.prod \
  -f docker-compose.yml -f docker-compose.prod.yml exec -T mysql sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" firstcome'
```

맥미니 디스크가 고장 나면 이 폴더도 사라지므로, 가끔 iCloud나 외장 디스크로 복사해 둔다.

## 흐름

닉네임 입력 → 공연 목록 → 상세(난이도 선택 → 연습 시작 → 10초 카운트다운 → 예매하기) → 대기열 → 좌석 선택 → 가격 선택 → 예매 정보 입력 → 결제 → 예매 완료 → 내 예매

| 난이도 | 가상 경쟁자 | 화면 설명 |
|---|---|---|
| 쉬움 | 200명이 5분에 걸쳐 | 대기 없음 |
| 보통 | 700명이 2분 35초에 걸쳐 | 대기 약 3만 명 |
| 어려움 | 1,000명이 25초에 걸쳐 | 대기 약 30만 명 |

## 예매 규칙

| 규칙 | 값 |
|---|---|
| 좌석 선택 시간 | 예매 화면에 들어온 순간부터 10분 |
| 가선점 | 좌석을 누르는 순간. 첫 좌석부터 7분이고 더 눌러도 늘지 않는다 |
| 선점(예매 가능 시간) | 선택 완료부터 7분. 가격 선택, 예매 정보 입력, 결제가 이 시간을 함께 쓴다 |
| 두 시간의 관계 | 좌석 선택 시간이 끝나도 선점 중이면 예매 가능 시간을 끝까지 준다 |
| 매수 | 한 회차에 4매 |
| 좌석 상태 | 들어올 때 받고, 그 뒤로 약 3.7초마다 자동으로 바뀐다. 새로고침을 누르면 바로 다시 받는다 |
| 결제 뒤 확정 | 예매 가능 시간 안에 시작한 결제는 그 시간이 끝나고 1분 뒤(결제 처리 기한)까지 확정한다. 승인된 뒤 이 기한과 공연 시작 시각을 다시 확인한다. 어긋나면 확정하지 않고 결제를 자동 취소한다 |
| 결제 중복 | 같은 선점에는 결제가 한 번에 한 건만 진행된다. 진행 중에 온 요청은 멱등 키가 달라도 결제를 부르지 않고 거절한다 |

값은 `backend/src/main/resources/application.yml`의 `booking`, `competitor` 항목에 있다.

## 구조

```
backend/        Kotlin, Spring Boot, Spring Modulith, JPA, MySQL
payment-mock/   모의 결제 서버(별도 컨테이너). 1~3초 뒤 승인한다
frontend/       React, Vite, TypeScript
load/           부하 측정 스크립트와 결과
scripts/        확인 스크립트
docs/adr/       되돌리기 어려운 결정의 기록
GLOSSARY.md     용어
```

백엔드는 모듈로 나뉜다: `user`(닉네임과 세션), `show`(공연과 좌석 배치), `performance`(회차와 좌석 상태), `reservation`(예매와 결제), `competitor`(가상 경쟁자), `record`(연습 기록), `practicequeue`(연습 시작 줄. 저장소는 `PRACTICE_QUEUE_STORE=mysql|redis`). 모듈은 `application` 패키지만 서로에게 공개하고, 모듈 사이에는 FK를 두지 않는다.

좌석 상태는 `선택 가능 → 가선점 → 선점 → 결제 중 → 예매 완료`로 바뀌고, 모든 전환은 "지금 이 상태이고, 이 참가자의 것이고, 만료되지 않았을 때만"을 조건으로 건 UPDATE 한 문장이다(`docs/adr/0001`). 다만 예매 완료로 바꿀 때의 만료는 결제 처리 기한으로 본다(`docs/adr/0011`). 결제는 트랜잭션 밖에서 부르고, 부르기 전에 좌석을 결제 중으로 잠근다(`docs/adr/0002`).

## 확인

| # | 무엇을 | 어떻게 |
|---|---|---|
| 1 | 닉네임부터 내 예매까지 한 번에 끝나고, 다시 시작하면 새 회차로 된다 | `npm --prefix frontend run e2e -- booking.spec.ts` (compose로 띄운 뒤), `BookingFlowApiTest` |
| 2 | 가상 경쟁자가 먼저 잡은 좌석은 서버가 거절한다 | `CompetitorTakesSeatTest`, e2e의 두 번째 테스트 |
| 3 | 결제 중 결제 처리 기한이 지나거나 공연이 시작되면 확정하지 않고 결제를 취소한다 | `ReservationRecheckTest` |
| 4 | 같은 선점에 다른 멱등 키로 동시에 요청해도 결제 승인은 한 번이다 | `ReservationSinglePaymentConcurrencyTest` |
| 5 | 같은 좌석을 여럿이 노리면 한 명만 가져가고 교착이 없다(실제 MySQL) | `PerformanceSeatConcurrencyTest` |
| 6 | 모듈 경계 | `ModularityTest` |
| 7 | compose 한 번으로 네 서비스가 뜬다 | `scripts/check-compose.sh` |
| 8 | 동시 연습 수를 올려 가며 처리량, 응답 시간, 먼저 막히는 곳을 잰다 | `load/run-baseline.sh` (결과는 `load/results/`) |
| 9 | 이 서비스에 없는 규칙과 이름이 들어오지 않았다 | `scripts/check-no-traces.sh` |
| 10 | 연습 자리가 차면 줄에 서고, 줄 선 순서대로 차례(30초)를 받는다. 서버 2대에서도 상한을 넘거나 두 번 입장시키지 않는다(MySQL·Redis 같은 검사) | `PracticeQueueTest`, `RedisPracticeQueueTest`, `frontend/e2e/practice-line.spec.ts`(상한 1로 띄운 뒤) |
| 11 | Redis가 내려가도 진행 중인 연습은 계속되고, 새 연습 시작과 순번 조회만 503이다 | `scripts/check-redis-down.sh` (`PRACTICE_QUEUE_STORE=redis`로 띄운 뒤) |
| 12 | 연습 시작 줄의 대기 인원을 올려 가며 MySQL과 Redis를 비교한다 | `SCRIPT=practice-queue.js load/run-baseline.sh` (결과는 `load/results/2026-12-01-practice-queue.md`) |

난이도별 매진 시간은 `./gradlew :backend:test -Pslow`(`DifficultyCalibrationTest`)로 잰다.

```bash
./gradlew build                     # 백엔드와 모의 결제 서버의 테스트(Docker가 필요하다: Testcontainers MySQL)
npm --prefix frontend run check     # 화면의 lint, 테스트, 빌드
```
