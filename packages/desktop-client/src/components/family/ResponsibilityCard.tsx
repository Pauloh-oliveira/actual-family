import React from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

import { useFormat } from '#hooks/useFormat';
import { useNavigate } from '#hooks/useNavigate';
import { useQuery } from '#hooks/useQuery';

import { FamilyCard } from './FamilyCard';
import { CardStatus, MetricRow } from './familyCardParts';
import { responsibilityRowsQuery } from './queries/familyQueries';
import type { ResponsibilityRow } from './queries/familyQueries';
import {
  RESPONSIBLE_KEYS,
  summarizeResponsibility,
} from './queries/responsibility';
import type { ResponsibleKey } from './queries/responsibility';

export function ResponsibilityCard({ month }: { month: string }) {
  const { t } = useTranslation();
  const format = useFormat();
  const navigate = useNavigate();

  const { data, isLoading, error } = useQuery<ResponsibilityRow>(
    () => responsibilityRowsQuery(month),
    [month],
  );

  const rows = data ?? [];
  const totals = summarizeResponsibility(rows);
  const monthTotal =
    totals.paulo + totals.thayane + totals.casal + totals['sem-classificacao'];

  const labels: Record<ResponsibleKey, string> = {
    paulo: t('Paulo'),
    thayane: t('Thayane'),
    casal: t('Casal'),
    'sem-classificacao': t('Sem classificação'),
  };

  return (
    <FamilyCard
      title={t('Responsabilidade')}
      action={
        totals['sem-classificacao'] !== 0 ? (
          <Button
            variant="bare"
            onPress={() => void navigate('/tags')}
            style={{ minHeight: 44, paddingInline: 8, flexShrink: 0 }}
          >
            <span style={{ ...styles.smallText, color: theme.pageTextLink }}>
              <Trans>Como classificar</Trans>
            </span>
          </Button>
        ) : undefined
      }
    >
      <CardStatus
        isLoading={isLoading}
        error={error}
        isEmpty={rows.length === 0}
      >
        <View>
          {RESPONSIBLE_KEYS.map(key => (
            <MetricRow
              key={key}
              label={labels[key]}
              value={format(totals[key], 'financial')}
              hint={
                monthTotal === 0
                  ? undefined
                  : `${((totals[key] / monthTotal) * 100).toFixed(0)}%`
              }
              valueColor={
                key === 'sem-classificacao' && totals[key] !== 0
                  ? theme.warningText
                  : undefined
              }
            />
          ))}
        </View>
      </CardStatus>
    </FamilyCard>
  );
}
