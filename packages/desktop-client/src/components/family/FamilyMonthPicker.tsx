import React from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import {
  SvgCheveronLeft,
  SvgCheveronRight,
} from '@actual-app/components/icons/v1';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';

import { useLocale } from '#hooks/useLocale';

type FamilyMonthPickerProps = {
  month: string;
  onChange: (month: string) => void;
};

// Minimum comfortable touch target on mobile.
const TOUCH_SIZE = 44;

export function FamilyMonthPicker({ month, onChange }: FamilyMonthPickerProps) {
  const { t } = useTranslation();
  const locale = useLocale();

  const isAtCurrentMonth = month >= monthUtils.currentMonth();

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
        paddingBlock: 8,
      }}
    >
      <Button
        variant="bare"
        aria-label={t('Mês anterior')}
        onPress={() => onChange(monthUtils.prevMonth(month))}
        style={{ width: TOUCH_SIZE, height: TOUCH_SIZE, flexShrink: 0 }}
      >
        <SvgCheveronLeft style={{ width: 20, height: 20 }} />
      </Button>

      <Text
        style={{
          ...styles.mediumText,
          fontWeight: 600,
          color: theme.pageText,
          textAlign: 'center',
          textTransform: 'capitalize',
          minWidth: 0,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {monthUtils.nameForMonth(`${month}-01`, locale)}
      </Text>

      <Button
        variant="bare"
        aria-label={t('Próximo mês')}
        isDisabled={isAtCurrentMonth}
        onPress={() => onChange(monthUtils.nextMonth(month))}
        style={{ width: TOUCH_SIZE, height: TOUCH_SIZE, flexShrink: 0 }}
      >
        <SvgCheveronRight style={{ width: 20, height: 20 }} />
      </Button>
    </View>
  );
}
