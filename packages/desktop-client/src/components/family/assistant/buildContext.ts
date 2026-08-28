import { getDecimalPlaces } from '@actual-app/core/shared/currencies';
import * as monthUtils from '@actual-app/core/shared/months';
import type { Query } from '@actual-app/core/shared/query';

import {
  savingsRate,
  topCategories,
} from '#components/family/queries/familyMetrics';
import type { NamedCategory } from '#components/family/queries/familyMetrics';
import {
  budgetedTotalQuery,
  calculatedTotal,
  categoryBreakdownQuery,
  monthlyTrendQuery,
  monthRange,
  monthTotalQuery,
  payeeBreakdownQuery,
  responsibilityRowsQuery,
} from '#components/family/queries/familyQueries';
import type {
  BudgetKind,
  CategoryBreakdownRow,
  MonthlyTrendRow,
  PayeeBreakdownRow,
  ResponsibilityRow,
} from '#components/family/queries/familyQueries';
import { summarizeResponsibility } from '#components/family/queries/responsibility';
import type { ResponsibleKey } from '#components/family/queries/responsibility';
import { aqlQuery } from '#queries/aqlQuery';

import type { PrivacyMode } from './useAssistantSettings';

/** Inclusive `yyyy-MM` bounds of the period the user selected. */
export type AssistantPeriod = {
  startMonth: string;
  endMonth: string;
};

export type AssistantContext = {
  period: { from: string; to: string };
  /**
   * ISO code, or `null` when the budget has no currency configured. Never a
   * guess: an empty string would make the model's unit-conversion rule
   * unexecutable, and inventing a currency is worse than admitting it is
   * unknown.
   */
  currency: string | null;
  /** How many decimals the integer amounts carry (2 for BRL/USD/EUR). */
  decimalPlaces: number;
  summary: {
    income: number;
    expenses: number;
    net: number;
    savingsRate: number | null;
  };
  budget: { budgeted: number; spent: number; available: number };
  responsibility: Record<ResponsibleKey, number>;
  categories: Array<{
    name: string;
    amount: number;
    previousPeriodAmount: number;
  }>;
  monthlyTrend: Array<{ month: string; income: number; expenses: number }>;
  payees?: Array<{ name: string; amount: number }>;
};

// Hard caps. The gateway also enforces a byte limit, but the client must not
// rely on that: a smaller context is cheaper and leaks less.
const MAX_CATEGORIES = 12;
const MAX_TREND_MONTHS = 12;
const MAX_PAYEES = 5;

/** Months of a period, oldest first. */
export function monthsInPeriod(period: AssistantPeriod): string[] {
  return monthUtils.rangeInclusive(period.startMonth, period.endMonth);
}

/** The equally long period immediately before `period`. */
export function previousPeriod(period: AssistantPeriod): AssistantPeriod {
  const length = monthsInPeriod(period).length;
  return {
    startMonth: monthUtils.subMonths(period.startMonth, length),
    endMonth: monthUtils.subMonths(period.endMonth, length),
  };
}

async function scalar(query: Query): Promise<number> {
  const { data } = await aqlQuery(query);
  return calculatedTotal(data);
}

async function rows<T>(query: Query): Promise<T[]> {
  const { data } = await aqlQuery(query);
  return Array.isArray(data) ? (data as T[]) : [];
}

async function sumOverMonths(
  months: string[],
  makeQuery: (month: string) => Query,
): Promise<number> {
  const totals = await Promise.all(months.map(m => scalar(makeQuery(m))));
  return totals.reduce((sum, value) => sum + value, 0);
}

async function categoryTotals(
  months: string[],
): Promise<CategoryBreakdownRow[]> {
  const perMonth = await Promise.all(
    months.map(m => rows<CategoryBreakdownRow>(categoryBreakdownQuery(m))),
  );

  // Fold the months of the period into one row per category.
  const merged = new Map<string | null, CategoryBreakdownRow>();
  for (const monthRows of perMonth) {
    for (const row of monthRows) {
      const existing = merged.get(row.category);
      if (existing) {
        existing.amount += row.amount;
      } else {
        merged.set(row.category, { ...row });
      }
    }
  }
  return [...merged.values()];
}

