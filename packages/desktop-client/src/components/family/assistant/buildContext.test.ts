import type { Query } from '@actual-app/core/shared/query';
import { vi } from 'vitest';

import {
  buildAssistantContext,
  monthsInPeriod,
  previousPeriod,
} from './buildContext';
import type { BuildAssistantContextOptions } from './buildContext';

// The gateway context must be built from the same queries the cards use, so
// the only thing stubbed here is the transport: `aqlQuery`. Every builder and
// selector under test is the real one. `vi.hoisted` is required because
// `vi.mock` factories run before module-level consts are initialized.
const { aqlQuery } = vi.hoisted(() => ({ aqlQuery: vi.fn() }));
vi.mock('#queries/aqlQuery', () => ({ aqlQuery }));

const CATEGORIES = [
  { id: 'cat-food', name: 'Mercado' },
  { id: 'cat-rent', name: 'Aluguel' },
];

type Serialized = {
  table: string;
  calculation: boolean;
  filterExpressions: unknown[];
  selectExpressions: unknown[];
};

/**
 * Answers each query the way the real AQL layer would: a bare scalar for
 * `calculate`, an array of rows otherwise.
 */
function respond(rows: {
  income?: number;
  expense?: number;
  budgeted?: number;
  categories?: Array<{
    category: string | null;
    categoryHidden: boolean | null;
    amount: number;
  }>;
  trendIncome?: Array<{ month: string; amount: number }>;
  trendExpense?: Array<{ month: string; amount: number }>;
  responsibility?: Array<{ id: string; amount: number; notes: string | null }>;
  payees?: Array<{ payee: string | null; amount: number }>;
}) {
  aqlQuery.mockImplementation((query: Query) => {
    const state = query.serialize() as unknown as Serialized;
    const text = JSON.stringify(state);

    if (state.table === 'zero_budgets' || state.table === 'reflect_budgets') {
      return Promise.resolve({ data: rows.budgeted ?? 0 });
    }

    if (state.calculation) {
      const isIncome = text.includes('"$gt":0');
      return Promise.resolve({
        data: isIncome ? (rows.income ?? 0) : (rows.expense ?? 0),
      });
    }

    if (JSON.stringify(state.selectExpressions).includes('notes')) {
      return Promise.resolve({ data: rows.responsibility ?? [] });
    }
    if (text.includes('$payee')) {
      return Promise.resolve({ data: rows.payees ?? [] });
    }
    if (text.includes('$month')) {
      const isIncome = text.includes('"$gt":0');
      return Promise.resolve({
        data: isIncome ? (rows.trendIncome ?? []) : (rows.trendExpense ?? []),
      });
    }
    return Promise.resolve({ data: rows.categories ?? [] });
  });
}

function build(overrides: Partial<BuildAssistantContextOptions> = {}) {
  return buildAssistantContext({
    period: { startMonth: '2026-08', endMonth: '2026-08' },
    privacyMode: 'aggregated',
    currencyCode: 'BRL',
    categories: CATEGORIES,
    budgetType: 'envelope',
    ...overrides,
  });
}

/** Every string key anywhere in the payload. */
function allKeys(value: unknown, keys: string[] = []): string[] {
  if (Array.isArray(value)) {
    for (const item of value) {
      allKeys(item, keys);
    }
  } else if (value !== null && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      keys.push(key);
      allKeys(child, keys);
    }
  }
  return keys;
}

beforeEach(() => {
  aqlQuery.mockReset();
});

describe('monthsInPeriod / previousPeriod', () => {
  test('lists the months of a period oldest first', () => {
    expect(
      monthsInPeriod({ startMonth: '2026-06', endMonth: '2026-08' }),
    ).toEqual(['2026-06', '2026-07', '2026-08']);
  });

  test('the previous period has the same length and ends right before', () => {
    expect(
      previousPeriod({ startMonth: '2026-06', endMonth: '2026-08' }),
    ).toEqual({
      startMonth: '2026-03',
      endMonth: '2026-05',
    });
  });
});

