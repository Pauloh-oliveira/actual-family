# Runbook de produção — actual-family

VPS: `169.58.2.244` (Ubuntu 24.04, Docker + Compose já instalados).
Diretório de deploy na VPS: `/opt/actual-family`.

O domínio real **não** aparece neste repositório. Ele vive apenas em
`APP_PUBLIC_URL`, dentro do `deploy/.env` da VPS, e no bloco de site do
reverse proxy. Nos exemplos usamos `finance.exemplo.com`.

---

## 1. Imagem

A imagem sai do `sync-server.Dockerfile` da **raiz** do repositório — é o
único que compila o cliente web e o servidor num único `docker build`. Os
Dockerfiles em `packages/sync-server/docker/` esperam um build prévio.

A tag é sempre o SHA curto do commit. `latest` nunca é usada no compose: um
deploy precisa ser reproduzível.

```bash
cd /opt/actual-family
SHA=$(git rev-parse --short HEAD)
docker build -f sync-server.Dockerfile \
  -t "ghcr.io/pauloh-oliveira/actual-family:$SHA" .
```

Publicar no GHCR (opcional; exige um token com escopo `write:packages`, que o
token atual do `gh` não tem):

```bash
gh auth token | docker login ghcr.io -u Pauloh-oliveira --password-stdin
docker push "ghcr.io/pauloh-oliveira/actual-family:$SHA"
```

Sem o push, a imagem existe apenas nesta VPS. Isso funciona, mas perder a VPS
significa reconstruir a partir do commit — que é justamente o que a tag de SHA
garante ser possível.

## 2. `.env`

```bash
cd /opt/actual-family
cp deploy/.env.example deploy/.env
chmod 600 deploy/.env
```

Preencher obrigatoriamente:

| Variável              | Valor                                                                |
| --------------------- | -------------------------------------------------------------------- |
| `IMAGE_TAG`           | o `$SHA` do passo 1                                                  |
| `APP_PUBLIC_URL`      | `https://<subdominio-real>`                                          |
| `AI_GATEWAY_TOKEN`    | `openssl rand -hex 24` — segredo compartilhado entre as duas pessoas |
| `OPENCODE_GO_API_KEY` | chave do OpenCode Go; nunca sai do container do gateway              |

## 3. Subir a stack

```bash
docker compose -f deploy/docker-compose.prod.yml up -d
docker compose -f deploy/docker-compose.prod.yml ps
curl -fsS http://127.0.0.1:5006/health          # {"status":"UP"}
curl -fsS http://127.0.0.1:3100/health          # {"status":"ok",...}
```

Os dois containers publicam **somente em `127.0.0.1`**. Nada é exposto na
internet sem passar pelo reverse proxy.

## 4. Reverse proxy

Descubra o que já atende 80/443 antes de mexer:

```bash
ss -tlnp | grep -E ':(80|443)\b'
docker ps --format '{{.Names}} {{.Image}} {{.Ports}}'
```

Quatro ramos:

- **Caddy** — é o caso desta VPS. Um container `caddy:2-alpine` em
  `network_mode: host`, com o Caddyfile em bind mount de
  `/root/hermes-deploy/caddy/Caddyfile`. Acrescente o bloco de
  `deploy/reverse-proxy/Caddyfile.example` ao fim daquele arquivo e recarregue:
  ```bash
  docker exec caddy caddy reload --config /etc/caddy/Caddyfile
  ```
  Por estar na rede do host, o Caddy só alcança `127.0.0.1` — não resolve
  nomes de serviço do compose. É por isso que o `ai-gateway` publica
  `127.0.0.1:3100`.
- **Nginx** — use `deploy/reverse-proxy/nginx-actual.conf.example`. Atenção à
  ordem obrigatória `proxy_hide_header` **antes** de `add_header` para
  COOP/COEP.
- **Traefik** — use `deploy/reverse-proxy/traefik-labels.example.yml`. Nesse
  ramo remova os blocos `ports` do compose: o Traefik fala pela rede Docker.
- **Nada em 80/443** — instale o Caddy (TLS automático) e use o mesmo
  Caddyfile de exemplo.

Regras válidas em qualquer ramo:

- `/` → `127.0.0.1:5006`
- `/custom-api/*` → gateway, **com o prefixo removido**
- HTTP → HTTPS
- upload sem limite de tamanho
- COOP/COEP/Origin-Agent-Cluster exatamente **uma vez** cada. O sync-server já
  os envia; duplicar quebra o app com `SharedArrayBufferMissing`.

## 5. DNS e firewall

