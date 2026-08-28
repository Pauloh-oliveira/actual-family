import React, { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';

import { useSyncAndDownloadMutation } from '#accounts';
import { MOBILE_NAV_HEIGHT } from '#components/mobile/MobileNavTabs';
import { PullToRefresh } from '#components/mobile/PullToRefresh';
import { Page } from '#components/Page';

import { AssistantTeaserCard } from './AssistantTeaserCard';
import { BudgetUtilizationCard } from './BudgetUtilizationCard';
import { FamilyMonthPicker } from './FamilyMonthPicker';
import { MonthSummaryCard } from './MonthSummaryCard';
import { ResponsibilityCard } from './ResponsibilityCard';
import { TopCategoriesCard } from './TopCategoriesCard';
import { TrendCard } from './TrendCard';
import { UpcomingCard } from './UpcomingCard';

export function FamilyOverview() {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const [month, setMonth] = useState(monthUtils.currentMonth());

  const syncAndDownload = useSyncAndDownloadMutation();
  const onRefresh = useCallback(async () => {
    syncAndDownload.mutate({});
  }, [syncAndDownload]);

  const cards = (
    <View
      aria-label={t('Cartões da visão familiar')}
      style={{
        display: 'grid',
        gridTemplateColumns: isNarrowWidth
          ? '1fr'
          : 'repeat(auto-fit, minmax(320px, 1fr))',
        gap: 12,
        // Keep the last card clear of the mobile bottom nav.
        paddingBottom: isNarrowWidth ? MOBILE_NAV_HEIGHT + 16 : 16,
      }}
    >
      <MonthSummaryCard month={month} />
      <BudgetUtilizationCard month={month} />
      <ResponsibilityCard month={month} />
      <TopCategoriesCard month={month} />
      <TrendCard month={month} />
      <UpcomingCard />
      <AssistantTeaserCard month={month} />
    </View>
  );

  return (
    <Page header={t('Visão Familiar')}>
      <FamilyMonthPicker month={month} onChange={setMonth} />
      {isNarrowWidth ? (
        <PullToRefresh onRefresh={onRefresh}>{cards}</PullToRefresh>
      ) : (
        cards
      )}
    </Page>
  );
}
