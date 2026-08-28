#!/usr/bin/env bash
#
# Verificação externa de produção: aplicação, gateway e headers COOP/COEP.
#
#   APP_PUBLIC_URL=https://finance.exemplo.com \
#   AI_GATEWAY_TOKEN=... ./deploy/scripts/healthcheck.sh
#
# Também aceita ler as duas variáveis de um .env:
#   set -a; . deploy/.env; set +a; ./deploy/scripts/healthcheck.sh

set -euo pipefail

log()  { printf '[%s] %s\n' "$(date '+%F %T')" "$*"; }
fail() { log "FALHOU: $*" >&2; FAILURES=$((FAILURES + 1)); }

FAILURES=0

: "${APP_PUBLIC_URL:?defina APP_PUBLIC_URL (ex.: https://finance.exemplo.com)}"
BASE="${APP_PUBLIC_URL%/}"
command -v curl >/dev/null || { log 'ERRO: curl não encontrado' >&2; exit 1; }

# 1. Aplicação
log "GET $BASE/health"
if BODY="$(curl -fsS --max-time 20 "$BASE/health")"; then
  log "  -> $BODY"
  case "$BODY" in
    *'"status":"UP"'*) ;;
    *) fail "/health não retornou {\"status\":\"UP\"}: $BODY" ;;
  esac
else
  fail "GET $BASE/health"
fi

# 2. Headers COOP/COEP — precisam aparecer EXATAMENTE UMA VEZ cada. Duplicados
#    quebram o app com SharedArrayBufferMissing.
log "HEAD $BASE/"
if HEADERS="$(curl -fsSI --max-time 20 "$BASE/")"; then
  for header in cross-origin-opener-policy cross-origin-embedder-policy; do
    COUNT="$(printf '%s\n' "$HEADERS" | tr -d '\r' | grep -ci "^${header}:" || true)"
    if [[ "$COUNT" == '1' ]]; then
      log "  -> $header: 1 ocorrência"
    else
      fail "$header apareceu $COUNT vez(es); esperado exatamente 1"
    fi
  done
else
  fail "HEAD $BASE/"
fi

# 3. Gateway de IA (só quando há token; /custom-api/health não exige auth, mas
#    mandamos o token para exercitar o caminho real do cliente).
if [[ -n "${AI_GATEWAY_TOKEN:-}" ]]; then
  log "GET $BASE/custom-api/health"
  if BODY="$(curl -fsS --max-time 20 -H "x-family-token: $AI_GATEWAY_TOKEN" "$BASE/custom-api/health")"; then
    log "  -> $BODY"
    case "$BODY" in
      *'"status":"ok"'*) ;;
      *) fail "/custom-api/health não retornou {\"status\":\"ok\"}: $BODY" ;;
    esac
  else
    fail "GET $BASE/custom-api/health"
  fi
else
  log 'AI_GATEWAY_TOKEN não definido; pulando a checagem do gateway'
fi

if (( FAILURES > 0 )); then
  log "$FAILURES verificação(ões) falharam"
  exit 1
fi

log 'OK: todas as verificações passaram'
