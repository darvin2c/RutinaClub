#!/usr/bin/env bash
# Respaldo de la base y de los archivos subidos (servicio `backup` de compose.prod.yaml).
#
# Cada BACKUP_EVERY_HOURS horas (24 de fábrica):
#   1. pg_dump de la base en formato custom (db-<fecha>.dump).
#   2. Lo comprueba: lo restaura en una base temporal y cuenta las migraciones y los ejercicios.
#      Si no se puede restaurar, el respaldo no cuenta y el servicio lo dice en el log.
#   3. Empaqueta /data/uploads (fotos y logos) en uploads-<fecha>.tar.gz.
#   4. Con R2_BUCKET puesto, sube los dos a R2 en rutinaclub/<fecha>/.
#   5. Borra lo local de más de BACKUP_KEEP_LOCAL_DAYS días (7) y lo de R2 de más de
#      BACKUP_KEEP_R2_DAYS días (30).
# Con BACKUP_ONCE=1 hace una sola vuelta y termina (la CI y las pruebas a mano).
set -euo pipefail

: "${PGHOST:=postgres}"
: "${PGUSER:?Falta POSTGRES_USER}"
: "${PGPASSWORD:?Falta POSTGRES_PASSWORD}"
: "${PGDATABASE:?Falta POSTGRES_DB}"
export PGHOST PGUSER PGPASSWORD PGDATABASE

OUT=/backups
UPLOADS=/data/uploads
EVERY_HOURS="${BACKUP_EVERY_HOURS:-24}"
KEEP_LOCAL="${BACKUP_KEEP_LOCAL_DAYS:-7}"
KEEP_R2="${BACKUP_KEEP_R2_DAYS:-30}"
VERIFY_DB="${PGDATABASE}_verificacion"

log() { echo "[respaldo $(date -u +%FT%TZ)] $*"; }

r2_ready() { [ -n "${R2_BUCKET:-}" ] && [ -n "${R2_ACCOUNT_ID:-}" ] && [ -n "${R2_ACCESS_KEY_ID:-}" ] && [ -n "${R2_SECRET_ACCESS_KEY:-}" ]; }

if r2_ready; then
  # rclone sin archivo de configuración: el remoto `r2` se arma con variables.
  export RCLONE_CONFIG_R2_TYPE=s3
  export RCLONE_CONFIG_R2_PROVIDER=Cloudflare
  export RCLONE_CONFIG_R2_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID"
  export RCLONE_CONFIG_R2_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY"
  export RCLONE_CONFIG_R2_ENDPOINT="https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com"
  export RCLONE_CONFIG_R2_NO_CHECK_BUCKET=true
else
  log "AVISO: sin R2_BUCKET, R2_ACCOUNT_ID, R2_ACCESS_KEY_ID y R2_SECRET_ACCESS_KEY los respaldos quedan solo en el VPS (volumen backups)."
fi

verify() {
  local dump="$1"
  psql -d postgres -v ON_ERROR_STOP=1 -qc "DROP DATABASE IF EXISTS \"$VERIFY_DB\"" >/dev/null
  psql -d postgres -v ON_ERROR_STOP=1 -qc "CREATE DATABASE \"$VERIFY_DB\"" >/dev/null
  local ok=0
  if pg_restore --no-owner --exit-on-error -d "$VERIFY_DB" "$dump"; then
    local migs exs
    migs=$(psql -d "$VERIFY_DB" -tAc "select count(*) from drizzle.__drizzle_migrations")
    exs=$(psql -d "$VERIFY_DB" -tAc "select count(*) from exercises")
    log "comprobado: $migs migraciones y $exs ejercicios restaurados"
    [ "$migs" -gt 0 ] && [ "$exs" -gt 0 ] && ok=1
  fi
  psql -d postgres -qc "DROP DATABASE IF EXISTS \"$VERIFY_DB\"" >/dev/null || true
  [ "$ok" = 1 ]
}

round() {
  local stamp dump files
  stamp=$(date -u +%Y-%m-%dT%H%MZ)
  dump="$OUT/db-$stamp.dump"
  files="$OUT/uploads-$stamp.tar.gz"
  mkdir -p "$OUT"

  pg_dump -Fc -f "$dump.parcial"
  if ! verify "$dump.parcial"; then
    rm -f "$dump.parcial"
    log "ERROR: el respaldo de la base no se pudo restaurar; no se guarda"
    return 1
  fi
  mv "$dump.parcial" "$dump"
  tar -czf "$files.parcial" -C "$UPLOADS" .
  mv "$files.parcial" "$files"
  log "listo: $(basename "$dump") ($(du -h "$dump" | cut -f1)) y $(basename "$files") ($(du -h "$files" | cut -f1))"

  if r2_ready; then
    rclone copy --s3-no-check-bucket "$dump" "r2:$R2_BUCKET/rutinaclub/$stamp/"
    rclone copy --s3-no-check-bucket "$files" "r2:$R2_BUCKET/rutinaclub/$stamp/"
    rclone delete --min-age "${KEEP_R2}d" "r2:$R2_BUCKET/rutinaclub/" || log "AVISO: no se pudo borrar lo viejo en R2"
    log "subido a R2: $R2_BUCKET/rutinaclub/$stamp/"
  fi

  find "$OUT" -maxdepth 1 -type f \( -name 'db-*.dump' -o -name 'uploads-*.tar.gz' \) -mtime +"$KEEP_LOCAL" -delete
}

until pg_isready -q; do sleep 2; done

if [ "${BACKUP_ONCE:-}" = 1 ]; then
  round
  exit 0
fi

while true; do
  round || log "la vuelta falló; se reintenta en la próxima"
  sleep "$((EVERY_HOURS * 3600))"
done
