# Inventário de fluxos (para revisão)

Lista de todos os pontos de entrada do Dispeak agrupados em fluxos de negócio, para alguém revisar **antes** da documentação detalhada de cada fluxo (passo 4 da [SF-1807](README.md)). A coluna "Doc" mostra em negrito o documento de fluxo, quando já existe (passo 4, 2026-12-13), e o material técnico que havia antes.

**Como foi levantado:** todas as rotas `app.Map*` de `backend/Endpoints/*.cs` (95 rotas HTTP e 3 WebSockets), os 4 serviços em segundo plano registrados em `backend/Configuration/ServiceRegistration.cs:75-79`, as rotas próprias do Worker (`frontend/worker/index.ts:60-63`), as telas e ações do frontend que chamam essas rotas e as mensagens trocadas direto entre participantes (canal de dados P2P, `frontend/app/room-client/types.ts`), que não passam pelo backend. Não há fila, trigger nem procedure no banco.

**Prioridade sugerida:** **alta** = o produto não funciona sem isso, ou o fluxo carrega regra não negociável (mídia fora do backend, cifra, privacidade); **média** = uso frequente, com regra própria; **baixa** = apoio, administração ou consulta simples.

## Contas e acesso ([módulo](modules/contas.md))

| # | Fluxo | Pontos de entrada | Prioridade | Doc |
|---|---|---|---|---|
| 1 | Cadastro e aprovação da conta (a primeira vira administradora; e-mail ao administrador com link de aprovação de 7 dias) | Tela "Pedir uma conta" (`frontend/app/account-gate.tsx:115`); `POST /api/auth/register` (`backend/Endpoints/AuthEndpoints.cs:11`); painel do administrador (`frontend/app/features/account/admin-panel.tsx:15`): `GET /api/admin/pending`, `POST /api/admin/approve` (`AdminEndpoints.cs:10`, `:28`); link do e-mail `GET /api/admin/approve-token` (`AdminEndpoints.cs:35`) | alta | **[cadastro-e-aprovacao](flows/cadastro-e-aprovacao.md)** · técnico: [authentication.md](https://github.com/albistraction/dispeak/blob/main/docs/agent-index/authentication.md) |
| 2 | Login, sessão e saída (cookie de 30 dias, sair deste ou de todos os aparelhos, limpeza de hora em hora) | Tela de login (`account-gate.tsx:159`); `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout`, `POST /api/auth/logout-all` (`AuthEndpoints.cs:40`, `:104`, `:84`, `:95`); job `SessionCleanupService` (`backend/Services/SessionCleanupService.cs:9`) | alta | **[login-e-sessao](flows/login-e-sessao.md)** · técnico: authentication.md |
| 3 | Recuperação de senha (link de 30 min por e-mail, uso único, derruba as outras sessões) | "Esqueceu sua senha?" (`account-gate.tsx:154`); `POST /api/auth/forgot-password` (`AuthEndpoints.cs:53`); link `#reset-password=` (`account-gate.tsx:19`); `POST /api/auth/reset-password` (`AuthEndpoints.cs:73`) | média | **[recuperacao-de-senha](flows/recuperacao-de-senha.md)** · técnico: authentication.md |
| 4 | Editar perfil e ver perfil de outra pessoa | Editor de perfil (`frontend/app/workspace-client/profile-editor.tsx`); `GET/PATCH /api/profile`, `GET /api/profiles/{userId}` (`ProfileEndpoints.cs:10`, `:23`, `:16`); upload de avatar/banner pelo fluxo 31 | baixa | — |
| 5 | Presença (online, ausente, ocupado, não incomodar, invisível) | Seletor de status: `PATCH /api/profile/status` (`ProfileEndpoints.cs:38`); sinal de vida de cada aba: `POST /api/presence/heartbeat`, `POST /api/presence/leave` (`ProfileEndpoints.cs:54`, `:67`); view `effective_user_presence` | média | técnico: [realtime.md](https://github.com/albistraction/dispeak/blob/main/docs/agent-index/realtime.md) |

## Comunidades ([módulo](modules/comunidades.md))

| # | Fluxo | Pontos de entrada | Prioridade | Doc |
|---|---|---|---|---|
| 6 | Criar servidor e editar o perfil do servidor | Diálogo "criar servidor" (`frontend/app/workspace-client/create-server-dialog.tsx`); `POST /api/servers`, `PATCH /api/servers/{id}`, `GET /api/servers`, `GET /api/servers/{id}/counts` (`ServerEndpoints.cs:26`, `:38`, `:10`, `:18`) | média | — |
| 7 | Convidar e entrar por convite (link de 7 dias, reutilizável; prévia antes de aceitar) | Gerar link (`frontend/app/workspace-client.tsx:1385`); `POST /api/servers/{id}/invites` (`ServerEndpoints.cs:57`); abrir `#invite=`: `GET /api/invites/{token}/preview`, `POST /api/invites/{token}/accept` (`ServerEndpoints.cs:77`, `:65`; `workspace-client.tsx:432`) | alta | **[convite-e-entrada-no-servidor](flows/convite-e-entrada-no-servidor.md)** |
| 8 | Criar e apagar canais | `POST /api/servers/{id}/channels` (`ServerEndpoints.cs:92`); `DELETE /api/channels/{id}` (`ChannelEndpoints.cs:10`) — só quem criou o canal, o dono do servidor ou um administrador; apagar encerra a chamada do canal | média | — |
| 9 | Cargos de membros (criar, ordenar, editar, apagar, dar e tirar) | Configurações do servidor → cargos (`frontend/app/workspace-client/server-roles-settings.tsx`); `GET/POST /api/servers/{id}/roles`, `PUT .../roles/order`, `PATCH/DELETE .../roles/{roleId}`, `PUT/DELETE .../members/{memberId}/roles/{roleId}` (`ServerRoleEndpoints.cs:10`, `:18`, `:31`, `:43`, `:56`, `:66`) | baixa | técnico: [arquitetura.md › Cargos](https://github.com/albistraction/dispeak/blob/main/.claude/docs/arquitetura.md) |
| 10 | Sair do servidor e apagar servidor | `POST /api/servers/{id}/leave` (`ServerEndpoints.cs:111`, SF-1002); `DELETE /api/servers/{id}` (`ServerEndpoints.cs:127`); lista de membros `GET /api/servers/{id}/members` (`ServerEndpoints.cs:48`) | média | — |

## Chat ([módulo](modules/chat.md))

| # | Fluxo | Pontos de entrada | Prioridade | Doc |
|---|---|---|---|---|
| 11 | Enviar mensagem (canal ou direta) com anexo, resposta e menção | Campo de mensagem (`frontend/app/room-client.tsx:7317`); `POST /api/channels/{id}/messages` (`ChannelEndpoints.cs:28`) e `POST /api/direct/{id}/messages` (`DirectEndpoints.cs:77`); validação comum (`EndpointSupport.cs:25`); busca de quem mencionar `GET .../mentions` (`ChannelEndpoints.cs:72`, `DirectEndpoints.cs:126`); aviso em tempo real pelo canal do workspace | alta | **[enviar-mensagem](flows/enviar-mensagem.md)** |
| 12 | Ler histórico e editar mensagem | `GET .../messages` (`ChannelEndpoints.cs:20`, `DirectEndpoints.cs:69`); `PATCH .../messages/{messageId}` (`ChannelEndpoints.cs:49`, `DirectEndpoints.cs:103`) | média | — |
| 13 | Reagir a mensagem (emoji ou figurinha; clicar de novo tira) | `POST .../messages/{messageId}/reactions` (`ChannelEndpoints.cs:62`, `DirectEndpoints.cs:116`) | baixa | — |
| 14 | Notificações de menção | `GET /api/notifications`, `POST /api/notifications/{id}/read` (`NotificationEndpoints.cs:10`, `:16`) | média | — |
| 15 | Indicador "digitando" | `GET/POST/DELETE .../typing` (`ChannelEndpoints.cs:39`, `DirectEndpoints.cs:93`); registro em memória (`backend/Realtime/ChatTypingRegistry.cs`) | baixa | — |
| 16 | Figurinhas próprias | `GET/POST /api/stickers` (`StickerEndpoints.cs:10`, `:16`) | baixa | — |

## Social ([módulo](modules/social.md))

| # | Fluxo | Pontos de entrada | Prioridade | Doc |
|---|---|---|---|---|
| 17 | Amizade (buscar pessoa, pedir, aceitar/recusar, desfazer) | `GET /api/users/search`, `POST /api/friends/requests`, `POST /api/friends/requests/{id}/{action}`, `DELETE /api/friends/{friendId}`, `GET /api/friends` (`FriendEndpoints.cs:45`, `:16`, `:25`, `:36`, `:10`) | média | — |
| 18 | Abrir conversa direta | `POST /api/direct`, `GET /api/direct` (`DirectEndpoints.cs:16`, `:10`); ordem da lista (`frontend/app/workspace-client/direct-order.ts`) | média | — |
| 19 | Chamada privada (ligar, tocar, atender/recusar, encerrar; expira em 60 s) | Botão de ligar (`workspace-client.tsx:1689`); `POST /api/direct/{id}/calls` (`DirectEndpoints.cs:34`); `POST /api/private-calls/{id}/{action}` (`DirectEndpoints.cs:58`; `workspace-client.tsx:1701`, `:856`); `GET /api/private-calls/active` (`DirectEndpoints.cs:26`); a conexão de voz é o fluxo 20 | alta | **[chamada-privada](flows/chamada-privada.md)** |

## Voz ([módulo](modules/voz.md))

| # | Fluxo | Pontos de entrada | Prioridade | Doc |
|---|---|---|---|---|
| 20 | Entrar na chamada e conectar a voz (ingresso de 45 s, STUN/TURN, WebSocket de sinalização, malha P2P) | Clique no canal de voz; `POST /api/calls/{roomId}/signal-ticket` (`VoiceEndpoints.cs:48`; `room-client.tsx:1665`); `GET /api/calls/{roomId}/ice-servers` (`VoiceEndpoints.cs:75`); WebSocket `/ws/calls/{roomId}` (`VoiceEndpoints.cs:167`; `room-client.tsx:1677`). Rotas antigas equivalentes só para canal: `/api/voice/{channelId}/signal-ticket`, `/ice-servers`, `/ws/voice/{channelId}` (`VoiceEndpoints.cs:11`, `:33`, `:42`) | alta | **[entrar-na-chamada-de-voz](flows/entrar-na-chamada-de-voz.md)** · técnico: [media-and-webrtc.md](https://github.com/albistraction/dispeak/blob/main/docs/agent-index/media-and-webrtc.md) |
| 21 | Reconexão da chamada e encerramento gracioso do backend | Lógica de recuperação (`frontend/app/room-client/connection-recovery.ts`, `call-connection-state.ts`); mensagem `server_draining` (`room-client/types.ts:55`); job `VoiceSignalingHostedService` (`ServiceRegistration.cs:75`, drena por 3 s); relatório de chamada presa (fluxo 27) | alta | **[reconexao-da-chamada](flows/reconexao-da-chamada.md)** · técnico: media-and-webrtc.md |
| 22a | Presença de voz (quem está em cada canal, mudo, falando) | `GET /api/voice/presence`, `POST /api/voice/{channelId}/presence`, `DELETE /api/voice/presence`, `POST /api/voice/presence/leave` (`VoiceEndpoints.cs:173`, `:197`, `:207`, `:215`); ponte com o roster (`backend/Realtime/VoiceRosterBridge.cs`) | média | técnico: realtime.md |
| 22b | Tratamento do microfone (supressão de ruído escolhível, trocada ao vivo) | Configurações → Voz e vídeo (`frontend/app/voice-settings.ts`; `room-client.tsx:4912`); só no navegador, sem rota | média | técnico: media-and-webrtc.md |
| 22c | Métricas de sinalização para o administrador | `GET /api/admin/realtime` (`AdminEndpoints.cs:20`); job `SignalingMetricsReporter` (`backend/Realtime/SignalingMetrics.cs:74`) | baixa | — |

## Transmissão ([módulo](modules/transmissao.md))

| # | Fluxo | Pontos de entrada | Prioridade | Doc |
|---|---|---|---|---|
| 23 | Compartilhar a tela ou a webcam (SFU cifrado, simulcast; fallback P2P) | Botão de compartilhar (`room-client.tsx:6245` tela, `:6557` webcam); sessões no SFU: `POST /api/calls/{roomId}/sfu/sessions`, `.../tracks`, `.../renegotiate`, `.../tracks/close`, `.../tracks/update`, `DELETE .../sfu/sessions/{id}` (`VoiceEndpoints.cs:87`, `:110`, `:122`, `:132`, `:146`, `:159`); chave de cifra pelo canal P2P (`e2ee_key`, `room-client/types.ts:96`) | alta | **[compartilhar-e-assistir-transmissao](flows/compartilhar-e-assistir-transmissao.md)** · técnico: [transmissao.md](https://github.com/albistraction/dispeak/blob/main/docs/transmissao.md), [ADR 0004](https://github.com/albistraction/dispeak/blob/main/docs/adr/0004-criptografia-ponta-a-ponta-no-sfu.md) |
| 24 | Assistir a uma transmissão ("Assistir", quem está assistindo, outra janela, miniplayer) | Capa "Assistir" (`frontend/app/room-client/live-watch.ts:21`); mesmas rotas do SFU do fluxo 23; `watch_state` no canal P2P (`types.ts:105`); janela separada (`room-client/stream-popout.ts`) | alta | **[compartilhar-e-assistir-transmissao](flows/compartilhar-e-assistir-transmissao.md)** · técnico: transmissao.md |
| 25 | Recuperar transmissão que caiu (republicar ou encerrar com aviso) | `sfu_republish_request` (`types.ts:62`); `room-client/sfu-recovery-controller.ts`, `keyframe-rescue.ts`; `request_mesh_fallback` (`types.ts:87`) | média | técnico: transmissao.md |
| 26 | Prioridade da voz sobre a tela (taxa da tela recua quando o ping da voz sobe) | `frontend/app/room-client/voice-priority.ts`; sem rota | baixa | — |
| 27 | Relatório automático de problema (transmissão travada, não abriu, chamada presa) | Gravação no navegador (`room-client/quality-report.ts`, `watch-report.ts`, `connection-report.ts`); pedido ao outro lado `quality_report_request` (`types.ts:102`); `POST /api/calls/{roomId}/quality-reports` (`QualityReportEndpoints.cs:17`; `room-client.tsx:3368`); job de envio `QualityReportService` (`backend/Services/QualityReportService.cs:7`) | alta | **[relatorio-automatico-de-qualidade](flows/relatorio-automatico-de-qualidade.md)** · [ADR 0006](https://github.com/albistraction/dispeak/blob/main/docs/adr/0006-relatorio-automatico-de-qualidade.md) |

## Assistir junto ([módulo](modules/assistir-junto.md))

| # | Fluxo | Pontos de entrada | Prioridade | Doc |
|---|---|---|---|---|
| 28 | Sessão sincronizada de vídeo (URL direta ou YouTube; condutor e seguidores) | Iniciar (`room-client.tsx:5309` vídeo, `:5560` YouTube); `sync_start`/`sync_state`/`sync_stop` no canal P2P (`types.ts:76-79`); busca `GET /api/youtube/search` (`MediaEndpoints.cs:39`); estado guardado pela sinalização (`types.ts:48`) | alta | **[sessao-sincronizada-de-video](flows/sessao-sincronizada-de-video.md)** · técnico: media-and-webrtc.md |
| 29 | Catálogo FilmesJr e "continuar de onde parou" | Tela do catálogo (`frontend/app/room-client/catalog.tsx`); `GET /api/filmesjr/search`, `/featured`, `/titles/{id}` (`MediaEndpoints.cs:65`, `:75`, `:83`); `GET/PUT /api/filmesjr/rooms/{roomId}/progress/{titleId}` (`MediaEndpoints.cs:94`, `:103`) | média | — |
| 30 | Votação de pausa | `vote_request`/`vote`/`vote_result` no canal P2P (`types.ts:67-69`; `room-client.tsx:7161`); sem rota | média | — |

## Mídia e anexos ([módulo](modules/midia.md))

| # | Fluxo | Pontos de entrada | Prioridade | Doc |
|---|---|---|---|---|
| 31 | Enviar arquivo ao R2 (anexo, avatar, banner, ícone, figurinha, `mensagem.txt`) | `POST /api/media/upload` (`MediaEndpoints.cs:113`); importar de URL externa `POST /api/media/import` (`MediaEndpoints.cs:124`) | alta | **[enviar-arquivo-ao-r2](flows/enviar-arquivo-ao-r2.md)** · técnico: media-and-webrtc.md |
| 32 | Proxy de mídia externa | `GET /api/media/proxy` (`MediaEndpoints.cs:10`) | média | — |
| 33 | Busca de GIF | `GET /api/gifs/search`, `/api/gifs/featured` (`MediaEndpoints.cs:20`, `:31`) | baixa | — |
| 34 | Soundboard (buscar e tocar som para todos) | `GET /api/myinstants/search`, `/trending` (`MediaEndpoints.cs:49`, `:58`); `soundboard_play` no canal P2P (`types.ts:93`; `room-client.tsx:2041`) | baixa | — |

## Desktop ([módulo](modules/desktop.md))

| # | Fluxo | Pontos de entrada | Prioridade | Doc |
|---|---|---|---|---|
| 35 | Instalar e atualizar o app desktop | Download na página inicial (`frontend/app/landing/landing-download.tsx`); `GET /api/desktop/manifest` (`SystemEndpoints.cs:39`); atualizador Velopack (`desktop/Concord.Desktop/Updates/VelopackNativeUpdater.cs:31`); publicação `.github/workflows/desktop-release.yml`; aviso de versão (`workspace-client/desktop-update-banner.tsx`) | média | técnico: [desktop/README.md](https://github.com/albistraction/dispeak/blob/main/desktop/README.md) |
| 36 | Captura nativa de tela e áudio de um jogo (Windows) | `desktop/Concord.Desktop/Capture/`, `Encoding/`, ponte `Bridge/`; lado da página `frontend/app/concord-desktop.ts`, `desktop-capture-video.ts`, `desktop-capture-audio.ts`; entra no fluxo 23 | média | [ADR 0005](https://github.com/albistraction/dispeak/blob/main/docs/adr/0005-codificacao-nativa-da-tela-no-desktop.md) |
| 37 | App Linux (abrir o Dispeak num Chromium controlado) | `desktop-linux/src/main.rs:21` | baixa | [desktop-linux/README.md](https://github.com/albistraction/dispeak/blob/main/desktop-linux/README.md) |

## Plataforma ([módulo](modules/plataforma.md))

| # | Fluxo | Pontos de entrada | Prioridade | Doc |
|---|---|---|---|---|
| 38 | Abrir o app (página inicial ou app, configuração de conexão em runtime, CSP) | `frontend/app/page.tsx:11` (decide entre página inicial e app); Worker: `/__dispeak/config` (configuração), `/__dispeak/version` e imagens (`frontend/worker/index.ts:60-63`); `GET /api/app-version` (`SystemEndpoints.cs:31`) | alta | **[abrir-o-app](flows/abrir-o-app.md)** · [ADR 0002](https://github.com/albistraction/dispeak/blob/main/docs/adr/0002-configuracao-de-conexao-em-runtime.md) |
| 39 | Canal de tempo real do workspace (mensagens novas, servidores, presença, chamadas) | `POST /api/workspace/signal-ticket` (`WorkspaceEndpoints.cs:13`; `workspace-client.tsx:775`); WebSocket `/ws/workspace` (`WorkspaceEndpoints.cs:20`; `workspace-client.tsx:778`) | alta | **[canal-de-tempo-real-do-workspace](flows/canal-de-tempo-real-do-workspace.md)** · técnico: realtime.md |
| 40 | Reportar um bug | `frontend/app/bug-report.tsx:147`; `POST /api/bug-reports` (`BugReportEndpoints.cs:15`) | baixa | — |
| 41 | Subida do backend (criação do schema, saúde) | `AppDatabase.InitializeAsync` (`backend/Data/Database.cs:16`); `GET /health`, `/health/ready` (`SystemEndpoints.cs:11`, `:17`) | média | técnico: [deployment.md](https://github.com/albistraction/dispeak/blob/main/docs/agent-index/deployment.md) |
| 42 | Preferências do aparelho (tema, fonte, sons, atalhos, notificações do sistema) | `frontend/app/workspace-client/use-app-preferences.ts`, `local-preferences.ts`; só no navegador, sem rota | baixa | — |

## Ferramentas internas (fora do produto)

Não viram fluxo de negócio, mas são pontos de entrada: `npm run voice-bench` (bancada de supressão de ruído, `frontend/scripts/voice-bench.mjs`), `npm run check:governance` (`tools/check-governance.mjs`), workflows `.github/workflows/ci.yml` e `sisflow-kb.yml`.

## Perguntas em aberto

- As rotas `/api/voice/{channelId}/signal-ticket`, `/api/voice/{channelId}/ice-servers` e `/ws/voice/{channelId}` parecem antigas, substituídas pelas de `/api/calls/{roomId}`. Não achei chamada a elas em `frontend/app/` (busquei `signal-ticket` e `new WebSocket`); podem existir para o app desktop ou para clientes antigos. Confirmar se ainda são usadas.
- Não há rota para renomear canal nem para trocar a senha com a pessoa logada (só a recuperação por e-mail). Confirmar se é intencional.
- Quem pode criar e apagar canais, convidar e apagar o servidor (só o dono ou qualquer membro) não foi conferido neste levantamento; fica para a documentação de cada fluxo.