- Registro `A` do subdomínio → `169.58.2.244` (e `AAAA` se houver IPv6).
  O DNS de `cybermesh.dev` está na Hostinger (`*.dns-parking.com`) e **não**
  tem wildcard: cada subdomínio precisa do seu registro.
- `ufw` já libera apenas 22/80/443 (+22000 do Syncthing). Não abrir 5006 nem
  3100 — ambos ficam em loopback.

## 6. Verificação

```bash
set -a; . deploy/.env; set +a
./deploy/scripts/healthcheck.sh
```

Checa `/health` (`{"status":"UP"}`), `/custom-api/health` (`{"status":"ok"}`) e
que COOP/COEP aparecem exatamente uma vez. Depois, no navegador: login, abrir
o orçamento, criar/editar/excluir uma transação de teste, abrir Budget,
Reports, Visão Familiar e Assistente; e conferir num segundo dispositivo que a
transação aparece após o sync.

De fora da VPS, isto **deve** falhar (porta não exposta):

```bash
curl -s --max-time 5 http://169.58.2.244:5006/health
```

## 7. Backup

### Na VPS — `/etc/cron.d`, com o fuso fixado

**O host da VPS está em `Europe/Berlin`, não em `America/Sao_Paulo`.** Sem
fixar o fuso, `10 3` seria 03:10 de Berlim — noite do dia anterior no Brasil.
O `TZ=America/Sao_Paulo` dos containers não afeta o cron do host. Por isso o
arquivo de cron traz `CRON_TZ`:

```bash
install -o root -g root -m 644 deploy/cron/actual-family /etc/cron.d/actual-family
```

Modo 644 e sem bit de execução: o cron **ignora** arquivos executáveis em
`/etc/cron.d`. Não use `crontab -e` para isso.

O script para o container por poucos segundos (consistência do SQLite), tara o
volume para `/var/backups/actual-family/` e religa — com `trap`, religa até se
o tar falhar. Retenção: 7 diários, 4 semanais (cópia de domingo) e 6 mensais
(cópia do dia 01); cada classe é podada isoladamente.

### Na workstation — systemd user timer

Esta workstation é Arch/CachyOS **sem cron instalado** (`cronie` ausente), mas
já usa unidades de usuário do systemd. O equivalente fiel do `10 4 * * *`:

```bash
install -m 644 deploy/systemd/actual-family-offsite.{service,timer} \
  ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now actual-family-offsite.timer
systemctl --user list-timers actual-family-offsite.timer
```

`Persistent=true` faz a cópia acontecer na próxima inicialização quando o
horário passou com a máquina desligada — importante numa workstation. A saída
vai para o journal:

```bash
journalctl --user -u actual-family-offsite.service -n 30
```

O timer de usuário roda enquanto houver sessão do usuário. Para rodar mesmo
sem login, habilite lingering (exige root):
`sudo loginctl enable-linger pauloh`.

Isso fecha a regra 3-2-1: volume de produção + `/var/backups` na VPS + cópia
fora da VPS.

A lógica de retenção tem teste de regressão próprio, que extrai a função
`prune()` real e a exercita com nomes sintéticos — sem docker e sem tocar em
backup de verdade. Rode depois de qualquer mexida em `backup.sh`:

```bash
./deploy/scripts/backup-retention.test.sh
```

## 8. Ensaio de restore (obrigatório)

**A produção só é considerada pronta depois de um restore bem-sucedido.**

```bash
./deploy/scripts/restore.sh /var/backups/actual-family/actual-<data>.tar.gz
# restaura no volume de teste 'actual-family-restore-test'

IMAGE_TAG=$(git rev-parse --short HEAD) docker run --rm -it \
  -v actual-family-restore-test:/data \
  -p 127.0.0.1:5007:5006 \
  -e TZ=America/Sao_Paulo \
  "ghcr.io/pauloh-oliveira/actual-family:$IMAGE_TAG"
```

Abrir `http://127.0.0.1:5007`, entrar e confirmar que o orçamento tem as
mesmas transações. O script recusa sobrescrever um volume com dados a menos
que receba `--force`.

E2EE do budget está **desligada** no MVP. Se for ligada, o restore passará a
exigir a senha de criptografia — registrar isso em `CUSTOMIZATIONS.md`.

Ensaio já executado nesta VPS (imagem `04a5885`): o volume restaurado subiu em
5007, `bootstrapped` continuou `true` e o login com a **mesma senha** devolveu
**o mesmo token** que o bootstrap original — prova de que o `account.sqlite`
voltou fiel. A produção em 5006 seguiu intacta durante todo o ensaio.

---

