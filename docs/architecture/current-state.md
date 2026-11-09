# Estado atual da arquitetura — auditoria de 2026-11-01

Auditoria feita no commit `9d7dac1` (branch de layout,
tag `finecall/pre-ai-governance-v1`). Cada afirmação cita o arquivo onde foi
confirmada. Este documento **não repete** o detalhe técnico que já está em
[`docs/agent-index/`](../agent-index/README.md) e em
[`.claude/docs/arquitetura.md`](../../.claude/docs/arquitetura.md): registra a
visão geral, o que foi efetivamente observado e os problemas encontrados.

> Nome: o diretório local é `finneCall` e o pedido de governança usa
> "Finecall", mas o produto, o repositório (`snortexware/concord-chat`), o
> `frontend/package.json` (`concord-chat`) e toda a UI se chamam **Dispeak**. O
> namespace .NET `Circulo.Api` é o nome legado e não deve ser renomeado.

## 1. Arquitetura existente

### 1.1 Stack (confirmada)

| Camada | Tecnologia | Evidência |
|---|---|---|
| Frontend | React 19.2, vinext 1.0 beta (Vite 8 + RSC), TypeScript 5.9, Tailwind CSS 4 | `frontend/package.json`, `frontend/vite.config.ts`, `frontend/postcss.config.mjs` |
| Borda | Cloudflare Worker (headers de segurança e CSP) | `frontend/worker/index.ts:60` |
| Backend | ASP.NET Core 10 minimal API, Npgsql 10 cru, StackExchange.Redis (backplane opcional), AWSSDK.S3 (R2), HtmlAgilityPack | `backend/Circulo.Api.csproj` |
| Banco | PostgreSQL 17, schema idempotente em `AppDatabase.InitializeAsync` | `docker-compose.yml`, `backend/Data/Database.cs` |
| Mídia | WebRTC P2P em malha (voz/webcam), Cloudflare Realtime SFU (tela) com fallback mesh, TURN Cloudflare efêmero | `frontend/app/room-client.tsx`, `frontend/app/cloudflare-sfu.ts`, `backend/Integrations/CloudflareSfuService.cs`, `backend/Integrations/CloudflareTurnService.cs` |
| Desktop | WPF + WebView2 (.NET), captura nativa WASAPI/Windows Graphics Capture, atualização Velopack | `desktop/Concord.Desktop/` |
| Testes | `node --test` (43 arquivos `.test.mjs`), xunit backend (13 arquivos), xunit desktop (10 arquivos) | `tests/`, `tests/backend/`, `desktop/Concord.Desktop.Tests/` |
| CI | GitHub Actions: lint + `npm test`; `dotnet build` + `dotnet test tests/backend` | `.github/workflows/ci.yml` (**não versionado** neste commit) |
| Deploy | Docker Compose local; Railway (dois serviços) | `docker-compose.yml`, `railway.toml`, `backend/railway.toml` |

### 1.2 Estilo arquitetural observado

- **Monólito modular em camadas por pasta** (desde 2026-11-08). O backend é um
  único processo: `backend/Program.cs` só compõe; os serviços singleton ficam
  em `backend/Configuration/ServiceRegistration.cs`, as 91 rotas em 15 módulos
  de `backend/Endpoints/`, que chamam `AppDatabase`, uma `partial class`
  repartida por domínio em `backend/Data/Database.<Área>.cs`.
  Não há camada de serviço de domínio entre endpoint e SQL; serviços
  existem só para integrações externas (`Cloudflare*Service`, `GiphyGifService`,
  `YouTubeSearchService`, `FilmesJrCatalogService`, `MyInstantsService`,
  `EmailSender`, `MediaProxyService`, `DesktopFeedService`) e para estado em
  memória (`VoiceSignalingRegistry`, `WorkspaceRealtimeRegistry`,
  `ChatTypingRegistry`; `SfuSessionRegistry` guarda o estado no
  `IVoiceRealtimeBackplane` desde 2026-11-01).
- **Frontend com dois componentes coordenadores grandes**: `frontend/app/room-client.tsx`
  (5791 linhas — chat, malha WebRTC, SFU, datachannel, player) e
  `frontend/app/workspace-client.tsx` (2482 linhas — shell, servidores, hub de
  workspace, presença). Lógica pura é extraída para módulos em
  `frontend/app/room-client/` e `frontend/app/workspace-client/` e testada em `tests/*.test.mjs`.
- **Sem estado global**: comunicação pai→filho por `forwardRef` +
  `useImperativeHandle` (`RoomClientHandle`), recursos em `useRef`.
- **Plano de controle separado do plano de mídia**: o backend autentica,
  emite tickets de 45 s e retransmite sinalização (`/ws/calls/{roomId}`,
  `backend/Realtime/VoiceSignaling.cs`); áudio/vídeo da chamada vão de navegador a
  navegador ou ao SFU da Cloudflare.

### 1.3 Módulos