export type BuildAssistantContextOptions = {
  period: AssistantPeriod;
  privacyMode: PrivacyMode;
  currencyCode: string;
  categories: ReadonlyArray<NamedCategory>;
  budgetType: BudgetKind;
};

/**
 * Builds the JSON the assistant sends to the gateway. Every number comes from
 * the same query builders and selectors the Visão Familiar cards use, so the
 * assistant can never disagree with what the user sees on screen.
 *
 * No mode ever includes transaction notes, record ids, or account names.
 */
export async function buildAssistantContext({
  period,
  privacyMode,
  currencyCode,
  categories,
  budgetType,
}: BuildAssistantContextOptions): Promise<AssistantContext> {
  const months = monthsInPeriod(period);
  const previous = previousPeriod(period);
  const previousMonths = monthsInPeriod(previous);

  const from = monthRange(period.startMonth).start;
  const to = monthRange(period.endMonth).end;

  const [
    income,
    expenses,
    budgeted,
    currentCategories,
    previousCategories,
    trendIncome,
    trendExpenses,
    responsibilityRows,
  ] = await Promise.all([
    sumOverMonths(months, m => monthTotalQuery(m, 'income')),
    sumOverMonths(months, m => monthTotalQuery(m, 'expense')),
    sumOverMonths(months, m => budgetedTotalQuery(m, budgetType)),
    categoryTotals(months),
    categoryTotals(previousMonths),
    rows<MonthlyTrendRow>(
      monthlyTrendQuery(period.startMonth, period.endMonth, 'income'),
    ),
    rows<MonthlyTrendRow>(
      monthlyTrendQuery(period.startMonth, period.endMonth, 'expense'),
    ),
    Promise.all(
      months.map(m => rows<ResponsibilityRow>(responsibilityRowsQuery(m))),
    ),
  ]);

  const responsibility = summarizeResponsibility(
    responsibilityRows.flat().map(row => ({
      amount: row.amount,
      notes: row.notes,
    })),
  );

  const incomeByMonth = new Map(trendIncome.map(r => [r.month, r.amount]));
  const expensesByMonth = new Map(trendExpenses.map(r => [r.month, r.amount]));

  const context: AssistantContext = {
    period: { from, to },
    currency: currencyCode === '' ? null : currencyCode,
    decimalPlaces: getDecimalPlaces(currencyCode),
    summary: {
      income,
      expenses,
      net: income + expenses,
      savingsRate: savingsRate(income, expenses),
    },
    budget: {
      budgeted,
      spent: expenses,
      available: budgeted + expenses,
    },
    responsibility,
    categories: topCategories(
      currentCategories,
      previousCategories,
      categories,
      MAX_CATEGORIES,
    ).map(row => ({
      name: row.name,
      amount: row.amount,
      previousPeriodAmount: row.amount - row.delta,
    })),
    monthlyTrend: months.slice(-MAX_TREND_MONTHS).map(month => ({
      month,
      income: incomeByMonth.get(month) ?? 0,
      expenses: expensesByMonth.get(month) ?? 0,
    })),
  };

  if (privacyMode !== 'aggregated') {
    const payeeRows = await rows<PayeeBreakdownRow>(
      payeeBreakdownQuery(from, to),
    );
    context.payees = payeeRows
      .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))
      .slice(0, MAX_PAYEES)
      .map((row, index) => ({
        name:
          privacyMode === 'masked-payees'
            ? `Estabelecimento ${index + 1}`
            : (row.payee ?? 'Sem estabelecimento'),
        amount: row.amount,
      }));
  }

  return context;
}