## 9. O que falta (depende de você)

A stack está no ar na VPS, em loopback, com backup agendado e restore
comprovado. Faltam três coisas que exigem credenciais/decisões suas:

1. **DNS do subdomínio.** O bloco do Caddy para
   `controle-financeiro.cybermesh.dev` **já está aplicado e validado** em
   `/root/hermes-deploy/caddy/Caddyfile`, e `APP_PUBLIC_URL` já aponta para
   ele. Falta só o registro na Hostinger (o DNS de `cybermesh.dev` está em
   `*.dns-parking.com` e **não tem wildcard**):

   | Tipo | Nome                  | Valor          | TTL     |
   | ---- | --------------------- | -------------- | ------- |
   | `A`  | `controle-financeiro` | `169.58.2.244` | `14400` |

   O Caddy emite o TLS sozinho na primeira requisição depois que o nome
   resolver. Conferir com `./deploy/scripts/healthcheck.sh`.

2. **`OPENCODE_GO_API_KEY`.** Preencher em `deploy/.env` e
   `docker compose -f deploy/docker-compose.prod.yml up -d ai-gateway`. Sem
   ela o gateway responde `503 provider_unconfigured` e a UI mostra
   "O gateway está sem chave de IA configurada." — tudo o mais funciona.
3. **Token do assistente.** Já gerado no `.env` da VPS
   (`grep AI_GATEWAY_TOKEN deploy/.env`). Cada pessoa cola esse valor uma vez
   em Assistente → "Token do gateway" → "Salvar token".
4. **Multiusuário (Paulo master + Thayane).** As variáveis já estão ligadas no
   compose e vazias no `.env` — ver seção 10.

Opcional: publicar a imagem no GHCR exige um token com escopo `write:packages`
(o token atual do `gh` tem apenas `gist`, `read:org`, `repo`, `workflow`). Sem
isso a imagem existe só nesta VPS — reproduzível a partir da tag de SHA.

### Senha do servidor

O servidor **já está com bootstrap feito** (foi assim que o ensaio de restore
comprovou que o `account.sqlite` volta fiel). A senha aleatória usada está em
`/root/.actual-family-test-password` na VPS:

```bash
ssh -i ~/.ssh/contabo_hermes root@169.58.2.244 cat /root/.actual-family-test-password
```

Troque-a no primeiro acesso (Settings → Server → Change password) e apague o
arquivo. Se preferir começar do zero, com a senha escolhida por você:

```bash
cd /opt/actual-family
docker compose -f deploy/docker-compose.prod.yml down
docker volume rm actual-family_actual-data
docker compose -f deploy/docker-compose.prod.yml up -d
rm -f /root/.actual-family-test-password
```

Isso apaga os dados do servidor (hoje só o bootstrap, nenhum orçamento). O
tarball em `/var/backups/actual-family/` continua lá de qualquer forma.

---

## 10. Multiusuário: Paulo Henrique (master) + Thayane

Usuários separados **exigem OpenID**. Com senha compartilhada o servidor é
single-user por construção: `multiuser` é derivado de
`getActiveLoginMethod() === 'openid'` (`sync-server/src/app-account.js:54`).
Escolhemos Google como provedor — nenhum container novo.

### Pré-requisito

O `redirect_uri` é público, então **o subdomínio precisa estar em HTTPS antes**
(seção 9, item 1). Não dá para configurar o OIDC primeiro.

### 1. OAuth client no Google Cloud

`console.cloud.google.com` → **APIs & Services** → **Credentials** →
**Create credentials** → **OAuth client ID**:

| Campo                   | Valor                                                       |
| ----------------------- | ----------------------------------------------------------- |
| Application type        | Web application                                             |
| Name                    | `actual-family`                                             |
| Authorized redirect URI | `https://controle-financeiro.cybermesh.dev/openid/callback` |

O caminho `/openid/callback` é fixo no código
(`sync-server/src/accounts/openid.ts:91`) — tem de bater exatamente, sem barra
no fim. Em **OAuth consent screen**, com o app em _Testing_, adicione os dois
e-mails como _Test users_.

### 2. `.env` da VPS

```ini
ACTUAL_LOGIN_METHOD=openid
ACTUAL_ALLOWED_LOGIN_METHODS=openid
ACTUAL_OPENID_DISCOVERY_URL=https://accounts.google.com
ACTUAL_OPENID_CLIENT_ID=<client id>
ACTUAL_OPENID_CLIENT_SECRET=<client secret>
ACTUAL_OPENID_SERVER_HOSTNAME=https://controle-financeiro.cybermesh.dev
ACTUAL_USER_CREATION_MODE=manual
```

