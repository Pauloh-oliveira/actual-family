#!/usr/bin/env bash
#
# Restaura um tarball de backup para um volume Docker.
#
# Por padrão restaura para um volume DE TESTE, nunca sobre a produção — o
# objetivo normal é o ensaio de restore, não a substituição dos dados vivos.
#
#   ./deploy/scripts/restore.sh /var/backups/actual-family/actual-2026-08-28-0310.tar.gz
#   ./deploy/scripts/restore.sh <tarball> --volume actual-family_actual-data --force

set -euo pipefail

VOLUME='actual-family-restore-test'
FORCE=0
ARCHIVE=''

log() { printf '[%s] %s\n' "$(date '+%F %T')" "$*"; }
die() { log "ERRO: $*" >&2; exit 1; }

usage() {
  cat <<'EOF'
Uso: restore.sh <caminho-do-tarball> [--volume NOME] [--force]

  --volume NOME   volume de destino (padrão: actual-family-restore-test)
  --force         permite restaurar sobre um volume que já tem dados
EOF
}

while (( $# )); do
  case "$1" in
    --volume) VOLUME="${2:-}"; [[ -n "$VOLUME" ]] || die '--volume exige um nome'; shift 2 ;;
    --force)  FORCE=1; shift ;;
    -h|--help) usage; exit 0 ;;
    -*) die "opção desconhecida: $1" ;;
    *)  [[ -z "$ARCHIVE" ]] || die 'informe apenas um tarball'; ARCHIVE="$1"; shift ;;
  esac
done

[[ -n "$ARCHIVE" ]] || { usage; die 'caminho do tarball é obrigatório'; }
[[ -f "$ARCHIVE" ]] || die "arquivo não encontrado: $ARCHIVE"
[[ -r "$ARCHIVE" ]] || die "arquivo ilegível: $ARCHIVE"
command -v docker >/dev/null || die 'docker não encontrado'

log "validando $ARCHIVE"
tar tzf "$ARCHIVE" >/dev/null 2>&1 || die 'não é um tar.gz válido/legível'

ARCHIVE_DIR="$(cd -- "$(dirname -- "$ARCHIVE")" && pwd)"
ARCHIVE_NAME="$(basename -- "$ARCHIVE")"

if docker volume inspect "$VOLUME" >/dev/null 2>&1; then
  ENTRIES="$(docker run --rm -v "$VOLUME":/data alpine sh -c 'ls -A /data | wc -l')"
  if (( ENTRIES > 0 )) && (( FORCE == 0 )); then
    die "volume '$VOLUME' já contém dados ($ENTRIES entradas). Use --force para sobrescrever."
  fi
  (( ENTRIES > 0 )) && log "AVISO: sobrescrevendo volume '$VOLUME' com $ENTRIES entradas (--force)"
else
  log "criando volume '$VOLUME'"
  docker volume create "$VOLUME" >/dev/null
fi

log "extraindo para o volume '$VOLUME'"
docker run --rm \
  -v "$VOLUME":/data \
  -v "$ARCHIVE_DIR":/backup:ro \
  alpine \
  sh -c "rm -rf /data/* /data/.[!.]* 2>/dev/null; tar xzf '/backup/$ARCHIVE_NAME' -C /data"

RESTORED="$(docker run --rm -v "$VOLUME":/data alpine sh -c 'ls -A /data | tr "\n" " "')"
log "conteúdo restaurado: $RESTORED"

cat <<EOF

Restore concluído no volume '$VOLUME'.

Para subir uma stack temporária com esses dados, numa porta local diferente da
produção (5007 em vez de 5006):

  docker run --rm -it \\
    -v $VOLUME:/data \\
    -p 127.0.0.1:5007:5006 \\
    -e TZ=America/Sao_Paulo \\
    ghcr.io/pauloh-oliveira/actual-family:\${IMAGE_TAG:?defina IMAGE_TAG}

Depois abra http://127.0.0.1:5007 , faça login e confirme que o orçamento tem
as mesmas transações. A produção só é considerada pronta depois desse ensaio.
EOF
