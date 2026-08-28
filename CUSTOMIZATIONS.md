# Customizações do fork `actual-family`

Registro de tudo que este fork adiciona ou altera em relação ao upstream
`actualbudget/actual`. Cada entrada segue o mesmo formato para que uma
atualização de upstream possa ser avaliada lendo só este arquivo.

Branch de trabalho: `custom/main`. A `master` é espelho do upstream e só
recebe `git reset --hard upstream/master`.

---

## Convenções do fork

- **Status**: ativo
- **Área upstream alterada**: nenhuma (só convenção)
- **Core alterado**: não
- **DB alterado**: não
- **Arquivos principais**: este arquivo, `.gitignore` (bloco final `# actual-family`)
- **Objetivo**: fixar as regras que todas as customizações seguem, para
  minimizar conflito em merges de upstream.
- **Dependências**: nenhuma nova
- **Risco de conflito**: baixo
- **Notas de atualização**: as decisões abaixo são normativas.

Decisões:

1. **Namespace do cliente**: todo componente nosso vive em
   `packages/desktop-client/src/components/family/`. Componentes ficam em
   `.tsx` (importáveis por `#components/family/<Nome>`, pelo alias
   `#components/*` já existente em `packages/desktop-client/package.json`);
   módulos `.ts` internos (queries, helpers, tipos) são importados por caminho
   relativo dentro da própria pasta. **Não** criar `src/custom/` nem
   `src/family/`: exigiria novas entradas em `imports` do `package.json` e no
   `tsconfig`, aumentando o conflito com upstream sem ganho.
2. **Serviços fora do cliente** vivem em `custom-services/`, fora do glob de
   workspaces do yarn (`packages/*`), sem entrar no lockfile.
3. **Sem feature flag própria.** O tipo `FeatureFlag` vive em
   `packages/loot-core/src/types/prefs.ts` e o default em
   `#hooks/useFeatureFlag`; criar uma flag exigiria editar `loot-core` sem
   ganho numa instância de duas pessoas. As páginas novas estão sempre
   visíveis.
4. **i18n**: `packages/desktop-client/locale` está no `.gitignore` (as
   traduções vêm de fora do repo) e as chaves upstream são frases em inglês
   natural. Todas as strings visíveis nossas são escritas **direto em pt-BR
   dentro de `t()`/`Trans`** (`useTranslation` de `react-i18next`), o que
   satisfaz a regra de lint `actual/no-untranslated-strings` e renderiza
   literalmente em qualquer idioma. Nunca criar arquivos em
   `packages/desktop-client/locale`.
5. **Valores monetários** são inteiros na unidade interna do Actual em toda a
   camada de dados; formatação só na apresentação, via `useFormat()`
   (`#hooks/useFormat`). Números soltos ficam dentro de `FinancialText`
   (`#components/FinancialText`), conforme `AGENTS.md`.
6. **Estilo**: objetos de estilo inline com `theme`
   (`@actual-app/components/theme`), `styles`, `View`, `Text`, `Button` da
   component library. Sem nova biblioteca de UI, datas ou gráficos:
   `recharts`, `date-fns` e `usehooks-ts` já são dependências de
   `@actual-app/web`.
7. **Alvo de toque mobile**: qualquer elemento clicável nosso tem no mínimo
   44×44 px; conteúdo de página termina com `paddingBottom` ≥
   `MOBILE_NAV_HEIGHT + 16` quando `isNarrowWidth`, para não ficar sob a
   bottom nav.
8. **Tags de responsabilidade**: `#resp-paulo`, `#resp-thayane`,
   `#resp-casal`. O quarto estado, `sem-classificacao`, é **derivado** —
   nunca gravado em nota nenhuma.
9. **Commits**: `feat(family): …`, `feat(ai): …`, `chore(deploy): …`. Não
   abrir PR para o upstream.

---

## Visão Familiar

- **Status**: ativo
- **Área upstream alterada**: roteamento e navegação do `desktop-client`
- **Core alterado**: não
- **DB alterado**: não
- **Arquivos principais**:
  - novos: `packages/desktop-client/src/components/family/` (`FamilyOverview.tsx`,
    `FamilyMonthPicker.tsx`, `FamilyCard.tsx`, `MonthSummaryCard.tsx`,
    `BudgetUtilizationCard.tsx`, `ResponsibilityCard.tsx`,
    `TopCategoriesCard.tsx`, `TrendCard.tsx`, `UpcomingCard.tsx`,
    `AssistantTeaserCard.tsx`, `queries/*`)
  - upstream tocados: `packages/desktop-client/src/components/FinancesApp.tsx`,
    `packages/desktop-client/src/components/sidebar/PrimaryButtons.tsx`,
    `packages/desktop-client/src/components/mobile/MobileNavTabs.tsx`,
    `packages/desktop-client/package.json` (uma entrada em `imports`:
    `"#components/family/queries/*": "./src/components/family/queries/*.ts"`).
    Essa entrada é obrigatória: a regra de lint `actual/prefer-subpath-imports`
    proíbe importar `../queries/...` de dentro de `family/assistant/`, e o
    coringa `#components/*` do upstream só resolve `.tsx`. Seguimos o mesmo
    padrão que o upstream já usa para módulos `.ts` sob `components/`
    (ex.: `#components/mobile/utils`, `#components/budget/util`).