`ACTUAL_OPENID_DISCOVERY_URL` aceita o issuer puro: o código o converte em
`issuer` e chama `Issuer.discover`, que resolve o
`.well-known/openid-configuration`. Depois:

```bash
docker compose -f deploy/docker-compose.prod.yml up -d actual
docker compose -f deploy/docker-compose.prod.yml logs actual --tail 20 | grep -i openid
curl -fsS http://127.0.0.1:5006/account/needs-bootstrap   # multiuser deve virar true
```

O servidor bootstrapa o OpenID sozinho no boot quando `discoveryURL` não está
vazio (`app.ts:202`) — não há chamada manual de API.

### 3. Ordem dos logins (importa)

**Paulo Henrique entra primeiro.** O primeiro login OpenID recebe
`owner=1, role=ADMIN` e herda os orçamentos que estavam no usuário de senha,
via `transferAllFilesFromUser` (`openid.ts:263-283`). Se Thayane entrasse
antes, ela viraria a dona.

Depois, Paulo cadastra Thayane: **Admin → User Directory → Add user**, usando
o e-mail Google dela; e concede acesso ao orçamento em
**Settings → Budget → Permissions** (role `BASIC` já permite lançar e
consultar). Com `ACTUAL_USER_CREATION_MODE=manual`, nenhuma conta Google não
cadastrada consegue entrar — é o comportamento que queremos.

### 4. Assistente de IA

Independe do login: cada pessoa cola o `AI_GATEWAY_TOKEN` uma vez em
**Assistente → Token do gateway → Salvar token** (fica no `localStorage` do
navegador dela). O rate limit do gateway é por token, então as duas
compartilham a cota de `AI_GATEWAY_RATE_LIMIT` requisições/hora.

### Break-glass

Se o Google ficar inacessível, volte a permitir senha sem perder os usuários:

```bash
sed -i 's/^ACTUAL_ALLOWED_LOGIN_METHODS=.*/ACTUAL_ALLOWED_LOGIN_METHODS=openid,password/' deploy/.env
docker compose -f deploy/docker-compose.prod.yml up -d actual
```

---

## 11. Importação de extratos bancários

`deploy/scripts/import-statements.mjs` recebe um JSON já normalizado e o
aplica no orçamento do servidor pela API oficial (`@actual-app/api`), em vez de
reimplementar dedupe, criação de payee ou a mecânica de transferência.

```bash
yarn build:api      # obrigatório na primeira vez: o script usa o bundle de dist/

ACTUAL_SERVER_URL=https://controle-financeiro.cybermesh.dev \
ACTUAL_PASSWORD=<senha do servidor> \
ACTUAL_SYNC_ID=<Sync ID em Settings -> Advanced> \
node deploy/scripts/import-statements.mjs /caminho/payload.json [--dry-run]
```

`ACTUAL_SYNC_ID` é o **groupId** do arquivo (o "Sync ID" da tela de
configurações), não o `fileId`.

### Duas armadilhas que o script já trata

**1. Transferência entre contas próprias.** Ao inserir um lançamento cujo payee
tem `transfer_acct`, o Actual **cria sozinho o espelho** na outra conta e liga
os dois por `transfer_id` (`loot-core/src/server/transactions/transfer.ts:161`).
Portanto o script envia **apenas um lado de cada par**. Enviar os dois lados
dobra o valor movimentado. Com o par montado corretamente, os dois lançamentos
ficam com `payee.transfer_acct` preenchido e por isso são excluídos de receita
e despesa pelas queries da Visão Familiar.

**2. Data do saldo inicial.** `createAccount(conta, saldoInicial)` data a
transação de saldo inicial em **hoje**, o que joga o valor dentro do mês
corrente e infla a receita do mês. O script redata essa transação para o dia
anterior ao primeiro lançamento do extrato.

### Idempotência

Rodar duas vezes não duplica nada:

- lançamentos regulares vão por `importTransactions`, que casa `imported_id`
  (o FITID do OFX; para extrato em PDF, um hash estável de data+valor+memo);
- transferências vão por `addTransactions`, que **não** deduplica — então o
  script consulta os `imported_id` já presentes na conta e pula os conhecidos.

Ao final o script compara o saldo de cada conta com o saldo declarado no
extrato e **sai com erro se algum divergir**.

### Estado atual

Importados em 3 contas: **552 lançamentos regulares + 53 transferências**
(+53 espelhos criados pelo Actual) = 658, com os três saldos conferindo
(`3,72` / `20,53` / `80,03`).
