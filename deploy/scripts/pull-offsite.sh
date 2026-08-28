#!/usr/bin/env bash
#
# Traz os backups da VPS para a workstation. Roda AQUI, não na VPS.
#
# É o terceiro pé da regra 3-2-1: produção (volume) + VPS (/var/backups) +
# fora da VPS (esta máquina).
#
# Cron sugerido na workstation:
#   10 4 * * * /caminho/para/actual-family/deploy/scripts/pull-offsite.sh >> ~/.local/state/actual-offsite.log 2>&1

set -euo pipefail

SSH_KEY="${SSH_KEY:-/home/pauloh/.ssh/contabo_hermes}"
REMOTE="${REMOTE:-root@169.58.2.244}"
REMOTE_DIR="${REMOTE_DIR:-/var/backups/actual-family/}"
LOCAL_DIR="${LOCAL_DIR:-$HOME/backups/actual-family/}"

log() { printf '[%s] %s\n' "$(date '+%F %T')" "$*"; }
die() { log "ERRO: $*" >&2; exit 1; }

[[ -r "$SSH_KEY" ]] || die "chave ssh ilegível: $SSH_KEY"
command -v rsync >/dev/null || die 'rsync não encontrado'

mkdir -p "$LOCAL_DIR"

log "sincronizando $REMOTE:$REMOTE_DIR -> $LOCAL_DIR"
rsync -az --info=stats2 \
  -e "ssh -i $SSH_KEY -o BatchMode=yes -o ConnectTimeout=20" \
  "$REMOTE:$REMOTE_DIR" "$LOCAL_DIR"

COUNT="$(find "$LOCAL_DIR" -maxdepth 1 -type f -name '*.tar.gz' | wc -l)"
NEWEST="$(find "$LOCAL_DIR" -maxdepth 1 -type f -name '*.tar.gz' -printf '%T@ %p\n' \
  | sort -rn | head -n1 | cut -d' ' -f2- || true)"

log "$COUNT tarball(s) em $LOCAL_DIR"
[[ -n "$NEWEST" ]] && log "mais recente: $(basename "$NEWEST") ($(du -h "$NEWEST" | cut -f1))"
(( COUNT > 0 )) || die 'nenhum backup local após o rsync'
log 'OK'
