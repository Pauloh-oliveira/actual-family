import React from 'react';
import { useTranslation } from 'react-i18next';

import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

import { useFormat } from '#hooks/useFormat';
import { useQuery } from '#hooks/useQuery';
import { useSyncedPref } from '#hooks/useSyncedPref';

import { FamilyCard } from './FamilyCard';
import { CardStatus, MetricRow, ProgressBar } from './familyCardParts';
import { budgetUtilization } from './queries/familyMetrics';
import {
  budgetedTotalQuery,
  calculatedTotal,
  monthTotalQuery,
} from './queries/familyQueries';
import type { BudgetKind } from './queries/familyQueries';

export function BudgetUtilizationCard({ month }: { month: string }) {
  const { t } = useTranslation();
  const format = useFormat();

  const [budgetTypePref] = useSyncedPref('budgetType');
  const budgetType: BudgetKind =
    budgetTypePref === 'tracking' ? 'tracking' : 'envelope';

  const budgetedResult = useQuery<number>(
    () => budgetedTotalQuery(month, budgetType),
    [month, budgetType],
  );
  const spentResult = useQuery<number>(
    () => monthTotalQuery(month, 'expense'),
    [month],
  );

  const budgeted = calculatedTotal(budgetedResult.data);
  const spent = calculatedTotal(spentResult.data);
  const { available, percent } = budgetUtilization(budgeted, spent);

  return (
    <FamilyCard title={t('Uso do orçamento')}>
      <CardStatus
        isLoading={budgetedResult.isLoading || spentResult.isLoading}
        error={budgetedResult.error ?? spentResult.error}
        isEmpty={budgeted === 0 && spent === 0}
      >
        <View>
          <MetricRow
            label={t('Orçado')}
            value={format(budgeted, 'financial')}
          />
          <MetricRow
            label={t('Gasto')}
            value={format(spent, 'financial')}
            valueColor={theme.numberNegative}
          />
          <MetricRow
            label={t('Disponível')}
            value={format(available, 'financial')}
            valueColor={
              available < 0 ? theme.numberNegative : theme.numberPositive
            }
          />
          <MetricRow
            label={t('Utilizado')}
            value={
              percent == null
                ? '—'
                : `${(percent * 100).toFixed(1).replace('.', ',')}%`
            }
            valueColor={
              percent != null && percent > 1 ? theme.numberNegative : undefined
            }
          />
          <ProgressBar ratio={percent} />
        </View>
      </CardStatus>
    </FamilyCard>
  );
}
