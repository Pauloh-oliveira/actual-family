import type { CategoryBreakdownRow } from './familyQueries';

/** Only the fields we need from `useCategories()`, so this module stays pure. */
export type NamedCategory = {
  id: string;
  name: string;
};

export type TopCategory = {
  id: string | null;
  name: string;
  amount: number;
  hidden: boolean;
  share: number;
  delta: number;
};

export const UNCATEGORIZED_LABEL = 'Sem categoria';

/**
 * Share of income that was not spent. `expenses` arrives negative, so the
 * numerator is a plain sum. Returns `null` when there is no income to divide
 * by, letting the UI print `—` instead of `NaN`/`Infinity`.
 */
export function savingsRate(income: number, expenses: number): number | null {
  if (income <= 0) {
    return null;
  }
  return (income + expenses) / income;
}

/**
 * `spent` arrives negative. `available` is what is left of the budget;
 * `percent` is `null` when nothing was budgeted, so the UI can say `—`
 * instead of dividing by zero.
 */
export function budgetUtilization(
  budgeted: number,
  spent: number,
): { available: number; percent: number | null } {
  return {
    available: budgeted + spent,
    percent: budgeted > 0 ? -spent / budgeted : null,
  };
}

/**
 * Biggest expense categories of the month, each with its share of the month's
 * expenses and the delta against the previous month. Hidden categories are
 * kept — the money was still spent — but flagged so the UI can mark them.
 */
export function topCategories(
  current: ReadonlyArray<CategoryBreakdownRow>,
  previous: ReadonlyArray<CategoryBreakdownRow>,
  categories: ReadonlyArray<NamedCategory>,
  limit = 5,
): TopCategory[] {
  const total = current.reduce((sum, row) => sum + row.amount, 0);

  const nameById = new Map(categories.map(c => [c.id, c.name]));
  const previousById = new Map(previous.map(row => [row.category, row.amount]));

  return current
    .map(row => ({
      id: row.category,
      name:
        row.category === null
          ? UNCATEGORIZED_LABEL
          : (nameById.get(row.category) ?? UNCATEGORIZED_LABEL),
      amount: row.amount,
      hidden: Boolean(row.categoryHidden),
      share: total === 0 ? 0 : row.amount / total,
      delta: row.amount - (previousById.get(row.category) ?? 0),
    }))
    .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))
    .slice(0, limit);
}
