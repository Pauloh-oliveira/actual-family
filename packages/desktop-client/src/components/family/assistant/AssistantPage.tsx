import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import Markdown from 'react-markdown';
import { useSearchParams } from 'react-router';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { Input } from '@actual-app/components/input';
import { Select } from '@actual-app/components/select';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';

import type { BudgetKind } from '#components/family/queries/familyQueries';
import { MOBILE_NAV_HEIGHT } from '#components/mobile/MobileNavTabs';
import { Page } from '#components/Page';
import { useCategories } from '#hooks/useCategories';
import { useFormat } from '#hooks/useFormat';
import { useSyncedPref } from '#hooks/useSyncedPref';

import { buildAssistantContext } from './buildContext';
import type { AssistantContext, AssistantPeriod } from './buildContext';
import { GatewayError, postChat } from './gatewayClient';
import type { ChatMessage } from './gatewayClient';
import { PRIVACY_MODES, useAssistantSettings } from './useAssistantSettings';
import type { PrivacyMode } from './useAssistantSettings';

type PeriodKey =
  | 'this-month'
  | 'last-month'
  | 'last-3'
  | 'last-6'
  | 'this-year'
  | 'custom';

type Bubble =
  | { kind: 'user'; content: string }
  | { kind: 'assistant'; content: string }
  | { kind: 'error'; code: string; content: string };

const TOUCH_HEIGHT = 44;

function resolvePeriod(key: PeriodKey, anchorMonth: string): AssistantPeriod {
  switch (key) {
    case 'this-month':
      return { startMonth: anchorMonth, endMonth: anchorMonth };
    case 'last-month': {
      const previous = monthUtils.prevMonth(anchorMonth);
      return { startMonth: previous, endMonth: previous };
    }
    case 'last-3':
      return {
        startMonth: monthUtils.subMonths(anchorMonth, 2),
        endMonth: anchorMonth,
      };
    case 'last-6':
      return {
        startMonth: monthUtils.subMonths(anchorMonth, 5),
        endMonth: anchorMonth,
      };
    case 'this-year':
      return {
        startMonth: `${anchorMonth.slice(0, 4)}-01`,
        endMonth: anchorMonth,
      };
    case 'custom':
    default:
      return { startMonth: anchorMonth, endMonth: anchorMonth };
  }
}