O catálogo de módulos já existia em
[`docs/agent-index/index.json`](../agent-index/index.json) (16 módulos:
AUTH, SERVERS, CHAT, VOICE, SCREEN_SHARE, PRESENCE, WORKSPACE, FRIENDS,
DIRECT, NOTIFICATIONS, REACTIONS, MEDIA, FILMESJR, PLAYBACK_SYNC, DESKTOP,
DEPLOY). Ele é o índice de módulos do projeto (ver
[`docs/modules/index.md`](../modules/index.md)). Esta auditoria acrescentou
os módulos ROLES e PROFILE e catalogou os arquivos que faltavam (§3, P-04).

### 1.4 Comunicação entre partes

| De → para | Mecanismo | Evidência |
|---|---|---|
| Navegador → backend | HTTP JSON via `api<T>()` com cookie `circulo_session` | `frontend/app/api-client.ts` |
| Navegador ↔ backend | WebSocket de sinalização por sala (`/ws/calls/{roomId}`) e hub por sessão (`/ws/workspace`), ambos com ticket de uso único | `backend/Endpoints/VoiceEndpoints.cs`, `backend/Endpoints/WorkspaceEndpoints.cs` |
| Backend ↔ backend (instâncias) | `IVoiceRealtimeBackplane`: em memória ou Redis (`REDIS_URL`) | `backend/Configuration/ServiceRegistration.cs`, `backend/Realtime/VoiceRealtimeBackplane.cs` |
| Navegador ↔ navegador | `RTCPeerConnection` + `RTCDataChannel` (soundboard, votação, sync de player) | `frontend/app/room-client.tsx` |
| Navegador ↔ Cloudflare SFU | sessões negociadas pelo backend (`/api/calls/{roomId}/sfu/sessions`) | `backend/Integrations/CloudflareSfuService.cs`, `frontend/app/cloudflare-sfu.ts` |
| Página web ↔ desktop | `chrome.webview` com validação de mensagem e origem confiável | `frontend/app/concord-desktop.ts`, `desktop/Concord.Desktop/Bridge/`, `desktop/Concord.Desktop/Security/TrustedOriginPolicy.cs` |
| Backend → terceiros | Resend, Giphy, YouTube Data, FilmesJr, MyInstants, Cloudflare R2/TURN/SFU, feed Velopack | serviços em `backend/` |

## 2. Padrões efetivamente observados

Confirmados por busca no código (não só pela documentação):

- `fetch` direto em `frontend/app/` só aparece em 5 pontos justificáveis
  (beacons `keepalive` de saída, nota de voz com cookie, manifesto do
  desktop); todo o resto passa por `api<T>()`.
- Nenhum `console.log` em `frontend/app/` (há `console.debug` de diagnóstico).
- Ícones: 22 imports de `@remixicon/react`, nenhum de `lucide-react`.
- O resíduo do template (`db/`, `drizzle/`, `examples/`, `chatgpt-auth`, `.openai/`,
  `sites-vite-plugin`) foi removido em 2026-11-02.
- Strings de UI, mensagens de erro e logs em pt-BR; identificadores em inglês.
- Schema só cresce por statements idempotentes acrescentados em
  `InitializeAsync`; não existem arquivos de migration.
- Testes travam invariantes por regex sobre o código-fonte (ex.:
  `tests/noise-suppression-ui.test.mjs:138` garante que o round-trip de áudio
  pelo backend não volta).
- ESLint flat config com `typescript-eslint`, `react-hooks`, `jsx-a11y` e
  `next/core-web-vitals` (`frontend/eslint.config.mjs`). Não há formatador
  (Prettier/`dotnet format`) configurado.

## 3. Problemas identificados

