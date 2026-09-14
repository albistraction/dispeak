# Deploy — Docker, Railway, CSP

`[MODULE:DEPLOY]`

## Responsabilidade

Dois deploys hoje (Railway), três containers em `docker-compose` local.
Frontend é publicado como Cloudflare Worker; backend como container .NET
comum. Cloudflare Realtime SFU é opcional para tela; sem ele há fallback
P2P. Railway só autentica/proxya a negociação, nunca recebe a mídia.

## Diretórios e arquivos

- [`Dockerfile.frontend`](../../Dockerfile.frontend) — build multi-stage
  `node:22-alpine`: `npm ci && npm run build` (recebe
  `NEXT_PUBLIC_API_URL`/`NEXT_PUBLIC_MEDIA_CDN_URL` como build args, que
  **entram no bundle em build-time, não runtime**) → runtime roda `vinext
  start --host 0.0.0.0 --port ${PORT:-3000}`.
- [`backend/Dockerfile`](../../backend/Dockerfile) — build .NET 10, expõe
  porta via `${PORT:-8080}`.
- [`docker-compose.yml`](../../docker-compose.yml) — postgres (com
  healthcheck) + backend + frontend, todas as env vars do backend
  encaminhadas com default vazio/seguro para dev local.
- [`railway.toml`](../../railway.toml) (frontend) e
  [`backend/railway.toml`](../../backend/railway.toml) — `healthcheckPath`
  `/` e `/health` respectivamente, `restartPolicyType=ON_FAILURE`,
  `restartPolicyMaxRetries=3`.
- [`worker/index.ts`](../../worker/index.ts) — entrada Cloudflare Worker:
  rota `/_vinext/image` (otimização de imagem) + headers de segurança e CSP
  injetados em toda resposta.

## Pontos de entrada

Frontend: Railway root `/`, usa `railway.toml` + `Dockerfile.frontend`.
Backend: Railway root `/backend`, usa `backend/railway.toml` +
`backend/Dockerfile`, healthcheck em `[ENDPOINT:GET:/health]`.

## CSP completa (`worker/index.ts`)

Uma única `Content-Security-Policy`, montada por diretiva:

| Diretiva | Valor |
|---|---|
| `default-src` | `'self'` |
| `script-src` | `'self' 'unsafe-inline' 'wasm-unsafe-eval' https://www.youtube.com` (`wasm-unsafe-eval` para o worklet RNNoise; YouTube para a IFrame Player API) |
| `worker-src` | `'self' blob:` (AudioWorklet) |
| `style-src` | `'self' 'unsafe-inline'` |
| `img-src` | `'self' data: https:` |
| `media-src` | `'self' blob: https: http:` |
| `connect-src` | `'self' https: wss://backend-concord-chat-production.up.railway.app wss://backend-concord-chat-homologacao.up.railway.app http://localhost:* ws://localhost:*` — **os domínios Railway de produção e homologação são hardcoded aqui, não vêm de env var** |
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
| `[ENV:CLOUDFLARE_TURN_KEY_ID]` / `[ENV:CLOUDFLARE_TURN_API_TOKEN]` | credenciais TURN | volta a STUN/P2P puro |
| `[ENV:CLOUDFLARE_TURN_TTL_SECONDS]` | TTL das credenciais temporárias (default 3600, clamp 300-172800) | usa o default |
| `[ENV:CLOUDFLARE_SFU_APP_ID]` / `[ENV:CLOUDFLARE_SFU_APP_SECRET]` | sessão Cloudflare Realtime SFU para tela com envio único; segredo só no backend | tela volta automaticamente ao mesh P2P |
| `[ENV:CLOUDFLARE_R2_ACCOUNT_ID]` / `_ACCESS_KEY_ID` / `_SECRET_ACCESS_KEY` / `_BUCKET` / `_PUBLIC_URL` | upload de mídia (S3-compatível) | endpoints de upload respondem 503 |
| `[ENV:GIPHY_API_KEY]` | busca de GIF | busca responde 503 |
| `[ENV:YOUTUBE_API_KEY]` | busca de vídeo no Watch Together | busca degrada, colar link direto ainda funciona |
| `[ENV:FILMESJR_API_URL]` | URL base HTTPS da API paga de catálogo/reprodução | catálogo privado responde 503 |
| `[ENV:FILMESJR_EMAIL]` / `[ENV:FILMESJR_PASSWORD]` | conta usada no login server-to-server; nunca vai ao frontend | catálogo privado responde 503 |
| `[ENV:PORT]` | porta de bind (lido só pelo `Dockerfile`, não por `IConfiguration`) | default 8080 |
| `[ENV:REDIS_URL]` | backplane entre réplicas (`redis://`/`rediss://` do provedor ou formato nativo): relay, roster/presença de voz, tickets, leases/retomada e snapshot; nunca trafega mídia | usa `InMemoryVoiceRealtimeBackplane` (padrão de uma réplica) |
| `[ENV:REDIS_REQUIRED]` | `true` faz `/health/ready` responder `degraded` se o Redis estiver fora do ar, em vez de fingir saudável | `false` (padrão) — `/health/ready` nunca considera o backplane |

## Variáveis de ambiente — frontend (build args, Railway serviço `/`)

| Env var | Propósito |
|---|---|
| `NEXT_PUBLIC_API_URL` | domínio público HTTPS do backend — **bake-time**, mudar exige rebuild |
| `NEXT_PUBLIC_MEDIA_CDN_URL` | mesmo valor de `CLOUDFLARE_R2_PUBLIC_URL`, endereço público do CDN (não é segredo) |

## Preparar R2 (resumo — ver `README.md` para o passo a passo completo)

Bucket Standard `concord-media`, token com Object Read & Write limitado ao
bucket, acesso público via domínio próprio ou `r2.dev`, mesmo endereço em
`CLOUDFLARE_R2_PUBLIC_URL` (backend) e `NEXT_PUBLIC_MEDIA_CDN_URL`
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

`tests/rendered-html.test.mjs` — primeiro bloco é render real do worker
compilado (`dist/server/index.js`) com asserção sobre HTML/headers; outros
blocos verificam trechos específicos da CSP (ex.: `frame-src`/`script-src`
para YouTube). Ver [testing.md](testing.md).

## Riscos e efeitos colaterais

- Mudar a CSP quebra em produção **silenciosamente** até rodar `npm test` —
  nem toda diretiva tem asserção própria.
- Os domínios dos backends de produção e homologação estão hardcoded em
  `connect-src` — trocar ou adicionar um domínio exige editar
  `worker/index.ts` e o teste correspondente juntos.
- `NEXT_PUBLIC_*` mudam só com rebuild do frontend — não é uma env var de
  runtime.
- Cookie de sessão cross-domain exige HTTPS nos dois serviços e
  `FRONTEND_URL` idêntico à origem do navegador.
- Segredo nunca no repositório — variável nova entra em `.env.example`
  (raiz e/ou `backend/.env.example`) com valor vazio, documentada no
  `README.md`.