export function AssistantPage() {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const [searchParams] = useSearchParams();
  const format = useFormat();
  const { data: categoryViews } = useCategories();
  const [budgetTypePref] = useSyncedPref('budgetType');
  const { token, setToken, privacyMode, setPrivacyMode } =
    useAssistantSettings();

  const monthParam = searchParams.get('month');
  const anchorMonth = useMemo(
    () =>
      monthParam && /^\d{4}-\d{2}$/.test(monthParam)
        ? monthParam
        : monthUtils.currentMonth(),
    [monthParam],
  );

  const [periodKey, setPeriodKey] = useState<PeriodKey>('this-month');
  const [customStart, setCustomStart] = useState(anchorMonth);
  const [customEnd, setCustomEnd] = useState(anchorMonth);
  const [tokenDraft, setTokenDraft] = useState(token);
  const [question, setQuestion] = useState('');
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
  const [isSending, setSending] = useState(false);
  const [lastContext, setLastContext] = useState<AssistantContext | null>(null);
  const [showContext, setShowContext] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const period = useMemo<AssistantPeriod>(
    () =>
      periodKey === 'custom'
        ? {
            startMonth: customStart <= customEnd ? customStart : customEnd,
            endMonth: customStart <= customEnd ? customEnd : customStart,
          }
        : resolvePeriod(periodKey, anchorMonth),
    [anchorMonth, customEnd, customStart, periodKey],
  );

  const budgetType: BudgetKind =
    budgetTypePref === 'tracking' ? 'tracking' : 'envelope';

  const errorMessage = useCallback(
    (code: string, retryAfterSeconds?: number) => {
      switch (code) {
        case 'unauthorized':
          return t('Token inválido. Confira o token do gateway abaixo.');
        case 'rate_limited':
          return t(
            'Limite de perguntas atingido. Tente novamente em {{seconds}} segundos.',
            { seconds: retryAfterSeconds ?? 60 },
          );
        case 'timeout':
          return t('O assistente demorou demais para responder.');
        case 'provider_unconfigured':
          return t('O gateway está sem chave de IA configurada.');
        case 'context_too_large':
          return t('O contexto ficou grande demais. Escolha um período menor.');
        case 'offline':
          return t('Não foi possível falar com o gateway.');
        default:
          return t('O provedor de IA falhou. Tente novamente.');
      }
    },
    [t],
  );

  const ask = useCallback(
    async (rawMessage: string) => {
      const message = rawMessage.trim();
      if (message === '' || isSending) {
        return;
      }

      if (token === '') {
        setBubbles(prev => [
          ...prev,
          {
            kind: 'error',
            code: 'unauthorized',
            content: t('Salve o token do gateway antes de perguntar.'),
          },
        ]);
        return;
      }

      const history: ChatMessage[] = bubbles
        .filter(b => b.kind !== 'error')
        .map(b => ({
          role: b.kind === 'user' ? 'user' : 'assistant',
          content: b.content,
        }));

      setBubbles(prev => [...prev, { kind: 'user', content: message }]);
      setQuestion('');
      setSending(true);

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const context = await buildAssistantContext({
          period,
          privacyMode,
          currencyCode: format.currency.code,
          categories: categoryViews?.list ?? [],
          budgetType,
        });
        setLastContext(context);

        const response = await postChat(
          { message, context, conversation: history },
          { token, signal: controller.signal },
        );

        setBubbles(prev => [
          ...prev,
          { kind: 'assistant', content: response.answer },
        ]);
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') {
          // The user cancelled; nothing to report.
        } else if (error instanceof GatewayError) {
          setBubbles(prev => [
            ...prev,
            {
              kind: 'error',
              code: error.code,
              content: errorMessage(error.code, error.retryAfterSeconds),
            },
          ]);
        } else {
          setBubbles(prev => [
            ...prev,
            {
              kind: 'error',
              code: 'provider_error',
              content: errorMessage('provider_error'),
            },
          ]);
        }
      } finally {
        abortRef.current = null;
        setSending(false);
      }
    },
    [
      bubbles,
      budgetType,
      categoryViews,
      errorMessage,
      format,
      isSending,
      period,
      privacyMode,
      t,
      token,
    ],
  );

  const suggestions = [
    t('Onde gastamos mais este mês?'),
    t('O que mudou em relação ao mês anterior?'),
    t('Estamos dentro do orçamento?'),
    t('Como está a divisão entre nós dois?'),
    t('Qual a nossa taxa de poupança?'),
    t('O que posso cortar sem doer muito?'),
  ];

  const lastError = bubbles.at(-1);
  const canRetry =
    lastError?.kind === 'error' && bubbles.some(b => b.kind === 'user');

  return (
    <Page header={t('Assistente')}>
      <View
        style={{
          gap: 12,
          paddingBottom: isNarrowWidth ? MOBILE_NAV_HEIGHT + 16 : 16,
        }}
      >
        <View style={{ gap: 8 }}>
          <Text style={{ ...styles.smallText, color: theme.pageTextSubdued }}>
            {t('Período analisado')}
          </Text>
          <Select
            value={periodKey}
            onChange={value => setPeriodKey(value as PeriodKey)}
            options={[
              ['this-month', t('Este mês')],
              ['last-month', t('Mês anterior')],
              ['last-3', t('Últimos 3 meses')],
              ['last-6', t('Últimos 6 meses')],
              ['this-year', t('Este ano')],
              ['custom', t('Período personalizado')],
            ]}
            style={{ minHeight: TOUCH_HEIGHT }}
          />
          {periodKey === 'custom' && (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Input
                aria-label={t('Mês inicial')}
                value={customStart}
                onChangeValue={setCustomStart}
                placeholder="AAAA-MM"
                style={{ minHeight: TOUCH_HEIGHT, flex: 1 }}
              />
              <Input
                aria-label={t('Mês final')}
                value={customEnd}
                onChangeValue={setCustomEnd}
                placeholder="AAAA-MM"
                style={{ minHeight: TOUCH_HEIGHT, flex: 1 }}
              />
            </View>
          )}
          <Text
            style={{ ...styles.verySmallText, color: theme.pageTextSubdued }}
          >
            {period.startMonth === period.endMonth
              ? period.startMonth
              : `${period.startMonth} → ${period.endMonth}`}
          </Text>
        </View>

        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: 8,
          }}
        >
          {suggestions.map(suggestion => (
            <Button
              key={suggestion}
              variant="bare"
              isDisabled={isSending}
              onPress={() => void ask(suggestion)}
              style={{
                minHeight: TOUCH_HEIGHT,
                paddingInline: 10,
                border: `1px solid ${theme.cardBorder}`,
                borderRadius: 999,
              }}
            >
              <span style={styles.smallText}>{suggestion}</span>
            </Button>
          ))}
        </View>

        <View
          aria-label={t('Conversa com o assistente')}
          style={{ gap: 8, minHeight: 60 }}
        >
          {bubbles.length === 0 && (
            <Text style={{ ...styles.smallText, color: theme.pageTextSubdued }}>
              {t('Escolha uma sugestão ou escreva sua pergunta.')}
            </Text>
          )}
          {bubbles.map((bubble, index) => (
            <View
              key={index}
              style={{
                alignSelf: bubble.kind === 'user' ? 'flex-end' : 'flex-start',
                maxWidth: '92%',
                padding: 10,
                borderRadius: 8,
                backgroundColor:
                  bubble.kind === 'error'
                    ? theme.errorBackground
                    : theme.cardBackground,
                border: `1px solid ${
                  bubble.kind === 'error' ? theme.errorBorder : theme.cardBorder
                }`,
              }}
            >
              {bubble.kind === 'assistant' ? (
                <View style={styles.smallText}>
                  <Markdown>{bubble.content}</Markdown>
                </View>
              ) : (
                <Text
                  style={{
                    ...styles.smallText,
                    color:
                      bubble.kind === 'error' ? theme.errorText : undefined,
                  }}
                >
                  {bubble.content}
                </Text>
              )}
            </View>
          ))}
          {isSending && (
            <View
              style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}
            >
              <Text
                style={{ ...styles.smallText, color: theme.pageTextSubdued }}
              >
                <Trans>Analisando…</Trans>
              </Text>
              <Button
                variant="bare"
                onPress={() => abortRef.current?.abort()}
                style={{ minHeight: TOUCH_HEIGHT, paddingInline: 10 }}
              >
                <Trans>Cancelar</Trans>
              </Button>
            </View>
          )}
          {canRetry && !isSending && (
            <Button
              variant="normal"
              onPress={() => {
                const lastUser = [...bubbles]
                  .reverse()
                  .find(b => b.kind === 'user');
                if (lastUser) {
                  void ask(lastUser.content);
                }
              }}
              style={{ minHeight: TOUCH_HEIGHT, alignSelf: 'flex-start' }}
            >
              <Trans>Tentar novamente</Trans>
            </Button>
          )}
        </View>

        <View
          style={{
            flexDirection: 'row',
            gap: 8,
            ...(isNarrowWidth
              ? {
                  position: 'sticky',
                  bottom: MOBILE_NAV_HEIGHT,
                  backgroundColor: theme.mobilePageBackground,
                  paddingBlock: 8,
                }
              : {}),
          }}
        >
          <Input
            aria-label={t('Sua pergunta')}
            value={question}
            onChangeValue={setQuestion}
            onEnter={() => void ask(question)}
            placeholder={t('Pergunte sobre suas finanças…')}
            style={{ flex: 1, minHeight: TOUCH_HEIGHT }}
          />
          <Button
            variant="primary"
            isDisabled={isSending || question.trim() === ''}
            onPress={() => void ask(question)}
            style={{ minHeight: TOUCH_HEIGHT, minWidth: TOUCH_HEIGHT }}
          >
            <Trans>Enviar</Trans>
          </Button>
        </View>

        <View
          style={{
            gap: 8,
            borderTop: `1px solid ${theme.cardBorder}`,
            paddingTop: 12,
          }}
        >
          <Text style={{ ...styles.smallText, fontWeight: 600 }}>
            {t('Privacidade da análise')}
          </Text>
          <Select
            value={privacyMode}
            onChange={value => setPrivacyMode(value as PrivacyMode)}
            options={PRIVACY_MODES.map(mode => [
              mode,
              mode === 'aggregated'
                ? t('Só números agregados')
                : mode === 'masked-payees'
                  ? t('Estabelecimentos anonimizados')
                  : t('Estabelecimentos reais'),
            ])}
            style={{ minHeight: TOUCH_HEIGHT }}
          />
          <Text
            style={{ ...styles.verySmallText, color: theme.pageTextSubdued }}
          >
            {t(
              'Nenhum modo envia notas, identificadores, nomes de conta ou transações individuais.',
            )}
          </Text>

          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            <Input
              aria-label={t('Token do gateway')}
              type="password"
              value={tokenDraft}
              onChangeValue={setTokenDraft}
              placeholder={t('Token do gateway')}
              style={{ flex: 1, minHeight: TOUCH_HEIGHT }}
            />
            <Button
              variant="normal"
              onPress={() => setToken(tokenDraft.trim())}
              style={{ minHeight: TOUCH_HEIGHT }}
            >
              <Trans>Salvar token</Trans>
            </Button>
          </View>

          <Button
            variant="bare"
            onPress={() => setShowContext(show => !show)}
            style={{ minHeight: TOUCH_HEIGHT, alignSelf: 'flex-start' }}
          >
            <span style={{ ...styles.smallText, color: theme.pageTextLink }}>
              <Trans>Ver dados enviados</Trans>
            </span>
          </Button>
          {showContext && (
            <View
              aria-label={t('Dados enviados ao assistente')}
              style={{
                backgroundColor: theme.cardBackground,
                border: `1px solid ${theme.cardBorder}`,
                borderRadius: 6,
                padding: 8,
                maxHeight: 300,
                overflow: 'auto',
              }}
            >
              <pre
                style={{
                  ...styles.verySmallText,
                  margin: 0,
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                }}
              >
                {lastContext
                  ? JSON.stringify(lastContext, null, 2)
                  : t('Nenhuma pergunta enviada ainda.')}
              </pre>
            </View>
          )}
        </View>
      </View>
    </Page>
  );
}
