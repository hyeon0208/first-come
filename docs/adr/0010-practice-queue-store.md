---
status: accepted
---

# 연습 시작 줄은 MySQL과 Redis 두 구현을 두고, 상한 판정은 MySQL에 남긴다

연습 시작 줄(동시 연습 상한이 차면 서는 줄)은 모든 서버가 한 줄을 봐야 한다. 줄 서기, 순번, 살아 있다는 신호, 차례 주기를 인터페이스 `PracticeQueueStore` 하나로 두고, MySQL과 Redis 구현을 설정 하나(`practice-queue.store=mysql|redis`)로 바꿔 낀다(intent "두 구현을 모두 남긴다", spec 6장). 두 구현에 같은 검사를 돌린다(`PracticeQueueTest`, `RedisPracticeQueueTest`).

- **상한 판정은 어느 쪽이든 MySQL의 회차 만들기 잠금 안에서 한다.** 상한 판정, 차례 쓰기, 차례 주기가 모두 그 잠금 행(`performance_creation_lock`) 아래에서 일어나므로, 줄이 Redis에 있어도 상한을 넘지 않고 같은 사람에게 차례를 두 번 주지 않는다. Redis는 줄의 순서와 시각만 맡는다.
- **줄에 누가 있으면 줄 서기는 그 잠금 밖에서 한다**(spec 6장 0번, 2026-12-01). 줄에 선 사람은 회차를 만들지 않으므로 상한과 무관하다. 그래서 차례를 줄 때 이미 다른 탭에서 연습을 시작한 사람이 있을 수 있고, 그 차례는 거두고 줄에서 뺀다. MySQL 구현은 같은 처음 순서가 둘 나오지 않게 줄 서기 잠금(`practice_queue_lock`)을 따로 쓴다.
- **MySQL 구현**: 줄 선 순서는 자동 증가 id, 순번은 `COUNT(*) WHERE status='WAITING' AND id < 내 id`, 생존 신호는 `last_seen_at` UPDATE.
- **Redis 구현**: 정렬 집합 셋(기다리는 사람·마지막 조회 시각·차례 끝 시각)과 사용자별 해시. 일 하나는 Lua 스크립트 하나라 중간에 끼어드는 일이 없다. 시각은 Redis `TIME`.
- **Redis는 디스크에 남기지 않는다.** 줄은 다시 띄우면 비어도 되는 값이다(사용자는 다시 선다). 좌석·회차의 진실은 MySQL에 있다.
- **Redis가 내려가면** 새 연습 시작(줄이 비어 있어도. 줄에 누가 있는지부터 묻기 때문)과 순번 조회는 503(`PRACTICE_QUEUE_UNAVAILABLE`), 진행 중인 연습은 계속된다. 서버 헬스에 Redis를 넣지 않아 파드가 빠지지 않는다(`scripts/check-redis-down.sh`).

## 근거

MySQL 구현을 먼저 만들어 대기 인원을 올려 가며 쟀다(`load/results/2026-12-01-practice-queue.md`). 1천 명은 버티고, 5천 명에서 MySQL CPU가 상한에 닿고, 1만 명에서 무너졌다. 줄 서기를 잠금 밖으로 뺀 뒤(6장) MySQL 줄도 1만 명을 통과했지만, MySQL CPU는 여전히 200%이고 처리한 요청은 Redis의 약 40%다. 막힌 곳은 순번 조회의 COUNT(줄 길이 × 묻는 횟수)다. Redis에서는 순번이 `ZRANK`(줄 길이에 로그로만 늘어남)라 그 일이 MySQL 밖으로 빠진다. 같은 조건의 Redis 수치는 같은 문서에 있다.

## Considered Options

- MySQL만: 의존이 하나 적다. 1만 명에서 MySQL CPU가 200%에 닿고 처리량이 Redis의 약 40%인 것을 쟀다.
- Redis만: 상한 판정까지 Redis로 옮기면 좌석·회차(MySQL)와 상한(Redis)이 두 저장소로 갈라져, 둘을 한 번에 바꾸는 방법(분산 트랜잭션이나 보상)이 필요하다.
- 순번을 캐시: 순번을 몇 초마다 한 번 계산해 두면 COUNT는 줄지만 순번이 늦게 바뀌고, 줄 서기와 입장의 정확성은 그대로 MySQL에 남는다. 비교 실험의 대상이 흐려진다.

## Consequences

- 운영할 것이 하나 는다(Redis 컨테이너, 장애 정책, 메모리). 줄 1만 명이면 정렬 집합 셋과 해시 1만 개로 수 MB다.
- 줄 서기의 지연(회차 만들기 잠금 앞에서 한 줄로 기다림)은 Redis로 옮기는 것만으로는 줄지 않았다. 줄에 누가 있으면 잠금 밖에서 서게 바꾸자(spec 6장 0번) Redis 줄에서는 잠금 대기가 1만 명 약 9,960회에서 0~2회로 사라졌다. MySQL 줄은 줄 서기 잠금 앞에서 여전히 한 줄로 선다.
- 쿠버네티스는 Service마다 `<이름>_PORT=tcp://…` 환경 변수를 넣는다. Redis 포트를 `REDIS_PORT`로 받지 않는다.
