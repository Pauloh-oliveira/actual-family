import React from 'react';
import { useTranslation } from 'react-i18next';

import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';

import { useCategories } from '#hooks/useCategories';
import { useFormat } from '#hooks/useFormat';
import { useQuery } from '#hooks/useQuery';

import { FamilyCard } from './FamilyCard';
import { CardStatus, MetricRow } from './familyCardParts';
import { topCategories } from './queries/familyMetrics';
import { categoryBreakdownQuery } from './queries/familyQueries';
import type { CategoryBreakdownRow } from './queries/familyQueries';

const TOP_LIMIT = 5;

export function TopCategoriesCard({ month }: { month: string }) {
  const { t } = useTranslation();
  const format = useFormat();
  const { data: categoryViews } = useCategories();

  const currentResult = useQuery<CategoryBreakdownRow>(
    () => categoryBreakdownQuery(month),
    [month],
  );
  const previousResult = useQuery<CategoryBreakdownRow>(
    () => categoryBreakdownQuery(monthUtils.prevMonth(month)),
    [month],
  );

  const rows = topCategories(
    currentResult.data ?? [],
    previousResult.data ?? [],
    categoryViews?.list ?? [],
    TOP_LIMIT,
  );

  return (
    <FamilyCard title={t('Maiores categorias')}>
      <CardStatus
        isLoading={currentResult.isLoading}
        error={currentResult.error ?? previousResult.error}
        isEmpty={rows.length === 0}
      >
        <View>
          {rows.map(row => {
            // Expenses are negative, so a *more* negative delta means we spent
            // more than last month. The sign is spelled out as text as well as
            // colored, because color alone is not an accessible signal.
            const spentMore = row.delta < 0;
            return (
              <MetricRow
                key={row.id ?? 'uncategorized'}
                label={row.hidden ? `${row.name} ${t('(oculta)')}` : row.name}
                value={format(row.amount, 'financial')}
                valueColor={theme.numberNegative}
                hint={
                  `${(row.share * 100).toFixed(0)}% · ` +
                  (row.delta === 0
                    ? '='
                    : `${spentMore ? '+' : '−'}${format(
                        Math.abs(row.delta),
                        'financial',
                      )}`)
                }
                hintColor={
                  row.delta === 0
                    ? undefined
                    : spentMore
                      ? theme.numberNegative
                      : theme.numberPositive
                }
              />
            );
          })}
        </View>
      </CardStatus>
    </FamilyCard>
  );
}
