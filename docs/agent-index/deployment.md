# Deploy — Docker, Railway, CSP

`[MODULE:DEPLOY]`

## Responsabilidade

Dois deploys hoje (Railway), três containers em `docker-compose` local.
Frontend é publicado como Cloudflare Worker; backend como container .NET
comum. Cloudflare Realtime SFU é opcional para tela; sem ele há fallback
P2P. Railway só autentica/proxya a negociação, nunca recebe a mídia.

## Diretórios e arquivos

- [`frontend/Dockerfile`](../../frontend/Dockerfile) — build multi-stage
  `node:22-alpine`, contexto na raiz do repositório (copia `frontend/`):
  `npm ci && npm run build` (sem build args de URL) →
  runtime roda `vinext start --host 0.0.0.0 --port ${PORT:-3000}`.
  `API_URL`/`MEDIA_CDN_URL` são lidas **em runtime** (ADR 0002).
- [`backend/Dockerfile`](../../backend/Dockerfile) — build .NET 10, expõe
  porta via `${PORT:-8080}`.
- [`docker-compose.yml`](../../docker-compose.yml) — postgres (com
  healthcheck) + backend + frontend, todas as env vars do backend
  encaminhadas com default vazio/seguro para dev local.
- [`railway.toml`](../../railway.toml) (frontend) e
  [`backend/railway.toml`](../../backend/railway.toml) — `healthcheckPath`
  `/` e `/health` respectivamente, `restartPolicyType=ON_FAILURE`,
  `restartPolicyMaxRetries=3`. `watchPatterns` (a partir da raiz do repo)
  limita o que dispara deploy: o frontend só redeploya com `frontend/app/`, `frontend/worker/`,
  `frontend/public/` e os arquivos de build da raiz; o backend só com `backend/`.
  Commit só de `desktop/`, `docs/` ou `tests/` não gera deploy. Arquivo novo
  que o build do frontend passe a ler precisa entrar na lista
  (`tests/brand-assets.test.mjs` trava os padrões).
- [`frontend/worker/index.ts`](../../frontend/worker/index.ts) — entrada do servidor (roda
  dentro do `vinext start`, em Node, com o `process.env` do processo): rota
  `/_vinext/image` (otimização de imagem) + headers de segurança e CSP
  (`contentSecurityPolicy`) montados a cada resposta.
- [`frontend/app/runtime-config.ts`](../../frontend/app/runtime-config.ts) — resolução pura da
  configuração de conexão: o navegador lê `<meta name="dispeak-config">`
  (entregue por `frontend/app/layout.tsx`, `dynamic = "force-dynamic"`), SSR e worker
  leem `process.env`, padrão de dev `http://localhost:8080`. Teste:
  `tests/runtime-config.test.mjs`.

## Pontos de entrada

Frontend: Railway root `/`, usa `railway.toml` + `frontend/Dockerfile`.
Backend: Railway root `/backend`, usa `backend/railway.toml` +
`backend/Dockerfile`, healthcheck em `[ENDPOINT:GET:/health]`.

## CSP completa (`frontend/worker/index.ts`)

Uma única `Content-Security-Policy`, montada por diretiva:

| Diretiva | Valor |
|---|---|
| `default-src` | `'self'` |
| `script-src` | `'self' 'unsafe-inline' 'wasm-unsafe-eval' https://www.youtube.com` (`wasm-unsafe-eval` para o worklet RNNoise; YouTube para a IFrame Player API) |
| `worker-src` | `'self' blob:` (AudioWorklet) |
| `style-src` | `'self' 'unsafe-inline'` |
| `img-src` | `'self' data: https:` |
| `media-src` | `'self' blob: https: http:` |
| `connect-src` | `'self' https: <wss da API_URL> http://localhost:* ws://localhost:*` — a origem `wss:` é derivada a cada requisição de `API_URL` (`https:`→`wss:`); localhost, URL malformada ou esquema diferente de http/https não acrescentam nada. Nenhum domínio de backend fica fixo no código |
| `object-src` | `'none'` |
| `frame-src` | `https://www.youtube.com https://www.youtube-nocookie.com` |
| `base-uri` | `'self'` |
| `form-action` | `'self'` |

