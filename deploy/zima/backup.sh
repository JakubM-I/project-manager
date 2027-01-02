#!/bin/sh
set -eu
umask 077

container=${1:-project-manager-test}
backup_dir=${2:-${PM_BACKUP_DIR:?Set PM_BACKUP_DIR or pass backup directory}}
mkdir -p "$backup_dir"
exec 9>"$backup_dir/.lock"
flock -n 9 || { echo "Backup jest już uruchomiony." >&2; exit 1; }

stamp=$(date -u +%Y%m%dT%H%M%SZ)
local_tmp=
remote_tmp=
cleanup() {
    code=$?
    trap - EXIT
    if [ -n "$remote_tmp" ]; then
        docker exec "$container" rm -rf -- "$remote_tmp" >/dev/null 2>&1 || true
    fi
    if [ -n "$local_tmp" ]; then
        rm -f -- "$local_tmp"
    fi
    if [ "$code" -ne 0 ]; then
        printf '%s backup FAILED (container: %s, code: %s)\n' "$(date -u)" "$container" "$code" | tee -a "$backup_dir/backup.log" > "$backup_dir/last-failure"
        logger -t project-manager-backup "Backup FAILED: $container (code $code)" || true
    fi
    exit "$code"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM

remote_tmp=$(docker exec "$container" mktemp -d /tmp/pm-snapshot.XXXXXXXX)
remote_hash=$(docker exec "$container" node --input-type=module -e '
import { DatabaseSync, backup } from "node:sqlite";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
const file = process.argv[1] + "/backup.sqlite";
const source = new DatabaseSync(process.env.PM_DB_PATH, { readOnly: true });
try { await backup(source, file); } finally { source.close(); }
const copy = new DatabaseSync(file, { readOnly: true });
try {
  if (copy.prepare("PRAGMA integrity_check").get().integrity_check !== "ok") throw Error("integrity_check failed");
  if (copy.prepare("PRAGMA foreign_key_check").all().length !== 0) throw Error("foreign_key_check failed");
} finally { copy.close(); }
const hash = createHash("sha256");
for await (const chunk of createReadStream(file)) hash.update(chunk);
console.log(hash.digest("hex"));
' "$remote_tmp")
local_tmp=$(mktemp "$backup_dir/.partial.XXXXXXXX")
docker cp "$container:$remote_tmp/backup.sqlite" "$local_tmp"
chmod 600 "$local_tmp"
local_hash=$(sha256sum "$local_tmp" | cut -d ' ' -f 1)
[ "$remote_hash" = "$local_hash" ] || { echo "SHA256 mismatch" >&2; exit 1; }
file="$backup_dir/pm-$stamp.sqlite"
[ ! -e "$file" ] || { echo "Backup with this timestamp already exists" >&2; exit 1; }
mv "$local_tmp" "$file"
local_tmp=
printf '%s  %s\n' "$local_hash" "$(basename "$file")" > "$file.sha256"
printf '%s backup OK %s\n' "$(date -u)" "$(basename "$file")" | tee -a "$backup_dir/backup.log" > "$backup_dir/last-success"
rm -f -- "$backup_dir/last-failure"
find "$backup_dir" -maxdepth 1 -type f \( -name 'pm-????????T??????Z.sqlite' -o -name 'pm-????????T??????Z.sqlite.sha256' \) -mtime +13 -delete
logger -t project-manager-backup "Backup OK: $(basename "$file")" || true
cat "$backup_dir/last-success"
