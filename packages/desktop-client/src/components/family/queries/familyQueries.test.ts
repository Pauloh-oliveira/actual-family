import {
  budgetedTotalQuery,
  categoryBreakdownQuery,
  familyTransactionsQuery,
  monthlyTrendQuery,
  monthRange,
  monthTotalQuery,
  responsibilityRowsQuery,
} from './familyQueries';

describe('monthRange', () => {
  test('covers the whole month inclusively', () => {
    expect(monthRange('2026-08')).toEqual({
      start: '2026-08-01',
      end: '2026-08-31',
    });
  });

  test('handles a leap February', () => {
    expect(monthRange('2024-02').end).toBe('2024-02-29');
  });
});

describe('familyTransactionsQuery', () => {
  const serialized = familyTransactionsQuery(
    '2026-08-01',
    '2026-08-31',
  ).serializeAsString();

  test('excludes transfers', () => {
    expect(serialized).toContain('transfer_acct');
  });

  test('excludes off-budget accounts', () => {
    expect(serialized).toContain('offbudget');
  });

  test('bounds the date range on both ends', () => {
    expect(serialized).toContain('2026-08-01');
    expect(serialized).toContain('2026-08-31');
  });
});

describe('monthTotalQuery', () => {
  test('income only sums positive amounts', () => {
    const state = monthTotalQuery('2026-08', 'income').serialize();
    expect(state.calculation).toBe(true);
    expect(JSON.stringify(state.filterExpressions)).toContain('"$gt":0');
  });

  test('expense only sums negative amounts', () => {
    expect(
      JSON.stringify(monthTotalQuery('2026-08', 'expense').serialize()),
    ).toContain('"$lt":0');
  });

  test('keeps the shared transfer and off-budget guards', () => {
    const serialized = monthTotalQuery(
      '2026-08',
      'expense',
    ).serializeAsString();
    expect(serialized).toContain('transfer_acct');
    expect(serialized).toContain('offbudget');
  });
});

describe('categoryBreakdownQuery', () => {
  const state = categoryBreakdownQuery('2026-08').serialize();

  test('groups by category', () => {
    expect(JSON.stringify(state.groupExpressions)).toContain('$category');
  });

  test('selects amount, category and hidden flag', () => {
    const selects = JSON.stringify(state.selectExpressions);
    expect(selects).toContain('categoryHidden');
    expect(selects).toContain('$sum');
  });

  test('keeps the shared transfer and off-budget guards', () => {
    const serialized = categoryBreakdownQuery('2026-08').serializeAsString();
    expect(serialized).toContain('transfer_acct');
    expect(serialized).toContain('offbudget');
  });
});

describe('monthlyTrendQuery', () => {
  test('spans from the first day of the start month to the last of the end month', () => {
    const serialized = monthlyTrendQuery(
      '2026-03',
      '2026-08',
      'expense',
    ).serializeAsString();
    expect(serialized).toContain('2026-03-01');
    expect(serialized).toContain('2026-08-31');
  });

  test('groups by month', () => {
    expect(
      JSON.stringify(
        monthlyTrendQuery('2026-03', '2026-08', 'income').serialize()
          .groupExpressions,
      ),
    ).toContain('$month');
  });
});

describe('budgetedTotalQuery', () => {
  test('envelope budgets come from zero_budgets with an integer month', () => {
    const state = budgetedTotalQuery('2026-08', 'envelope').serialize();
    expect(state.table).toBe('zero_budgets');
    expect(JSON.stringify(state.filterExpressions)).toContain('202608');
  });

  test('tracking budgets come from reflect_budgets', () => {
    expect(budgetedTotalQuery('2026-08', 'tracking').serialize().table).toBe(
      'reflect_budgets',
    );
  });
});

describe('responsibilityRowsQuery', () => {
  const state = responsibilityRowsQuery('2026-08').serialize();

  test('selects the notes needed for tag classification', () => {
    expect(state.selectExpressions).toEqual(['id', 'amount', 'notes']);
  });

  test('is not an aggregate query', () => {
    expect(state.calculation).toBe(false);
  });

  test('keeps the shared transfer and off-budget guards', () => {
    const serialized = responsibilityRowsQuery('2026-08').serializeAsString();
    expect(serialized).toContain('transfer_acct');
    expect(serialized).toContain('offbudget');
  });
});
