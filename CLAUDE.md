@AGENTS.md

- 스키마는 배포 전까지 `backend/src/main/resources/db/migration/V1__init.sql` 하나만 고친다. 고친 뒤에는 `docker compose down -v`로 로컬 DB를 지우고 다시 띄운다(안 지우면 Flyway 체크섬이 어긋나 백엔드가 뜨지 않는다).
- `docker compose up -d --build <서비스>`는 의존하는 백엔드도 다시 띄운다. 바로 e2e를 돌리면 첫 테스트가 실패하므로 `scripts/check-compose.sh`(헬스 대기 포함)를 먼저 돌린다(2026-11-25 두 번 겪음).
- Kotest `BehaviorSpec`에서 한 `given` 안의 `when`들은 차례로 이어져 상태를 공유한다. 서로 다른 처음 상태가 필요하면 `given`을 나눈다(2026-11-25 테스트 4개가 이 때문에 실패).
- 좌석 상태는 `JpaPerformanceSeatRepository`의 조건부 UPDATE로만 바꾼다. UPDATE는 영속성 컨텍스트를 비우므로, 그 전에 읽은 엔티티를 뒤에서 고치지 않는다.
- 이 폴더에서 여러 세션이 동시에 `./gradlew`를 돌리면 `backend/build/test-results`가 겹쳐 `NoSuchFileException …in-progress-results-generic.bin`으로 깨진다. 다른 세션이 빌드 중이면 기다리거나 저장소 사본에서 돌린다(2026-11-28 두 번 겪음).
- 쿠버네티스는 Service마다 `<이름>_PORT=tcp://…` 환경 변수를 파드에 넣는다. 설정에서 `${REDIS_PORT}`처럼 그 이름을 쓰면 숫자로 못 읽어 백엔드가 뜨지 않는다(2026-12-01 redis).
- API 주소가 회차마다 같다(회차 번호는 `X-Practice-Run` 머리글). Chrome은 410을 캐시 머리글 없이도 저장해 지난 회차의 "세션 만료"를 새 회차에 돌려줬다. API 응답은 `Cache-Control: no-store`(`NoStoreFilter`), 화면 요청은 `cache: 'no-store'`로 둔다(2026-12-01).

<!-- pmaster:begin -->
## pmaster (Claude Code)

- Skills: pick one from the table in `SKILLS.md`; they live in `.claude/skills/`.
- Hooks (`.claude/settings.json`): the PreToolUse guard blocks writes to protected paths and workflow bypasses; the Stop hook runs `scripts/verify` while a task is In Progress.
- Judge: the `judge` agent (`.claude/agents/judge.md`) gives the independent verdict that `pmx-run` asks for.
<!-- pmaster:end -->
