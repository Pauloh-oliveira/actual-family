/**
 * Importa extratos bancários já normalizados para o orçamento no servidor.
 *
 * Lê um JSON produzido fora daqui (parsing de OFX/PDF) e usa a API oficial
 * `@actual-app/api`, para não reimplementar dedupe, criação de payee nem a
 * mecânica de transferência.
 *
 * Duas coisas importantes:
 *
 * 1. **Dedupe.** Lançamentos regulares vão por `importTransactions`, que casa
 *    `imported_id` (o FITID do OFX) e ignora o que já existe. Rodar duas vezes
 *    não duplica nada.
 *
 * 2. **Transferências.** Só UM lado de cada par é enviado, com o payee de
 *    transferência da conta destino e `runTransfers: true`. O Actual cria o
 *    espelho na outra conta e liga os dois por `transfer_id`
 *    (`loot-core/src/server/transactions/transfer.ts`). Enviar os dois lados
 *    duplicaria o valor.
 *
 * Uso:
 *   ACTUAL_SERVER_URL=https://... ACTUAL_PASSWORD=... ACTUAL_SYNC_ID=... \
 *   node deploy/scripts/import-statements.mjs /tmp/actual-import.json [--dry-run]
 */
import { mkdtempSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// A API oficial é CommonJS; `createRequire` a carrega de dentro deste ESM.
// O import por pacote resolve a condição `default` do `exports`, que aponta
// para `packages/api/dist/index.js`.
//
// Esse arquivo precisa ser o BUNDLE do vite (`yarn build:api`). Cuidado: um
// `yarn typecheck` posterior roda `tsgo -b`, que reemite o mesmo caminho como
// JS não-empacotado ainda importando o TypeScript de `loot-core` — e aí o
// require falha com MODULE_NOT_FOUND apontando para um `.ts`. Em vez de
// despejar a stack, explicamos o que fazer.
const require = createRequire(import.meta.url);

let api;
try {
  api = require('@actual-app/api');
} catch (err) {
  if (String(err?.message ?? '').includes('loot-core')) {
    console.error(
      'ERRO: @actual-app/api não está empacotado.\n' +
        '      Rode `yarn build:api` e execute este script de novo.\n' +
        '      (um `yarn typecheck` depois do build desfaz o bundle)',
    );
    process.exit(1);
  }
  throw err;
}

const [payloadPath] = process.argv.slice(2).filter(a => !a.startsWith('--'));
const DRY = process.argv.includes('--dry-run');

const serverURL = process.env.ACTUAL_SERVER_URL;
const password = process.env.ACTUAL_PASSWORD;
const syncId = process.env.ACTUAL_SYNC_ID;

for (const [k, v] of Object.entries({
  ACTUAL_SERVER_URL: serverURL,
  ACTUAL_PASSWORD: password,
  ACTUAL_SYNC_ID: syncId,
})) {
  if (!v) {
    console.error(`ERRO: defina ${k}`);
    process.exit(1);
  }
}
if (!payloadPath) {
  console.error('ERRO: informe o caminho do JSON de importação');
  process.exit(1);
}

const payload = JSON.parse(readFileSync(payloadPath, 'utf8'));
const log = (...a) => console.log(...a);

const dataDir = mkdtempSync(join(tmpdir(), 'actual-import-'));

async function main() {
  log(`servidor: ${serverURL}`);
  log(`dataDir temporário: ${dataDir}`);

  await api.init({ dataDir, serverURL, password });
  await api.downloadBudget(syncId);
  log(`orçamento ${syncId} baixado`);

  // --- categorias -----------------------------------------------------------
  const existingGroups = await api.getCategoryGroups();
  const catId = new Map(); // nome da categoria -> id

  for (const g of existingGroups) {
    for (const c of g.categories ?? []) {
      catId.set(c.name, c.id);
    }
  }

  for (const group of payload.categoryGroups) {
    let g = existingGroups.find(x => x.name === group.name);
    if (!g) {
      const id = await api.createCategoryGroup({
        name: group.name,
        is_income: group.is_income,
      });
      g = { id, name: group.name, categories: [] };
      log(`  grupo criado: ${group.name}`);
    }
    for (const name of group.categories) {
      if (catId.has(name)) continue;
      const id = await api.createCategory({
        name,
        group_id: g.id,
        is_income: group.is_income,
      });
      catId.set(name, id);
    }
  }
  log(`categorias disponíveis: ${catId.size}`);

  // --- contas ---------------------------------------------------------------
  const existingAccounts = await api.getAccounts();
  const acctId = new Map();
  for (const a of existingAccounts) acctId.set(a.name, a.id);

  for (const acc of payload.accounts) {
    if (acctId.has(acc.name)) {
      log(`  conta já existe: ${acc.name}`);
      continue;
    }
    const id = await api.createAccount(
      { name: acc.name, offbudget: false },
      acc.startingBalance,
    );
    acctId.set(acc.name, id);

    // `createAccount` data a transação de saldo inicial em HOJE. Isso joga o
    // valor dentro do mês corrente e infla a receita do mês — foi exatamente o
    // que aconteceu na primeira importação (+769,90 em agosto). O saldo inicial
    // tem de ficar ANTES do primeiro lançamento do extrato.
    if (acc.startingBalance !== 0 && acc.firstDate) {
      const before = new Date(`${acc.firstDate}T00:00:00Z`);
      before.setUTCDate(before.getUTCDate() - 1);
      const stamp = before.toISOString().slice(0, 10);

      const txs = await api.getTransactions(id, '1900-01-01', '2999-12-31');
      const sb = txs.find(t => t.starting_balance_flag);
      if (sb) {
        await api.updateTransaction(sb.id, { date: stamp });
        log(`  saldo inicial de ${acc.name} redatado para ${stamp}`);
      }
    }

    log(
      `  conta criada: ${acc.name} (saldo inicial ${(acc.startingBalance / 100).toFixed(2)})`,
    );
  }

  // payees de transferência: a conta ganha um payee com transfer_acct = id dela
  const payees = await api.getPayees();
  const transferPayee = new Map(); // nome da conta -> id do payee de transferência
  for (const [name, id] of acctId) {
    const p = payees.find(x => x.transfer_acct === id);
    if (p) transferPayee.set(name, p.id);
  }
  log(
    `payees de transferência encontrados: ${transferPayee.size}/${acctId.size}`,
  );

  if (DRY) {
    log('\n--dry-run: nada foi importado');
    await api.shutdown();
    return;
  }

  // --- lançamentos regulares ------------------------------------------------
  let added = 0;
  let ignored = 0;
  for (const acc of payload.accounts) {
    const id = acctId.get(acc.name);
    const txns = acc.regular.map(t => ({
      date: t.date,
      amount: t.amount,
      payee_name: t.payee_name,
      notes: t.notes,
      imported_id: t.imported_id,
      cleared: t.cleared,
      category: catId.get(t.category_name) ?? null,
    }));
    const res = await api.importTransactions(id, txns);
    added += res.added?.length ?? 0;
    ignored += res.updated?.length ?? 0;
    log(
      `  ${acc.name}: ${res.added?.length ?? 0} novos, ${txns.length - (res.added?.length ?? 0)} já existentes`,
    );
  }

  // --- transferências (um lado por par) -------------------------------------
  //
  // `addTransactions` NÃO deduplica: ele insere o que receber. Como precisamos
  // dele (é o único caminho com `runTransfers`), a idempotência é nossa:
  // gravamos `imported_id` na transferência e, antes de inserir, conferimos os
  // `imported_id` que já existem na conta. Sem isso, rodar o script duas vezes
  // duplica cada transferência E o espelho que o Actual cria.
  let xfers = 0;
  let xfersSkipped = 0;
  for (const acc of payload.accounts) {
    if (!acc.transfers.length) continue;
    const id = acctId.get(acc.name);

    const existing = new Set(
      (await api.getTransactions(id, '1900-01-01', '2999-12-31'))
        .map(t => t.imported_id)
        .filter(Boolean),
    );

    for (const t of acc.transfers) {
      if (existing.has(t.imported_id)) {
        xfersSkipped += 1;
        continue;
      }
      const dest = transferPayee.get(t.xfer_to);
      if (!dest) {
        throw new Error(`sem payee de transferência para ${t.xfer_to}`);
      }
      await api.addTransactions(
        id,
        [
          {
            date: t.date,
            amount: t.amount,
            payee: dest,
            notes: t.notes,
            imported_id: t.imported_id,
            cleared: t.cleared,
          },
        ],
        { runTransfers: true },
      );
      xfers += 1;
    }
    log(
      `  ${acc.name}: ${acc.transfers.length} transferências (${xfers} novas nesta conta acumuladas, ${xfersSkipped} já existentes)`,
    );
  }

  log(`\nregulares importados: ${added} (ignorados por dedupe: ${ignored})`);
  log(
    `transferências criadas: ${xfers} (+${xfers} espelhos automáticos), já existentes: ${xfersSkipped}`,
  );

  // --- conferência de saldos ------------------------------------------------
  log('\nsaldos:');
  let allOk = true;
  for (const acc of payload.accounts) {
    const id = acctId.get(acc.name);
    const bal = await api.getAccountBalance(id);
    const ok = bal === acc.declaredBalance;
    allOk &&= ok;
    log(
      `  ${acc.name}: app ${(bal / 100).toFixed(2)} | extrato ${(acc.declaredBalance / 100).toFixed(2)} ${ok ? 'OK' : 'DIVERGE'}`,
    );
  }

  await api.sync();
  log('\nsync enviado ao servidor');
  await api.shutdown();

  if (!allOk) {
    console.error('\nERRO: algum saldo divergiu do extrato');
    process.exit(1);
  }
  log('todos os saldos conferem com os extratos');
}

main().catch(async err => {
  console.error('FALHOU:', err?.message ?? err);
  try {
    await api.shutdown();
  } catch {
    // já pode estar desligado
  }
  process.exit(1);
});
