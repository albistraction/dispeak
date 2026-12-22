# Índice de módulos

Roteamento rápido: da funcionalidade ao módulo, ao documento e aos testes. A
lista completa de arquivos, símbolos, endpoints, eventos e dependências de
cada módulo está em [`docs/agent-index/index.json`](../agent-index/index.json)
(fonte de verdade, verificada por `npm run check:governance`). Este arquivo
não repete esse conteúdo.

Como achar o módulo de um arquivo: `grep -n '"caminho/do/arquivo"' docs/agent-index/index.json`.

| Módulo | Para quê | Entrada principal | Documento | Testes | Regras |
|---|---|---|---|---|---|
| AUTH | login, cadastro, aprovação, senha, sessão | `backend/Endpoints/AuthEndpoints.cs` (`/api/auth/*`), `frontend/app/page.tsx` | [authentication.md](../agent-index/authentication.md) | `tests/backend/PasswordHasherTests.cs` | `backend`, SEC-01..03, BE-03 |
| SERVERS | servidores, canais, convites, perfil do servidor, barra de servidores, membros | `backend/Data/Database.Communities.cs`, `frontend/app/workspace-client.tsx` | [frontend.md](../agent-index/frontend.md), [api.md](../agent-index/api.md) | `tests/create-server.test.mjs`, `tests/server-membership.test.mjs`, `tests/backend/ServerProfileRulesTests.cs` | `frontend`, `backend` |
| ROLES | cargos de servidor (tags de membro) | `backend/Data/Database.Roles.cs`, `frontend/app/workspace-client/server-roles.ts` | [arquitetura.md › Cargos](../../.claude/docs/arquitetura.md#cargos-de-servidor-tags-de-membro-2026-10-30) | `tests/server-roles.test.mjs`, `tests/backend/ServerRoleRulesTests.cs` | `frontend`, `backend`, `database` |
| PROFILE | perfil do usuário (avatar, banner, status, cartão) | `frontend/app/workspace-client/profile-*.tsx`, `/api/profile` | [frontend.md](../agent-index/frontend.md) | `tests/image-crop-dialog.test.mjs` | `ui` |
| CHAT | mensagens de canal e diretas, edição, resposta, mídia, GIF | `frontend/app/room-client.tsx` (`messageScope`) | [frontend.md](../agent-index/frontend.md) | `tests/rendered-html.test.mjs` | `frontend`, `ui` |
| DIRECT | conversas diretas e chamada privada | `backend/Data/Database.Direct.cs` | [frontend.md](../agent-index/frontend.md) | `tests/rendered-html.test.mjs` | `backend` |
| FRIENDS | amizades | `backend/Data/Database.Social.cs` | [frontend.md](../agent-index/frontend.md) | — | `backend` |
| NOTIFICATIONS | menções e notificações | `backend/Data/Database.Notifications.cs` | [frontend.md](../agent-index/frontend.md) | — | `backend` |
| REACTIONS | reações a mensagens | `backend/Data/Database.Reactions.cs` | [frontend.md](../agent-index/frontend.md) | — | `backend` |
| VOICE | microfone, malha de voz, grade da chamada, sinalização, TURN, diagnóstico de rede | `frontend/app/room-client.tsx`, `backend/Realtime/VoiceSignaling.cs` | [media-and-webrtc.md](../agent-index/media-and-webrtc.md) | `tests/voice-*.test.mjs`, `tests/connection-recovery.test.mjs`, `tests/media-presence.test.mjs`, `tests/network-diagnostics.test.mjs`, `tests/backend/VoiceSignaling*Tests.cs`, `tests/backend/SignalingMetricsTests.cs` | `media-realtime` |
| SCREEN_SHARE | tela e webcam pelo SFU (simulcast, E2EE), fallback mesh, saúde da transmissão, Ao vivo | `frontend/app/cloudflare-sfu.ts`, `backend/Integrations/CloudflareSfuService.cs` | [media-and-webrtc.md](../agent-index/media-and-webrtc.md) | `tests/sfu-*.test.mjs`, `tests/stream-*.test.mjs`, `tests/live-watch.test.mjs`, `tests/e2ee.test.mjs`, `npm run test:webrtc`, `tests/backend/CloudflareSfuServiceTests.cs` | `media-realtime` |
| PRESENCE | online/ausente/offline, presença de voz, digitação | `backend/Realtime/VoiceRosterBridge.cs`, `frontend/app/workspace-client/voice-roster.ts` | [realtime.md](../agent-index/realtime.md) | `tests/voice-roster.test.mjs`, `tests/backend/VoiceRosterBridgeTests.cs` | `media-realtime` |
| WORKSPACE | hub `/ws/workspace` por sessão, configurações pessoais | `backend/Realtime/WorkspaceRealtime.cs` | [realtime.md](../agent-index/realtime.md) | `tests/realtime-resilience.test.mjs`, `tests/profile-sync.test.mjs` | `media-realtime` |
| MEDIA | upload R2, proxy de mídia, GIF, YouTube, figurinhas, CDN | `backend/Integrations/CloudflareR2Service.cs`, `backend/Integrations/MediaProxyService.cs` | [media-and-webrtc.md](../agent-index/media-and-webrtc.md) | `tests/media-url.test.mjs`, `tests/backend/MyInstantsServiceTests.cs` | `backend`, ARQ-01 |
| PLAYBACK_SYNC | sessão sincronizada de arquivo e YouTube | `frontend/app/playback-sync.ts` | [media-and-webrtc.md](../agent-index/media-and-webrtc.md) | `tests/playback-sync.test.mjs`, `tests/watch-on-demand.test.mjs` | `media-realtime` |
| FILMESJR | catálogo privado FilmesJr | `backend/Integrations/FilmesJrCatalogService.cs` | [media-and-webrtc.md](../agent-index/media-and-webrtc.md) | `tests/backend/FilmesJrCatalogServiceTests.cs` | `backend` |
| UI | componentes compartilhados e tokens | `frontend/app/ui/index.ts`, `frontend/app/globals.css` | [design-system.md](../../.claude/docs/design-system.md) | `tests/notice.test.mjs`, `tests/floating-popover-hooks.test.mjs` | `ui` |
| QUALITY_REPORT | relatório automático de transmissão ruim e de chamada presa sem conexão por e-mail ([ADR 0006](../adr/0006-relatorio-automatico-de-qualidade.md)) | `frontend/app/room-client/quality-report.ts`, `frontend/app/room-client/watch-report.ts`, `frontend/app/room-client/connection-report.ts`, `POST /api/calls/{roomId}/quality-reports`, `backend/Services/QualityReportService.cs` | [api.md](../agent-index/api.md), [database.md](../agent-index/database.md) | `tests/quality-report.test.mjs`, `tests/watch-report.test.mjs`, `tests/connection-report.test.mjs`, `tests/backend/QualityReportRulesTests.cs` | `media-realtime`, `backend` |
| BUG_REPORT | relato de bug por e-mail | `frontend/app/bug-report.tsx`, `POST /api/bug-reports` | este índice | `tests/bug-report.test.mjs` | `ui`, `backend` |
| DESKTOP | app Windows WPF/WebView2, captura nativa, atualização; app Linux em Rust | `desktop/Concord.Desktop/`, `desktop-linux/`, `frontend/app/concord-desktop.ts`, `backend/Integrations/DesktopFeedService.cs` | [desktop.md](../agent-index/desktop.md) | `desktop/Concord.Desktop.Tests/`, `tests/desktop-*.test.mjs`, `tests/backend/DesktopFeedServiceTests.cs` | `desktop` |
| DEPLOY | frontend/worker/CSP, Docker, Railway, env | `frontend/worker/index.ts`, `docker-compose.yml` | [deployment.md](../agent-index/deployment.md) | `tests/rendered-html.test.mjs` (CSP) | `edge-deploy` |

As regras por diretório (`frontend`, `ui`, `backend`…) são os arquivos de
[`.claude/rules/`](../../.claude/rules/); os IDs estão em
[`docs/architecture/rules.md`](../architecture/rules.md).

Impacto entre módulos antes de mudar: [change-impact-map.md](../agent-index/change-impact-map.md).
Inconsistências conhecidas: [unresolved.md](../agent-index/unresolved.md).
