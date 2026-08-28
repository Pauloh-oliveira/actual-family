import React from 'react';
import type { ReactNode } from 'react';
import { Trans } from 'react-i18next';

import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

import { FinancialText } from '#components/FinancialText';

type CardStatusProps = {
  isLoading: boolean;
  error?: Error;
  isEmpty: boolean;
  children: ReactNode;
};

/**
 * Uniform loading/error/empty handling. Each card renders its own status so a
 * single failing query degrades one card instead of the whole page.
 */
export function CardStatus({
  isLoading,
  error,
  isEmpty,
  children,
}: CardStatusProps) {
  if (error) {
    return (
      <Text style={{ ...styles.smallText, color: theme.errorText }}>
        <Trans>Não foi possível carregar</Trans>
      </Text>
    );
  }
  if (isLoading) {
    return (
      <Text style={{ ...styles.smallText, color: theme.pageTextSubdued }}>
        <Trans>Carregando…</Trans>
      </Text>
    );
  }
  if (isEmpty) {
    return (
      <Text style={{ ...styles.smallText, color: theme.pageTextSubdued }}>
        <Trans>Sem dados neste mês</Trans>
      </Text>
    );
  }
  return children;
}

type MetricRowProps = {
  label: ReactNode;
  value: ReactNode;
  hint?: ReactNode;
  hintColor?: string;
  valueColor?: string;
};

/** Label on the left, tabular-number value on the right. */
export function MetricRow({
  label,
  value,
  hint,
  hintColor,
  valueColor,
}: MetricRowProps) {
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'baseline',
        justifyContent: 'space-between',
        gap: 8,
        paddingBlock: 3,
        minWidth: 0,
      }}
    >
      <Text
        style={{
          ...styles.smallText,
          color: theme.pageTextSubdued,
          minWidth: 0,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {label}
      </Text>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'baseline',
          gap: 6,
          flexShrink: 0,
        }}
      >
        {hint != null && (
          <Text
            style={{
              ...styles.verySmallText,
              color: hintColor ?? theme.pageTextSubdued,
            }}
          >
            {hint}
          </Text>
        )}
        <FinancialText
          style={{ ...styles.smallText, fontWeight: 600, color: valueColor }}
        >
          {value}
        </FinancialText>
      </View>
    </View>
  );
}

/**
 * Horizontal bar. `ratio` is the share filled; anything above 1 is clamped for
 * width but colored as overspending.
 */
export function ProgressBar({ ratio }: { ratio: number | null }) {
  const filled = ratio == null ? 0 : Math.min(Math.max(ratio, 0), 1);
  const isOver = ratio != null && ratio > 1;

  return (
    <View
      style={{
        height: 8,
        borderRadius: 4,
        marginTop: 8,
        backgroundColor: theme.tableBorder,
        overflow: 'hidden',
      }}
    >
      <View
        style={{
          height: '100%',
          width: `${filled * 100}%`,
          backgroundColor: isOver ? theme.numberNegative : theme.numberPositive,
        }}
      />
    </View>
  );
}
