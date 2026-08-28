import React from 'react';
import { useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
} from 'recharts';

import { useFormat } from '#hooks/useFormat';
import { useLocale } from '#hooks/useLocale';
import { useQuery } from '#hooks/useQuery';

import { FamilyCard } from './FamilyCard';
import { CardStatus } from './familyCardParts';
import { monthlyTrendQuery } from './queries/familyQueries';
import type { MonthlyTrendRow } from './queries/familyQueries';

const TREND_MONTHS = 6;
const CHART_HEIGHT = 180;

export function TrendCard({ month }: { month: string }) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const locale = useLocale();
  const format = useFormat();

  const startMonth = monthUtils.subMonths(month, TREND_MONTHS - 1);

  const incomeResult = useQuery<MonthlyTrendRow>(
    () => monthlyTrendQuery(startMonth, month, 'income'),
    [startMonth, month],
  );
  const expenseResult = useQuery<MonthlyTrendRow>(
    () => monthlyTrendQuery(startMonth, month, 'expense'),
    [startMonth, month],
  );

  // `$month` grouping only returns months that actually have transactions, so
  // build the axis from the requested range and fill the gaps with zero.
  const incomeByMonth = new Map(
    (incomeResult.data ?? []).map(row => [row.month, row.amount]),
  );
  const expenseByMonth = new Map(
    (expenseResult.data ?? []).map(row => [row.month, row.amount]),
  );

  const data = monthUtils.rangeInclusive(startMonth, month).map(m => {
    const income = incomeByMonth.get(m) ?? 0;
    const expenses = expenseByMonth.get(m) ?? 0;
    return {
      month: m,
      label: monthUtils.nameForMonth(`${m}-01`, locale).slice(0, 3),
      // Bar heights stay in the internal integer unit so no assumption about
      // the currency's decimal places leaks in; `useFormat` handles display.
      income,
      // Expenses are stored negative; plot them as positive height next to
      // income so the two bars are visually comparable.
      expenses: -expenses,
      net: income + expenses,
    };
  });

  const hasAnyValue = data.some(d => d.income !== 0 || d.expenses !== 0);

  return (
    <FamilyCard title={t('Tendência (6 meses)')}>
      <CardStatus
        isLoading={incomeResult.isLoading || expenseResult.isLoading}
        error={incomeResult.error ?? expenseResult.error}
        isEmpty={!hasAnyValue}
      >
        <View style={{ height: CHART_HEIGHT, width: '100%' }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={data}
              margin={{ top: 4, right: 4, left: 4, bottom: 0 }}
            >
              <CartesianGrid stroke={theme.tableBorder} vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fill: theme.pageTextSubdued, fontSize: 11 }}
                tickLine={false}
                axisLine={{ stroke: theme.tableBorder }}
              />
              <Tooltip
                formatter={value => format(Number(value), 'financial')}
                contentStyle={{
                  backgroundColor: theme.cardBackground,
                  border: `1px solid ${theme.cardBorder}`,
                  borderRadius: 6,
                  color: theme.pageText,
                }}
              />
              {!isNarrowWidth && <Legend wrapperStyle={{ fontSize: 11 }} />}
              <Bar
                dataKey="income"
                name={t('Receitas')}
                fill={theme.numberPositive}
                radius={[2, 2, 0, 0]}
              />
              <Bar
                dataKey="expenses"
                name={t('Despesas')}
                fill={theme.numberNegative}
                radius={[2, 2, 0, 0]}
              />
              <Bar
                dataKey="net"
                name={t('Saldo')}
                fill={theme.pageTextSubdued}
                radius={[2, 2, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </View>
      </CardStatus>
    </FamilyCard>
  );
}
