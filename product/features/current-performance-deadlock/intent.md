# 결제 확정과 진행 중 회차 조회가 겹치면 교착으로 409가 나던 문제 (버그)

- 상태: PR에서 사용자가 확인
- 날짜: 2026-12-22
- 종류: 버그(`acceptance.json`의 `"kind": "bug"`)

## 무엇

같은 사용자의 회차를 끝내는 트랜잭션(결제 확정, 회차 정리)과 `GET /performances/current`(또는 중단, 연습 시작)가 겹치면 MySQL이 교착으로 한쪽을 되돌려 409 `LOCK_CONFLICT`가 난다.

## 원인 (실제 MySQL 8.4에서 재현함)

끝내는 쪽은 회차 행(PK)을 먼저 잠그고 `active_user_id`를 비우며 유일 인덱스를 잠근다. 조회 쪽(`findByActiveUserIdForUpdate`)은 유일 인덱스를 먼저 잠그고 회차 행을 잠근다. 잠금 순서가 반대다.

## 고치는 방향

조회 쪽도 회차 id만 잠금 없이 읽은 뒤 `findByIdForUpdate`로 회차 행부터 잠근다. 잠근 뒤 진행 중인지 다시 본다.