describe('buildAssistantContext', () => {
  test('period matches the requested range, inclusive', async () => {
    respond({});
    const context = await build({
      period: { startMonth: '2026-06', endMonth: '2026-08' },
    });

    expect(context.period).toEqual({ from: '2026-06-01', to: '2026-08-31' });
    expect(context.currency).toBe('BRL');
    expect(context.decimalPlaces).toBe(2);
  });

  test('an unconfigured currency is null, never an empty string or a guess', async () => {
    respond({});
    // `getCurrency('')` resolves to the "None" entry, so this is what a budget
    // without a currency preference actually produces.
    const context = await build({ currencyCode: '' });

    expect(context.currency).toBeNull();
    expect(context.decimalPlaces).toBe(2);
    expect(JSON.stringify(context)).toContain('"currency":null');
  });

  test('summary and budget reuse the phase-2 selectors', async () => {
    respond({ income: 500000, expense: -400000, budgeted: 450000 });
    const context = await build();

    expect(context.summary).toEqual({
      income: 500000,
      expenses: -400000,
      net: 100000,
      savingsRate: 0.2,
    });
    expect(context.budget).toEqual({
      budgeted: 450000,
      spent: -400000,
      available: 50000,
    });
  });

  test('savingsRate is null instead of NaN when there is no income', async () => {
    respond({ income: 0, expense: -1000 });
    expect((await build()).summary.savingsRate).toBeNull();
  });

  test('responsibility buckets always come out complete', async () => {
    respond({
      responsibility: [
        { id: 't1', amount: -1000, notes: '#resp-paulo' },
        { id: 't2', amount: -2000, notes: '#resp-paulo #resp-thayane' },
        { id: 't3', amount: -500, notes: null },
      ],
    });

    expect((await build()).responsibility).toEqual({
      paulo: -1000,
      thayane: 0,
      casal: -2000,
      'sem-classificacao': -500,
    });
  });

  test('categories carry names and the previous-period amount', async () => {
    respond({
      categories: [
        { category: 'cat-rent', categoryHidden: null, amount: -60000 },
        { category: 'cat-food', categoryHidden: null, amount: -30000 },
      ],
    });

    const { categories } = await build();
    expect(categories[0]).toEqual({
      name: 'Aluguel',
      amount: -60000,
      // Same rows are returned for the previous period by the stub.
      previousPeriodAmount: -60000,
    });
  });

  test('caps categories at 12', async () => {
    respond({
      categories: Array.from({ length: 40 }, (_unused, i) => ({
        category: `cat-${i}`,
        categoryHidden: null,
        amount: -(i + 1) * 100,
      })),
    });

    expect((await build()).categories).toHaveLength(12);
  });

  test('caps the monthly trend at 12 months and fills gaps with zero', async () => {
    respond({
      trendIncome: [{ month: '2026-08', amount: 900 }],
      trendExpense: [{ month: '2026-08', amount: -700 }],
    });

    const { monthlyTrend } = await build({
      period: { startMonth: '2024-01', endMonth: '2026-08' },
    });

    expect(monthlyTrend).toHaveLength(12);
    expect(monthlyTrend.at(-1)).toEqual({
      month: '2026-08',
      income: 900,
      expenses: -700,
    });
    expect(monthlyTrend[0].income).toBe(0);
  });

  test('the aggregated mode leaks no notes, payees or ids at any depth', async () => {
    respond({
      responsibility: [{ id: 't1', amount: -1000, notes: '#resp-paulo' }],
      categories: [
        { category: 'cat-food', categoryHidden: null, amount: -30000 },
      ],
      payees: [{ payee: 'Mercado do Zé', amount: -30000 }],
    });

    const context = await build();
    const keys = allKeys(context);

    expect(keys).not.toContain('notes');
    expect(keys).not.toContain('payee');
    expect(keys).not.toContain('payees');
    expect(keys).not.toContain('id');
    expect(keys).not.toContain('category');
    expect(keys).not.toContain('account');

    const serialized = JSON.stringify(context);
    expect(serialized).not.toContain('resp-paulo');
    expect(serialized).not.toContain('cat-food');
    expect(serialized).not.toContain('Mercado do Zé');
  });

  test('masked-payees replaces payee names with placeholders', async () => {
    respond({
      payees: [
        { payee: 'Mercado do Zé', amount: -30000 },
        { payee: 'Padaria', amount: -10000 },
      ],
    });

    const context = await build({ privacyMode: 'masked-payees' });

    expect(context.payees).toEqual([
      { name: 'Estabelecimento 1', amount: -30000 },
      { name: 'Estabelecimento 2', amount: -10000 },
    ]);
    expect(JSON.stringify(context)).not.toContain('Mercado do Zé');
  });

  test('masked-payees caps the payee list at 5 and never sends notes or ids', async () => {
    respond({
      responsibility: [{ id: 't1', amount: -1000, notes: '#resp-paulo' }],
      payees: Array.from({ length: 20 }, (_unused, i) => ({
        payee: `Loja ${i}`,
        amount: -(i + 1) * 100,
      })),
    });

    const context = await build({ privacyMode: 'masked-payees' });

    expect(context.payees).toHaveLength(5);
    const keys = allKeys(context);
    expect(keys).not.toContain('notes');
    expect(keys).not.toContain('id');
    expect(JSON.stringify(context)).not.toContain('resp-paulo');
  });

  test('full-context keeps real payee names but still no notes or ids', async () => {
    respond({
      responsibility: [{ id: 't1', amount: -1000, notes: '#resp-paulo' }],
      payees: [{ payee: 'Mercado do Zé', amount: -30000 }],
    });

    const context = await build({ privacyMode: 'full-context' });

    expect(context.payees).toEqual([{ name: 'Mercado do Zé', amount: -30000 }]);
    const keys = allKeys(context);
    expect(keys).not.toContain('notes');
    expect(keys).not.toContain('id');
  });

  test('tracking budgets read reflect_budgets', async () => {
    respond({ budgeted: 123 });
    await build({ budgetType: 'tracking' });

    const tables = aqlQuery.mock.calls.map(
      call => (call[0] as Query).serialize().table,
    );
    expect(tables).toContain('reflect_budgets');
    expect(tables).not.toContain('zero_budgets');
  });
});
