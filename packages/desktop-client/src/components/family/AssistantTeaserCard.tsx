import React from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

import { useNavigate } from '#hooks/useNavigate';

import { FamilyCard } from './FamilyCard';

/**
 * Entry point to the assistant. Deliberately static: opening the family
 * overview must never trigger an AI call.
 */
export function AssistantTeaserCard({ month }: { month: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();

  return (
    <FamilyCard title={t('Assistente')}>
      <View style={{ gap: 10 }}>
        <Text style={{ ...styles.smallText, color: theme.pageTextSubdued }}>
          {t('Peça uma análise do mês ao assistente.')}
        </Text>
        <Button
          variant="primary"
          onPress={() => void navigate(`/assistant?month=${month}`)}
          style={{ minHeight: 44, alignSelf: 'flex-start' }}
        >
          <Trans>Abrir assistente</Trans>
        </Button>
      </View>
    </FamilyCard>
  );
}
