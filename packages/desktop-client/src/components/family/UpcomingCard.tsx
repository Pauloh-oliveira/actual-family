import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';
import { getScheduledAmount } from '@actual-app/core/shared/schedules';

import { useDateFormat } from '#hooks/useDateFormat';
import { useFormat } from '#hooks/useFormat';
import { getSchedulesQuery, useSchedules } from '#hooks/useSchedules';

import { FamilyCard } from './FamilyCard';
import { CardStatus, MetricRow } from './familyCardParts';

const NEXT_PREVIEW_COUNT = 3;

export function UpcomingCard() {
  const { t } = useTranslation();
  const format = useFormat();
  const dateFormat = useDateFormat() || 'dd/MM/yyyy';

  const schedulesQuery = useMemo(() => getSchedulesQuery(), []);
  const { schedules, isLoading, error } = useSchedules({
    query: schedulesQuery,
  });

  const today = monthUtils.currentDay();
  const in7 = monthUtils.addDays(today, 7);
  const in30 = monthUtils.addDays(today, 30);

  const upcoming = schedules
    .filter(s => !s.completed && s.next_date && s.next_date >= today)
    .map(s => ({
      id: s.id,
      name: s.name ?? '',
      date: s.next_date,
      amount: getScheduledAmount(s._amount),
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const within7 = upcoming.filter(s => s.date <= in7);
  const within30 = upcoming.filter(s => s.date <= in30);

  const sum = (rows: typeof upcoming) =>
    rows.reduce((total, row) => total + row.amount, 0);

  return (
    <FamilyCard title={t('Próximos lançamentos')}>
      <CardStatus
        isLoading={isLoading}
        error={error}
        isEmpty={within30.length === 0}
      >
        <View>
          <MetricRow
            label={t('Próximos 7 dias')}
            value={format(sum(within7), 'financial')}
            hint={t('{{count}} lançamento(s)', { count: within7.length })}
          />
          <MetricRow
            label={t('Próximos 30 dias')}
            value={format(sum(within30), 'financial')}
            hint={t('{{count}} lançamento(s)', { count: within30.length })}
          />

          <View
            style={{
              marginTop: 8,
              paddingTop: 8,
              borderTop: `1px solid ${theme.tableBorder}`,
            }}
          >
            {within30.slice(0, NEXT_PREVIEW_COUNT).map(row => (
              <MetricRow
                key={row.id}
                label={row.name || t('(sem nome)')}
                value={format(row.amount, 'financial')}
                hint={monthUtils.format(row.date, dateFormat)}
                valueColor={
                  row.amount < 0 ? theme.numberNegative : theme.numberPositive
                }
              />
            ))}
            {within30.length > NEXT_PREVIEW_COUNT && (
              <Text
                style={{
                  ...styles.verySmallText,
                  color: theme.pageTextSubdued,
                  marginTop: 4,
                }}
              >
                {t('+{{count}} depois', {
                  count: within30.length - NEXT_PREVIEW_COUNT,
                })}
              </Text>
            )}
          </View>
        </View>
      </CardStatus>
    </FamilyCard>
  );
}
