import React from 'react';
import type { ReactNode } from 'react';

import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

type FamilyCardProps = {
  title: ReactNode;
  children: ReactNode;
  action?: ReactNode;
};

/**
 * Frame shared by every card of the family overview, so a card that fails or
 * has no data still occupies the same slot in the grid.
 */
export function FamilyCard({ title, children, action }: FamilyCardProps) {
  return (
    <View
      style={{
        backgroundColor: theme.cardBackground,
        border: `1px solid ${theme.cardBorder}`,
        borderRadius: 8,
        padding: 12,
        minWidth: 0,
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          marginBottom: 10,
          minHeight: 24,
        }}
      >
        <View
          style={{
            fontWeight: 600,
            color: theme.pageText,
            minWidth: 0,
          }}
        >
          {title}
        </View>
        {action}
      </View>
      {children}
    </View>
  );
}
