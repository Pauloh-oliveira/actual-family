import { useCallback, useState } from 'react';

export type PrivacyMode = 'aggregated' | 'masked-payees' | 'full-context';

export const PRIVACY_MODES: ReadonlyArray<PrivacyMode> = [
  'aggregated',
  'masked-payees',
  'full-context',
];

const TOKEN_KEY = 'family.aiGatewayToken';
const PRIVACY_KEY = 'family.aiPrivacyMode';

function isPrivacyMode(value: string | null): value is PrivacyMode {
  return value !== null && (PRIVACY_MODES as string[]).includes(value);
}

/**
 * Assistant-only settings kept in `localStorage`. Deliberately *not* Actual
 * synced prefs: that would mean editing `SyncedPrefs` in loot-core, and the
 * gateway token is a device-local secret that has no business syncing.
 */
export function useAssistantSettings() {
  const [token, setTokenState] = useState(
    () => localStorage.getItem(TOKEN_KEY) ?? '',
  );
  const [privacyMode, setPrivacyModeState] = useState<PrivacyMode>(() => {
    const stored = localStorage.getItem(PRIVACY_KEY);
    return isPrivacyMode(stored) ? stored : 'aggregated';
  });

  const setToken = useCallback((next: string) => {
    if (next === '') {
      localStorage.removeItem(TOKEN_KEY);
    } else {
      localStorage.setItem(TOKEN_KEY, next);
    }
    setTokenState(next);
  }, []);

  const setPrivacyMode = useCallback((next: PrivacyMode) => {
    localStorage.setItem(PRIVACY_KEY, next);
    setPrivacyModeState(next);
  }, []);

  return { token, setToken, privacyMode, setPrivacyMode };
}
