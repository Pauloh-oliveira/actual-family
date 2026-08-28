#!/usr/bin/env bash
# Teste de regressão da retenção do backup.
#
# Extrai a função prune() REAL do backup.sh e a exercita com nomes sintéticos,
# sem tocar em docker nem em backups de verdade. Rode depois de qualquer
# mexida em backup.sh:
#
#   ./deploy/scripts/backup-retention.test.sh
set -euo pipefail

HERE="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
SCRIPT="${1:-$HERE/backup.sh}"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

BACKUP_DIR="$TMP"
log() { printf '  %s\n' "$*"; }

# Recorta apenas a função prune do script real.
sed -n '/^prune() {$/,/^}$/p' "$SCRIPT" > "$TMP/prune.bash"
[[ -s "$TMP/prune.bash" ]] || { echo 'FALHOU: prune() não encontrada'; exit 1; }
# shellcheck disable=SC1090
source "$TMP/prune.bash"

cd "$TMP"
for i in $(seq -w 1 10); do
  touch -d "2026-08-$i 03:10" "actual-2026-08-$i-0310.tar.gz"
done
for i in 02 09 16 23 30; do
  touch -d "2026-08-$i 03:10" "actual-2026-08-$i-0310-weekly.tar.gz"
done
for i in 03 04 05 06 07 08 09; do
  touch -d "2026-$i-01 03:10" "actual-2026-$i-01-0310-monthly.tar.gz"
done

count() { find "$TMP" -maxdepth 1 -type f -name "$1" -printf '.' | wc -c; }

echo "antes:  diarias=$(count 'actual-????-??-??-????.tar.gz') semanais=$(count '*-weekly.tar.gz') mensais=$(count '*-monthly.tar.gz')"

prune 'actual-????-??-??-????.tar.gz'         7 'diaria'

# Independência: a poda diária não pode ter tocado em NENHUMA cópia com
# sufixo, mesmo as de datas mais antigas que as diárias removidas.
W_AFTER_DAILY=$(find "$TMP" -maxdepth 1 -type f -name '*-weekly.tar.gz' -printf '.' | wc -c)
M_AFTER_DAILY=$(find "$TMP" -maxdepth 1 -type f -name '*-monthly.tar.gz' -printf '.' | wc -c)
[[ "$W_AFTER_DAILY" == 5 ]] || { echo "FALHOU: poda diária mexeu nas semanais ($W_AFTER_DAILY de 5)"; exit 1; }
[[ "$M_AFTER_DAILY" == 7 ]] || { echo "FALHOU: poda diária mexeu nas mensais ($M_AFTER_DAILY de 7)"; exit 1; }
echo '  independência: poda diária preservou 5 semanais e 7 mensais'

prune 'actual-????-??-??-????-weekly.tar.gz'  4 'semanal'
prune 'actual-????-??-??-????-monthly.tar.gz' 6 'mensal'
D=$(count 'actual-????-??-??-????.tar.gz'); W=$(count '*-weekly.tar.gz'); M=$(count '*-monthly.tar.gz')
echo "depois: diarias=$D semanais=$W mensais=$M"

fail=0
[[ "$D" == 7 ]] || { echo "FALHOU: esperava 7 diarias, veio $D"; fail=1; }
[[ "$W" == 4 ]] || { echo "FALHOU: esperava 4 semanais, veio $W"; fail=1; }
[[ "$M" == 6 ]] || { echo "FALHOU: esperava 6 mensais, veio $M"; fail=1; }

# As mantidas devem ser as MAIS NOVAS.
newest_daily="$(find "$TMP" -maxdepth 1 -name 'actual-????-??-??-????.tar.gz' -printf '%f\n' | sort | tail -1)"
oldest_daily="$(find "$TMP" -maxdepth 1 -name 'actual-????-??-??-????.tar.gz' -printf '%f\n' | sort | head -1)"
[[ "$newest_daily" == 'actual-2026-08-10-0310.tar.gz' ]] || { echo "FALHOU: mais nova diaria = $newest_daily"; fail=1; }
[[ "$oldest_daily" == 'actual-2026-08-04-0310.tar.gz' ]] || { echo "FALHOU: mais antiga diaria mantida = $oldest_daily"; fail=1; }

# A poda diaria nao pode ter tocado nas semanais/mensais de datas coincidentes.
# As semanais mantidas devem ser as 4 mais novas (09,16,23,30 de agosto).
for keepw in 09 16 23 30; do
  [[ -f "$TMP/actual-2026-08-$keepw-0310-weekly.tar.gz" ]] \
    || { echo "FALHOU: semanal de $keepw/08 deveria ter sido mantida"; fail=1; }
done
[[ ! -f "$TMP/actual-2026-08-02-0310-weekly.tar.gz" ]] \
  || { echo 'FALHOU: semanal mais antiga (02/08) deveria ter saído'; fail=1; }

(( fail == 0 )) && echo 'OK: retencao diaria/semanal/mensal correta e independente'
exit "$fail"
