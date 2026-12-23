# 회차 좌석 1,008행이 INSERT 1,008문장으로 나가던 문제 (버그)

- 상태: PR에서 사용자가 확인
- 날짜: 2026-12-22
- 종류: 버그(`acceptance.json`의 `"kind": "bug"`)

## 무엇

회차를 만들 때 좌석 1,008행을 `batchUpdate`로 넣지만 MySQL은 INSERT 1,008문장을 받는다. 이 작업은 모든 사용자가 함께 기다리는 회차 만들기 잠금 안에서 돈다.

## 원인 (실제 MySQL 8.4에서 재현함)

MySQL JDBC 드라이버는 `rewriteBatchedStatements`가 꺼져 있으면(기본값) 묶음을 행마다 한 문장으로 보낸다. 저장소 어디에도 이 설정이 없다.

## 고치는 방향

`application.yml`의 Hikari 데이터소스 속성에 `rewriteBatchedStatements: true`를 넣는다. 코드는 바꾸지 않는다.
