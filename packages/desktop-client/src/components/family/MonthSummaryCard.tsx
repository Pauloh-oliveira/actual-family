import React from 'react';
import { useTranslation } from 'react-i18next';

import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

import { useFormat } from '#hooks/useFormat';
import { useQuery } from '#hooks/useQuery';

import { FamilyCard } from './FamilyCard';
import { CardStatus, MetricRow } from './familyCardParts';
import { savingsRate } from './queries/familyMetrics';
import { calculatedTotal, monthTotalQuery } from './queries/familyQueries';

export function MonthSummaryCard({ month }: { month: string }) {
  const { t } = useTranslation();
  const format = useFormat();

  const incomeResult = useQuery<number>(
    () => monthTotalQuery(month, 'income'),
    [month],
  );
  const expenseResult = useQuery<number>(
    () => monthTotalQuery(month, 'expense'),
    [month],
  );

  const income = calculatedTotal(incomeResult.data);
  const expenses = calculatedTotal(expenseResult.data);
  const net = income + expenses;
  const rate = savingsRate(income, expenses);

  return (
    <FamilyCard title={t('Resumo do mês')}>
      <CardStatus
        isLoading={incomeResult.isLoading || expenseResult.isLoading}
        error={incomeResult.error ?? expenseResult.error}
        isEmpty={income === 0 && expenses === 0}
      >
        <View>
          <MetricRow
            label={t('Receitas')}
            value={format(income, 'financial')}
            valueColor={theme.numberPositive}
          />
          <MetricRow
            label={t('Despesas')}
            value={format(expenses, 'financial')}
            valueColor={theme.numberNegative}
          />
          <MetricRow
            label={t('Saldo')}
            value={format(net, 'financial')}
            valueColor={net < 0 ? theme.numberNegative : theme.numberPositive}
          />
          <MetricRow
            label={t('Taxa de poupança')}
            value={
              rate == null
                ? '—'
                : `${(rate * 100).toFixed(1).replace('.', ',')}%`
            }
            valueColor={
              rate != null && rate < 0 ? theme.numberNegative : undefined
            }
          />
        </View>
      </CardStatus>
    </FamilyCard>
  );
}
