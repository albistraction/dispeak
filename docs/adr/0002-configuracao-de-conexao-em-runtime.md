# 0002 — Configuração de conexão em runtime, sem `NEXT_PUBLIC_API_URL`

- Status: aceita (implementada em 2026-11-01)
- Data: 2026-11-01
- Regras afetadas: ARQ-06, ARQ-07, SEC-03

## Contexto

- A URL do backend entra no bundle no **build**: `frontend/Dockerfile:6-8`
  recebe `NEXT_PUBLIC_API_URL` como `ARG`, e `frontend/app/api-client.ts:1` a lê, com
  `http://localhost:8080` de padrão. Trocar a URL, criar um ambiente novo ou
  esquecer o argumento no build exige rebuild e falha em silêncio (o bundle
  aponta para `localhost`). `NEXT_PUBLIC_MEDIA_CDN_URL` tem o mesmo problema.
- A CSP repete os domínios do backend à mão: `frontend/worker/index.ts:60` tem
  `wss://backend-concord-chat-production…` e `…-homologacao…` fixos.
- O STUN público está fixo no frontend (`frontend/app/room-client/rtc-config.ts:2-3`,
  `frontend/app/cloudflare-sfu.ts:98`), enquanto TURN e tickets já vêm do backend.
- Tudo isso contraria "nenhum parâmetro de conexão hardcoded ou em env do
  frontend" (auditoria P-09, P-10).

O frontend roda no Railway como servidor vinext (`railway.toml` →
`frontend/Dockerfile`, `CMD vinext start`), e `frontend/app/layout.tsx` já é um server
component dinâmico por requisição (lê `headers()`).

## Alternativas

1. **Não mudar.** Continua exigindo rebuild por ambiente e domínio duplicado na CSP.
2. **Serviço de configuração externo** (Infisical, Flagsmith, Consul no
   Railway). Mais um serviço para operar, e o frontend ainda precisaria de uma
   URL fixa para chegar nele. Rejeitada.
3. **Injeção em runtime pelo servidor do frontend** (proposta):
   - Variáveis comuns no serviço do frontend no Railway, sem `NEXT_PUBLIC_`:
     `API_URL` (de preferência `https://${{backend.RAILWAY_PUBLIC_DOMAIN}}`)
     e `MEDIA_CDN_URL`.
   - `frontend/app/layout.tsx` lê essas variáveis a cada requisição e as entrega numa
     `<meta name="dispeak-config" content='{"apiUrl":…,"mediaCdnUrl":…}'>` (era `concord-config` até 2026-11-09).
     Sem script inline novo.
   - `frontend/app/api-client.ts` passa a resolver `API_URL` assim: no navegador, pela
     meta; no SSR, por `process.env.API_URL`. Os 16 usos em 6 arquivos não
     mudam, porque todos importam essa constante.
   - A CSP de `frontend/worker/index.ts` monta o `connect-src` a partir da mesma
     `API_URL` (`https:` → `wss:`), e os domínios fixos saem.
   - STUN: nova variável `ICE_STUN_URLS` no **backend**, devolvida junto com o
     TURN por `/signal-ticket` e `/ice-servers`. `rtc-config.ts` mantém o STUN
     atual só como último recurso, até a primeira resposta do backend.
4. **Proxy na mesma origem** (o frontend repassa `/api` e `/ws` ao backend
   pela rede privada). Remove a URL e o cookie cross-site, mas põe toda a
   sinalização WebSocket atrás de um salto a mais. Fica para um ADR próprio,
   se a opção 3 não bastar.

## Pontos a confirmar antes de implementar

Confirmados em 2026-11-01 (vinext 1.0.0-beta.2, Vite 8, Node 24 local) com
sondas temporárias: `npm run build` **sem** `API_URL` no ambiente e depois
`API_URL=https://exemplo.invalid vinext start --port 3917`.

- **Server component lê em runtime: sim.** Uma `<meta>` em `frontend/app/layout.tsx`
  com `process.env.API_URL` saiu no HTML como
  `content="https://exemplo.invalid"`; o bundle do servidor
  (`dist/server/index.js`) manteve `process.env.API_URL` literal (2
  ocorrências), sem substituição no build. O layout agora declara
  `dynamic = "force-dynamic"` (antes era dinâmico só por `headers()` no
  `generateMetadata`, que perdeu o uso).
- **`frontend/worker/index.ts` tem `process.env`: sim.** Um header de sonda com
  `process.env.API_URL` voltou como `x-probe: https://exemplo.invalid`. O
  `vinext start` executa a entrada do worker em Node; o teste em
  `tests/rendered-html.test.mjs` troca `API_URL` entre requisições do mesmo
  módulo carregado e a CSP muda junto.
- **Cliente:** no bundle do navegador o Vite reduz `typeof process` a
  indefinido, então `processEnv()` vira `{}` e só a meta vale — não há
  `ReferenceError` nem valor de build embutido.
- **Desktop:** o WebView2 carrega `CONCORD_WEB_URL` e recebe a meta como
  qualquer navegador. Para a checagem de atualização (chamada nativa, fora da
  página), o app lê a mesma `API_URL` em `GET /__dispeak/config` (o alias `/__concord/config` segue para apps instalados antigos)
  (`frontend/worker/runtime-config-endpoint.ts` →
  `desktop/Concord.Desktop/Configuration/BackendEndpoint.cs`) — desde
  2026-11-08 não há mais URL de backend fixa no executável; `CONCORD_API_URL`
  só sobrescreve em desenvolvimento.

## Decisão

Aprovada pelo dono em 2026-11-01: opção 3. STUN de `ICE_STUN_URLS` em
`backend/Realtime/IceStunServers.cs`; resolução da config em `frontend/app/runtime-config.ts`;
`NEXT_PUBLIC_API_URL`/`NEXT_PUBLIC_MEDIA_CDN_URL` ficam como fallback de
transição lido em runtime (o Railway expõe as variáveis do serviço ao
container), a remover quando todo ambiente tiver `API_URL`/`MEDIA_CDN_URL`.

## Consequências se aprovada

- `frontend/Dockerfile` perde os `ARG NEXT_PUBLIC_*`; mudar a URL passa a exigir
  só um restart. `frontend/.env.example`, `README.md` e `deployment.md` são atualizados.
- `CLAUDE.md` e ARQ-06 deixam de ter exceções; P-09 e P-10 fecham.
- Testes: unitário da resolução da config (meta, env, padrão de dev), teste da
  CSP gerada a partir da `API_URL`, teste do backend devolvendo `ICE_STUN_URLS`.
- Reversão: voltar o `ARG` e o `process.env.NEXT_PUBLIC_API_URL`. A meta é
  inerte para código antigo.
