#!/usr/bin/env bash
# 운영 MySQL을 덤프해 ~/first-come-backup/<날짜>.sql.gz로 저장하고, 14일 지난 백업을 지운다.
# cron/launchd에서 매일 새벽에 부른다(docs 10단계). 실패하면 0이 아닌 값으로 끝나고 기존 백업은 건드리지 않는다.
set -euo pipefail
cd "$(dirname "$0")/.."

backup_dir="${BACKUP_DIR:-$HOME/first-come-backup}"
docker_bin="${DOCKER_BIN:-$(command -v docker || echo /usr/local/bin/docker)}"
target="$backup_dir/$(date +%F).sql.gz"

mkdir -p "$backup_dir"

# 덤프 도중 실패하면 임시 파일만 남기고, 끝까지 성공했을 때만 이름을 바꾼다.
"$docker_bin" compose -p first-come-prod --env-file .env.prod \
  -f docker-compose.yml -f docker-compose.prod.yml \
  exec -T mysql sh -c 'mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" --single-transaction firstcome' \
  | gzip > "$target.tmp"
mv "$target.tmp" "$target"

find "$backup_dir" -name '*.sql.gz' -mtime +14 -delete
echo "백업 완료: $target"