Outros headers injetados: `Referrer-Policy: no-referrer`,
`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
`Permissions-Policy: camera=(self), microphone=(self),
display-capture=(self), geolocation=(), browsing-topics=()`,
`Cross-Origin-Opener-Policy: same-origin`.

**Regra não negociável**: toda origem nova (API, `wss:`, mídia, frame)
precisa entrar aqui, senão quebra em produção e o teste correspondente em
`tests/rendered-html.test.mjs` falha (mas só se houver um teste checando
essa diretiva específica — nem toda diretiva tem asserção própria, ver
[testing.md](testing.md)).

## Variáveis de ambiente — backend (Railway, serviço `/backend`)

| Env var | Propósito | Se ausente |
|---|---|---|
| `[ENV:DATABASE_URL]` | connection string Postgres | app não inicia |
| `[ENV:FRONTEND_URL]` | origens CORS permitidas (múltiplas, separadas por vírgula) | CORS bloqueia o frontend |
| `[ENV:PUBLIC_API_URL]` | domínio público HTTPS deste backend, usado no link de e-mail | link de aprovação quebra |
| `[ENV:RESEND_API_KEY]` / `[ENV:EMAIL_FROM]` | envio de e-mail de aprovação | e-mail não é enviado, admin aprova pelo painel |
| `[ENV:QUALITY_REPORT_EMAIL]` | destino do relatório automático de transmissão ruim ([ADR 0006](../adr/0006-relatorio-automatico-de-qualidade.md)); vazio = `BUG_REPORT_EMAIL`. `backend/Services/QualityReportService.cs` | sem destino, os relatórios esperam no banco e nada é enviado |
| `[ENV:CLOUDFLARE_TURN_KEY_ID]` / `[ENV:CLOUDFLARE_TURN_API_TOKEN]` | credenciais TURN | volta a STUN/P2P puro |
| `[ENV:CLOUDFLARE_TURN_TTL_SECONDS]` | TTL das credenciais temporárias (default 3600, clamp 300-172800) | usa o default |
| `[ENV:ICE_STUN_URLS]` | STUN devolvido junto com o TURN em `/signal-ticket` e `/ice-servers` (vírgula; só `stun:`/`stuns:`, inválidas ignoradas com aviso). `backend/Realtime/IceStunServers.cs` | `stun:stun.cloudflare.com:3478,stun:stun.l.google.com:19302` |
| `[ENV:CLOUDFLARE_SFU_APP_ID]` / `[ENV:CLOUDFLARE_SFU_APP_SECRET]` | sessão Cloudflare Realtime SFU para tela com envio único; segredo só no backend | tela volta automaticamente ao mesh P2P |
| `[ENV:CLOUDFLARE_R2_ACCOUNT_ID]` / `_ACCESS_KEY_ID` / `_SECRET_ACCESS_KEY` / `_BUCKET` / `_PUBLIC_URL` | upload de mídia (S3-compatível) | endpoints de upload respondem 503 |
| `[ENV:GIPHY_API_KEY]` | busca de GIF | busca responde 503 |
| `[ENV:YOUTUBE_API_KEY]` | busca de vídeo no Watch Together | busca degrada, colar link direto ainda funciona |
| `[ENV:FILMESJR_API_URL]` | URL base HTTPS da API paga de catálogo/reprodução | catálogo privado responde 503 |
| `[ENV:FILMESJR_EMAIL]` / `[ENV:FILMESJR_PASSWORD]` | conta usada no login server-to-server; nunca vai ao frontend | catálogo privado responde 503 |
| `[ENV:PORT]` | porta de bind (lido só pelo `Dockerfile`, não por `IConfiguration`) | default 8080 |
| `[ENV:REDIS_URL]` | backplane entre réplicas (`redis://`/`rediss://` do provedor ou formato nativo): relay, roster/presença de voz, tickets, leases/retomada e snapshot; nunca trafega mídia | usa `InMemoryVoiceRealtimeBackplane` (padrão de uma réplica) |
| `[ENV:REDIS_REQUIRED]` | `true` faz `/health/ready` responder `degraded` se o Redis estiver fora do ar, em vez de fingir saudável | `false` (padrão) — `/health/ready` nunca considera o backplane |

## Variáveis de ambiente — frontend (runtime, Railway serviço `/`)