| ID | Problema | Evidência | Situação |
|---|---|---|---|
| P-01 | `CLAUDE.md` mandava usar `lucide-react`; o código e o `design-system.md` usam Remix Icon | `frontend/package.json`, 22 imports `@remixicon/react` | corrigido no `CLAUDE.md` |
| P-02 | O agente `dev-dispeak` exigia "zero utilitário Tailwind no JSX" e "design system retrô", o oposto da decisão de 2026-09-10 | `.claude/agents/dev-dispeak.md` (versão anterior) | corrigido |
| P-03 | O agente e o `convencoes.md` diziam que a suíte de testes é só `tests/rendered-html.test.mjs`; existem 43 arquivos | `tests/` | corrigido |
| P-04 | 53 arquivos de código não apareciam em nenhum documento de `docs/agent-index/`, apesar da obrigação de manter o índice atualizado no `AGENTS.md` | varredura de `git ls-files` contra o índice | catalogados em `index.json`; checagem automática criada |
| P-05 | `index.json` descrevia o round-trip de aprimoramento neural no backend (perfil "Forte"), removido em 2026-10-29 | `docs/agent-index/index.json` (módulo VOICE) | corrigido |
| P-06 | `.claude/plans/README-status.md` diz que o SFU foi rejeitado e o projeto é "P2P puro"; a tela usa o SFU da Cloudflare | `frontend/app/cloudflare-sfu.ts`, `backend/Integrations/CloudflareSfuService.cs` | nota de obsolescência acrescentada |
| P-07 | `.claude/README.md` previa um agente `design-retro` que proibiria Tailwind no JSX | `.claude/README.md` (versão anterior) | roadmap substituído pelos agentes reais |
| P-08 | **Conflito de regra:** `CLAUDE.md` diz que o backend não vê "nem áudio, sem exceções", mas `/api/media/upload` aceita `audio/webm`/`audio/ogg` (nota de voz no chat) e o proxy aceita `audio/mpeg` (soundboard) | `backend/Endpoints/MediaEndpoints.cs`, `backend/Integrations/CloudflareR2Service.cs:75-76`, `backend/Integrations/MediaProxyService.cs:23` | resolvido em 2026-11-01: a regra vale para a mídia da chamada ([ADR 0001](../adr/0001-audio-fora-da-chamada.md)) |
| P-09 | **Conflito de regra:** "nenhum ICE/STUN hardcoded no frontend", mas há STUN público fixo | `frontend/app/room-client/rtc-config.ts:2-3`, `frontend/app/cloudflare-sfu.ts:98` | resolvido em 2026-11-01 ([ADR 0002](../adr/0002-configuracao-de-conexao-em-runtime.md)) |
| P-10 | A URL da API vem de `NEXT_PUBLIC_API_URL` (env de build do frontend) e a sinalização deriva dela, o que contradiz ao pé da letra "nenhuma URL de sinalização em env do frontend" | `frontend/app/api-client.ts:1` | resolvido em 2026-11-01 ([ADR 0002](../adr/0002-configuracao-de-conexao-em-runtime.md)) |
| P-11 | Rotas legadas `/api/voice/{channelId}/signal-ticket` e `/ice-servers` continuam mapeadas, mas o frontend só usa `/api/calls/...` | `backend/Endpoints/VoiceEndpoints.cs` | já registrado em `docs/agent-index/unresolved.md`; não removido |
| P-12 | `drizzle-orm`/`drizzle-kit` continuam como dependência, só para o resíduo do template | `frontend/package.json`, `sites-vite-plugin` | **resolvido em 2026-11-02**: dependências, plugin e `.openai/` removidos, build conferido |
| P-13 | a sobra `.orig` de `rendered-html.test.mjs` (sobra de merge) está versionado | `git ls-files tests` | **resolvido em 2026-11-02**: removido |
| P-14 | `.github/workflows/ci.yml` não está versionado; o CI não roda até alguém fazer commit dele | `git status` | pendente do dono |
| P-15 | Não há formatador automático; o estilo "denso" depende só de revisão | ausência de config Prettier/`dotnet format` | recomendação |
| P-16 | `room-client.tsx` (5791 linhas) concentra chat, malha, SFU e player: o maior risco de regressão e o maior custo de contexto para agentes | `wc -l` | recomendação, sem refatoração nesta mudança |
| P-17 | Estado de sinalização e presença "quente" em memória do processo; escala horizontal depende do backplane Redis | `backend/Realtime/VoiceSignaling.cs`, `backend/Realtime/VoiceRealtimeBackplane.cs` | limitação conhecida, já documentada |
| P-18 | O backend lê `DESKTOP_FEED_URL`, mas ela não estava em `backend/.env.example`; o exemplo listava `DESKTOP_APP_VERSION`, `DESKTOP_MIN_VERSION`, `DESKTOP_DOWNLOAD_URL`, `DESKTOP_SHA256` e `DESKTOP_PUBLISHED_AT`, que nenhum código lê | `backend/Integrations/DesktopFeedService.cs:37` | `DESKTOP_FEED_URL` acrescentada; as obsoletas foram marcadas, não removidas; checagem automática criada |
| P-19 | **O baseline não está verde:** `npm run lint` tem 19 erros (15 de `react-hooks/set-state-in-effect`, 2 de `no-unsafe-finally` em `frontend/app/room-client.tsx:673,694`, 2 de variável sem uso) e `npm test` falha em 15 de 383 testes, quase todos regex sobre JSX que o layout de comunidade mudou. Backend: 102 aprovados, 1 ignorado (Redis real) | execução em 2026-11-01 sobre `9d7dac1` | resolvido em 2026-11-01: 0 erros de lint, 402/402 testes, backend 118 aprovados |
| P-20 | Uma queda do Redis mais longa que o TTL do lease de voz (30 s) — ou um Redis reiniciado/limpo — apaga o registro de todas as sessões: cada socket aberto descobre isso na próxima renovação e fecha com **4012**, e todo mundo reentra como sessão nova (malha reconstruída, tela republicada). Queda curta (< 30 s) é tolerada sem fechar nada; o 4012 em massa é mitigado com jitter de reconexão de 1–6 s e backoff de ~1 min para um segundo 4012 em menos de 5 min | `backend/Realtime/VoiceSignaling.cs` (`KeepLeaseWhileOpenAsync`, `SessionLostCloseCode`), `frontend/app/room-client/call-connection-state.ts` (`sessionLostRetry`) | limitação conhecida (2026-11-01); com instância única sem Redis não acontece |

## 4. Recomendações ainda não implementadas

Estão em [`governance-report.md`](governance-report.md#12-pendências-e-recomendações-futuras).
Nenhuma altera código de produção sem decisão do dono.
