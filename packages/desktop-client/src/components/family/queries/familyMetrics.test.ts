import { budgetUtilization, savingsRate, topCategories } from './familyMetrics';
import type { CategoryBreakdownRow } from './familyQueries';

const CATEGORIES = [
  { id: 'cat-food', name: 'Mercado' },
  { id: 'cat-rent', name: 'Aluguel' },
  { id: 'cat-fun', name: 'Lazer' },
];

function row(
  category: string | null,
  amount: number,
  categoryHidden = false,
): CategoryBreakdownRow {
  return { category, amount, categoryHidden };
}

describe('savingsRate', () => {
  test('is the unspent share of income', () => {
    expect(savingsRate(500000, -400000)).toBeCloseTo(0.2);
  });

  test('is null when there is no income to divide by', () => {
    expect(savingsRate(0, -100000)).toBeNull();
    expect(savingsRate(-100, -100000)).toBeNull();
  });

  test('goes negative when expenses exceed income', () => {
    expect(savingsRate(100000, -150000)).toBeCloseTo(-0.5);
  });
});

describe('budgetUtilization', () => {
  test('reports what is left and the used share', () => {
    expect(budgetUtilization(400000, -300000)).toEqual({
      available: 100000,
      percent: 0.75,
    });
  });

  test('reports overspending as a negative available and percent above 1', () => {
    const { available, percent } = budgetUtilization(100000, -150000);
    expect(available).toBe(-50000);
    expect(percent).toBeCloseTo(1.5);
  });

  test('percent is null when nothing was budgeted', () => {
    expect(budgetUtilization(0, -150000)).toEqual({
      available: -150000,
      percent: null,
    });
  });
});

describe('topCategories', () => {
  test('sorts by magnitude, computes share and cuts at the limit', () => {
    const result = topCategories(
      [
        row('cat-food', -30000),
        row('cat-rent', -60000),
        row('cat-fun', -10000),
      ],
      [],
      CATEGORIES,
      2,
    );

    expect(result.map(c => c.name)).toEqual(['Aluguel', 'Mercado']);
    expect(result[0].share).toBeCloseTo(0.6);
    expect(result[1].share).toBeCloseTo(0.3);
  });

  test('labels a null category and keeps ties stable by input order', () => {
    const result = topCategories(
      [row('cat-food', -20000), row(null, -20000)],
      [],
      CATEGORIES,
    );

    expect(result.map(c => c.name)).toEqual(['Mercado', 'Sem categoria']);
    expect(result[1].id).toBeNull();
  });

  test('delta is the full amount when the category is absent last month', () => {
    const result = topCategories(
      [row('cat-food', -20000)],
      [row('cat-rent', -60000)],
      CATEGORIES,
    );

    expect(result[0].delta).toBe(-20000);
  });

  test('delta compares against the same category last month', () => {
    const result = topCategories(
      [row('cat-food', -20000)],
      [row('cat-food', -50000)],
      CATEGORIES,
    );

    expect(result[0].delta).toBe(30000);
  });

  test('keeps hidden categories and flags them', () => {
    const result = topCategories(
      [row('cat-food', -20000, true)],
      [],
      CATEGORIES,
    );

    expect(result[0].hidden).toBe(true);
  });

  test('share is zero instead of NaN when the month has no expenses', () => {
    expect(topCategories([row('cat-food', 0)], [], CATEGORIES)[0].share).toBe(
      0,
    );
  });
});