| Env var | Propósito | Se ausente |
|---|---|---|
| `API_URL` | domínio público HTTPS do backend; sugestão no Railway: `https://${{backend.RAILWAY_PUBLIC_DOMAIN}}`. Mudar exige só restart | `NEXT_PUBLIC_API_URL` (transição) → `http://localhost:8080` |
| `MEDIA_CDN_URL` | mesmo valor de `CLOUDFLARE_R2_PUBLIC_URL`, endereço público do CDN (não é segredo) | `NEXT_PUBLIC_MEDIA_CDN_URL` (transição) → vazio |

`NEXT_PUBLIC_API_URL`/`NEXT_PUBLIC_MEDIA_CDN_URL` só são lidas como fallback
de transição, **em runtime** (o Railway expõe as variáveis do serviço ao
container). Não entram mais no bundle e o `frontend/Dockerfile` não as recebe.

## Publicação automática do desktop (`.github/workflows/desktop-release.yml`)

A cada push na `main` que mexe em `desktop/**`, o GitHub Actions (Windows):

1. roda os testes do desktop;
2. calcula a próxima versão (patch + 1 sobre a última release de `albistraction/dispeak-releases`);
3. **espera o frontend do mesmo commit estar no ar** — lê `GET /__concord/version` (alias antigo de `/__dispeak/version`, servido pelos dois nomes) (`frontend/worker/version.ts`, commit vindo de `RAILWAY_GIT_COMMIT_SHA`, que a Railway preenche sozinha) e só segue quando é este commit ou um anterior sem diferença em `frontend/app/`, `frontend/worker/` e `package*.json`; desiste em 30 min sem publicar. Página antiga com app novo deixou a transmissão nativa sem vídeo na 1.0.2;
4. baixa a versão anterior (pacote delta), roda `desktop/publish.ps1` e `vpk upload github` com `--publish true`.

Segredo: `DESKTOP_RELEASES_TOKEN` (token fine-grained só do repositório de releases, Contents: Read and write). Também roda manualmente (`workflow_dispatch`).

## Preparar R2 (resumo — ver `README.md` para o passo a passo completo)

Bucket Standard `concord-media`, token com Object Read & Write limitado ao
bucket, acesso público via domínio próprio ou `r2.dev`, mesmo endereço em
`CLOUDFLARE_R2_PUBLIC_URL` (backend) e `MEDIA_CDN_URL`
(frontend). Uploads aceitos: PNG/JPEG/GIF/WebP/AVIF até 8MB, assinatura real
validada pelo backend (não a extensão).

## Catálogo privado FilmesJr

Configure `FILMESJR_API_URL`, `FILMESJR_EMAIL` e `FILMESJR_PASSWORD` somente
no serviço backend. `FilmesJrCatalogService` faz `/auth/login`, guarda o
Bearer e o refresh token apenas em memória, tenta `/auth/refresh` após
expiração/401 e refaz o login se necessário. O frontend
nunca recebe e-mail, senha ou access token. A URL de vídeo selecionada é a
única informação sensível ao fluxo que chega aos participantes, porque cada
navegador precisa carregá-la diretamente no `<video>` sincronizado.

## Testes relacionados a deploy

`tests/rendered-html.test.mjs` — os primeiros blocos renderizam o worker
compilado (`dist/server/index.js`) trocando `API_URL` entre requisições: a
CSP inteira é comparada por igualdade (produção, homologação, fallback
`NEXT_PUBLIC_API_URL`, dev, URL malformada) e a meta `dispeak-config` precisa
refletir o env da requisição; outros
blocos verificam trechos específicos da CSP (ex.: `frame-src`/`script-src`
para YouTube). Ver [testing.md](testing.md).

## Riscos e efeitos colaterais

- Mudar a CSP quebra em produção **silenciosamente** até rodar `npm test` —
  nem toda diretiva tem asserção própria.
- O `connect-src` libera só o `wss:` da `API_URL` do próprio serviço: um
  frontend com `API_URL` errada não abre a sinalização (o `fetch` ainda passa
  por `https:`). Conferir a variável é o primeiro passo se a voz não conecta
  depois de um deploy.
- Origem nova que **não** seja o backend (outro `wss:`, mídia, frame) continua
  exigindo editar `contentSecurityPolicy` em `frontend/worker/index.ts` e o teste.
- Cookie de sessão cross-domain exige HTTPS nos dois serviços e
  `FRONTEND_URL` idêntico à origem do navegador.
- Segredo nunca no repositório — variável nova entra em `frontend/.env.example`
  (raiz e/ou `backend/.env.example`) com valor vazio, documentada no
  `README.md`.