- **Objetivo**: página `/family` mobile-first com números determinísticos do
  mês (receitas, despesas, saldo, taxa de poupança, uso do orçamento,
  divisão por responsável, maiores categorias, tendência de 6 meses e
  próximos lançamentos).
- **Dependências**: nenhuma nova (usa `recharts`, já presente)
- **Risco de conflito**: baixo nos arquivos novos; médio nos três arquivos
  upstream — cada um recebe apenas inserções (uma rota, um item de sidebar,
  uma aba de bottom nav).
- **Notas de atualização**: ao atualizar o upstream, conferir se o array
  `navTabs` de `MobileNavTabs.tsx`, a lista de `<Item>` de
  `PrimaryButtons.tsx` e os **dois** blocos `<Routes>` de `FinancesApp.tsx`
  continuam existindo. Todo cálculo financeiro está em
  `family/queries/*.ts` e é coberto por testes `vitest` — rodar
  `yarn workspace @actual-app/web test --run src/components/family` após
  qualquer merge.

---

## Assistente financeiro (IA)

- **Status**: ativo
- **Área upstream alterada**: roteamento e navegação do `desktop-client`,
  `packages/desktop-client/vite.config.mts` (proxy de desenvolvimento)
- **Core alterado**: não
- **DB alterado**: não
- **Arquivos principais**:
  - novos: `packages/desktop-client/src/components/family/assistant/`
    (`AssistantPage.tsx`, `gatewayClient.ts`, `useAssistantSettings.ts`,
    `buildContext.ts`), `custom-services/finance-ai-gateway/`
  - upstream tocados: os quatro de "Visão Familiar" + `vite.config.mts`
- **Objetivo**: página `/assistant` que envia um contexto financeiro
  **agregado e anônimo** a um gateway próprio; a chave do provedor de IA
  nunca sai do container do gateway.
- **Dependências**: nenhuma nova no cliente (`react-markdown` já presente);
  o gateway é ESM puro sem dependências.
- **Risco de conflito**: baixo. O bloco `proxy` em `vite.config.mts` é a
  única alteração de build.
- **Notas de atualização**: o cliente só conhece o caminho relativo
  `/custom-api`; em desenvolvimento o proxy do Vite resolve para
  `localhost:3100`, em produção o reverse proxy faz o mesmo mapeamento.
  Nenhuma configuração do gateway entra no bundle. O token
  `x-family-token` é um segredo compartilhado guardado em `localStorage`
  (`family.aiGatewayToken`) — não é a chave do provedor.

---

## Infra de produção e backup

- **Status**: ativo
- **Área upstream alterada**: `sync-server.Dockerfile` (uma linha `COPY`)
- **Core alterado**: não
- **DB alterado**: não
- **Arquivos principais**: `deploy/docker-compose.prod.yml`,
  `deploy/.env.example`, `deploy/reverse-proxy/*`, `deploy/scripts/*`,
  `deploy/README.md`; upstream tocado: `sync-server.Dockerfile`
- **Objetivo**: publicar a imagem do fork (tag imutável de SHA) sob HTTPS e
  garantir backup diário com cópia fora da VPS e restore testado.
- **Dependências**: Docker + Compose na VPS
- **Risco de conflito**: nenhum no diretório `deploy/`; baixo no
  `sync-server.Dockerfile` (uma linha acrescentada).
- **Notas de atualização**:
  - **Bug de upstream corrigido aqui.** O estágio `deps` do
    `sync-server.Dockerfile` copia os `package.json` workspace por workspace e
    **esqueceu `packages/vite-plugin-peggy`**, que `packages/api` e
    `packages/loot-core` declaram como `@actual-app/vite-plugin-peggy@workspace:*`.
    Sem ele o `yarn install` do build falha com
    `Workspace not found (@actual-app/vite-plugin-peggy@workspace:*)` e a
    imagem não sai. Ao atualizar o upstream, conferir se eles já corrigiram
    (nesse caso a nossa linha fica redundante e pode sair) e se algum
    workspace novo com `workspace:*` precisa da mesma linha.
  - A imagem é construída pelo `sync-server.Dockerfile` da raiz — se o
    upstream renomeá-lo, ajustar `deploy/README.md`.
  - **O gateway publica `127.0.0.1:3100`**, ao contrário do plano original
    (que o queria sem porta nenhuma). Motivo: o Caddy que já atende 80/443 na
    VPS roda em `network_mode: host` e não resolve nomes de serviço do
    compose. Loopback preserva a propriedade que importava (inalcançável de
    fora). Se o proxy passar a rodar dentro da rede `family`, remover o bloco
    `ports` e apontar para `ai-gateway:3100`.
  - **E2EE do budget está desligada no MVP.** Se for ligada, nada muda no
    gateway (ele nunca lê o budget); o único impacto é o restore, que passará
    a exigir a senha de criptografia — registrar aqui quando/se for ativada.
