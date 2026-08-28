#!/usr/bin/env bash
#
# Backup do volume de dados do Actual, com retenção diária/semanal/mensal.
#
# Roda NA VPS. O container é parado por poucos segundos para que a cópia do
# SQLite em /data seja consistente (um tar de banco em uso pode capturar um
# arquivo a meio de uma transação).
#
# Cron sugerido (host em America/Sao_Paulo):
#   10 3 * * * cd /opt/actual-family && ./deploy/scripts/backup.sh >> /var/log/actual-backup.log 2>&1
#
# O tarball cobre todo o /data: server-files (inclui account.sqlite),
# user-files e config.json.

set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/var/backups/actual-family}"

# Resolve o compose a partir da própria localização do script, para que o cron
# possa chamá-lo de qualquer diretório.
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
COMPOSE_FILE="${COMPOSE_FILE:-$SCRIPT_DIR/../docker-compose.prod.yml}"

# Retenção
KEEP_DAILY=7
KEEP_WEEKLY=4
KEEP_MONTHLY=6

log() { printf '[%s] %s\n' "$(date '+%F %T')" "$*"; }
die() { log "ERRO: $*" >&2; exit 1; }

[[ -f "$COMPOSE_FILE" ]] || die "compose não encontrado em $COMPOSE_FILE"
command -v docker >/dev/null || die 'docker não encontrado'

mkdir -p "$BACKUP_DIR"

# Descobre o nome real do volume. O compose usa `name: actual-family`, então o
# padrão é actual-family_actual-data; mas um projeto renomeado muda o prefixo,
# por isso confirmamos com `docker volume ls` e caímos no primeiro que casa.
resolve_volume() {
  if [[ -n "${ACTUAL_VOLUME:-}" ]]; then
    printf '%s' "$ACTUAL_VOLUME"
    return
  fi

  local default='actual-family_actual-data'
  if docker volume inspect "$default" >/dev/null 2>&1; then
    printf '%s' "$default"
    return
  fi

  local found
  found="$(docker volume ls --format '{{.Name}}' | grep -E '_actual-data$' | head -n1 || true)"
  [[ -n "$found" ]] || die 'volume de dados do Actual não encontrado (defina ACTUAL_VOLUME)'
  printf '%s' "$found"
}

VOLUME="$(resolve_volume)"
STAMP="$(date +%F-%H%M)"
DOW="$(date +%u)"   # 7 = domingo
DOM="$(date +%d)"

# A cópia do dia 01 vira mensal; a de domingo vira semanal; o resto é diária.
if [[ "$DOM" == '01' ]]; then
  SUFFIX='-monthly'
elif [[ "$DOW" == '7' ]]; then
  SUFFIX='-weekly'
else
  SUFFIX=''
fi

ARCHIVE="actual-${STAMP}${SUFFIX}.tar.gz"

log "volume=$VOLUME destino=$BACKUP_DIR/$ARCHIVE"

log 'parando o container actual'
docker compose -f "$COMPOSE_FILE" stop actual

# Religa o container mesmo se o tar falhar. Um backup perdido é aceitável; a
# aplicação parada não é.
restart_actual() {
  log 'religando o container actual'
  docker compose -f "$COMPOSE_FILE" start actual || log 'AVISO: falha ao religar o actual'
}
trap restart_actual EXIT

docker run --rm \
  -v "$VOLUME":/data:ro \
  -v "$BACKUP_DIR":/backup \
  alpine \
  tar czf "/backup/$ARCHIVE" -C /data .

trap - EXIT
restart_actual

[[ -s "$BACKUP_DIR/$ARCHIVE" ]] || die "tarball vazio: $BACKUP_DIR/$ARCHIVE"

# --- Retenção --------------------------------------------------------------
#
# Cada classe é podada isoladamente: a regra diária nunca apaga uma cópia
# semanal ou mensal, porque o padrão exclui os sufixos.

prune() {
  local pattern="$1" keep="$2" label="$3"
  local total removed

  total="$(find "$BACKUP_DIR" -maxdepth 1 -type f -name "$pattern" -printf '.' | wc -c)"

  # Mais novo primeiro; `tail -n +keep+1` são exatamente os excedentes.
  # Pipeline puro de propósito: sem arrays e sem process substitution, que se
  # comportam de formas diferentes conforme o shell que o cron usa.
  removed=0
  if (( total > keep )); then
    while IFS= read -r f; do
      [[ -n "$f" ]] || continue
      log "retenção $label: removendo $(basename "$f")"
      rm -f -- "$f"
      removed=$((removed + 1))
    done <<EOF
$(find "$BACKUP_DIR" -maxdepth 1 -type f -name "$pattern" -printf '%T@ %p\n' \
    | sort -rn | tail -n "+$((keep + 1))" | cut -d' ' -f2-)
EOF
  fi

  log "retenção $label: $((total - removed)) mantida(s) de $total"
}

# `actual-<data>.tar.gz` sem sufixo: exatamente 10 caracteres de data-hora.
prune 'actual-????-??-??-????.tar.gz'          "$KEEP_DAILY"   'diária'
prune 'actual-????-??-??-????-weekly.tar.gz'   "$KEEP_WEEKLY"  'semanal'
prune 'actual-????-??-??-????-monthly.tar.gz'  "$KEEP_MONTHLY" 'mensal'

SIZE="$(du -h "$BACKUP_DIR/$ARCHIVE" | cut -f1)"
log "OK: $BACKUP_DIR/$ARCHIVE ($SIZE)"
