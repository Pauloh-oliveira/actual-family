import * as monthUtils from '@actual-app/core/shared/months';
import { q } from '@actual-app/core/shared/query';
import type { Query } from '@actual-app/core/shared/query';

export type BudgetKind = 'envelope' | 'tracking';
export type AmountKind = 'income' | 'expense';

export type MonthTotalRow = number | null;

export type CategoryBreakdownRow = {
  category: string | null;
  categoryHidden: boolean | null;
  amount: number;
};

export type MonthlyTrendRow = {
  month: string;
  amount: number;
};

export type ResponsibilityRow = {
  id: string;
  amount: number;
  notes: string | null;
};

/**
 * Inclusive day range of a `yyyy-MM` month, in the `yyyy-MM-dd` form the
 * `transactions` table stores dates in.
 */
export function monthRange(month: string): { start: string; end: string } {
  const start = `${month}-01`;
  return { start, end: monthUtils.getMonthEnd(start) };
}

/**
 * Shared base for every family figure. Three decisions live here so that no
 * card can disagree with another:
 *
 * - Transfers are excluded through `payee.transfer_acct`: that is exactly how
 *   `reports/spreadsheets/filterHiddenItems.ts` defines `isTransfer`. Moving
 *   money between our own accounts is neither income nor expense.
 * - Off-budget accounts are excluded, matching `spending-spreadsheet.ts`.
 * - Split *parent* transactions need no manual filter. The transactions
 *   executor defaults to the `inline` splits option and appends
 *   `is_parent = 0` itself (`loot-core/src/server/aql/schema/executors.ts`),
 *   so parents can never double-count their children.
 */
export function familyTransactionsQuery(start: string, end: string): Query {
  return q('transactions')
    .filter({ $and: [{ date: { $gte: start } }, { date: { $lte: end } }] })
    .filter({ 'account.offbudget': false })
    .filter({ 'payee.transfer_acct': null });
}

/**
 * Signed sum of a single month. Income is stored positive, expenses negative,
 * so the caller gets an expense total that is already negative.
 */
export function monthTotalQuery(month: string, kind: AmountKind): Query {
  const { start, end } = monthRange(month);
  return familyTransactionsQuery(start, end)
    .filter({ amount: kind === 'income' ? { $gt: 0 } : { $lt: 0 } })
    .calculate({ $sum: '$amount' });
}

/** Expenses of a month grouped by category (hidden categories included). */
export function categoryBreakdownQuery(month: string): Query {
  const { start, end } = monthRange(month);
  return familyTransactionsQuery(start, end)
    .filter({ amount: { $lt: 0 } })
    .groupBy({ $id: '$category' })
    .select([
      { category: { $id: '$category' } },
      { categoryHidden: { $id: '$category.hidden' } },
      { amount: { $sum: '$amount' } },
    ]);
}

/** One signed total per month over an inclusive `yyyy-MM` range. */
export function monthlyTrendQuery(
  startMonth: string,
  endMonth: string,
  kind: AmountKind,
): Query {
  const { start } = monthRange(startMonth);
  const { end } = monthRange(endMonth);
  return familyTransactionsQuery(start, end)
    .filter({ amount: kind === 'income' ? { $gt: 0 } : { $lt: 0 } })
    .groupBy({ $month: '$date' })
    .select([{ month: { $month: '$date' } }, { amount: { $sum: '$amount' } }]);
}

/**
 * Total budgeted for a month. The budget tables key the month as the integer
 * `202608` and live in `zero_budgets` (envelope) or `reflect_budgets`
 * (tracking) — same contract as `spending-spreadsheet.ts`.
 */
export function budgetedTotalQuery(
  month: string,
  budgetType: BudgetKind,
): Query {
  return q(budgetType === 'tracking' ? 'reflect_budgets' : 'zero_budgets')
    .filter({ month: { $eq: Number(month.replace('-', '')) } })
    .calculate({ $sum: '$amount' });
}

/**
 * Raw expense rows for responsibility classification. One query instead of
 * one per tag: classification happens in JS so a transaction carrying more
 * than one tag lands in exactly one bucket instead of being counted twice.
 */
export function responsibilityRowsQuery(month: string): Query {
  const { start, end } = monthRange(month);
  return familyTransactionsQuery(start, end)
    .filter({ amount: { $lt: 0 } })
    .select(['id', 'amount', 'notes']);
}
