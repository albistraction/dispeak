# API — inventário de endpoints

`[MODULE:AUTH]` `[MODULE:SERVERS]` `[MODULE:FRIENDS]` `[MODULE:DIRECT]`
`[MODULE:NOTIFICATIONS]` `[MODULE:REACTIONS]` `[MODULE:VOICE]`
`[MODULE:MEDIA]` `[MODULE:FILMESJR]`

Todos os endpoints estão inline em
[`backend/Program.cs`](../../backend/Program.cs). "Auth" = precisa de sessão
válida (`CurrentUser()`, cookie `circulo_session`); "Admin" = precisa
`role == "admin"`. DTOs de request/response em
[`backend/Models.cs`](../../backend/Models.cs). Resposta de sucesso é sempre
objeto nomeado (nunca array na raiz); erro sempre
`{ "message": "texto em pt-BR" }`.

## Saúde e mídia

| Método | Rota | Auth | Rate limit | Request | Response | Arquivo | Consumidor no frontend |
|---|---|---|---|---|---|---|---|
| GET | `[ENDPOINT:GET:/health]` | não | — | — | `{status}` | Program.cs:75 | healthcheck de deploy (Railway/Docker), não chamado pelo app |
| GET | `[ENDPOINT:GET:/api/media/proxy]` | sim | — | query `url` | binário (imagem) | Program.cs:77 | `app/media-url.ts` (`displayedMediaUrl`), `app/chat-voice-note.tsx` |
| GET | `[ENDPOINT:GET:/api/gifs/search]` | sim | `media-search` | query `q`, `pos` | `GiphyGifSearch{results,next}` | Program.cs:87 | `app/room-client.tsx` (busca de GIF no chat) |
| GET | `[ENDPOINT:GET:/api/gifs/featured]` | sim | `media-search` | — | idem | Program.cs:98 | `app/room-client.tsx` |
| GET | `[ENDPOINT:GET:/api/youtube/search]` | sim | `media-search` | query `q` | `YouTubeSearchResult{results}` | Program.cs:106 | `app/room-client.tsx` (Watch Together) |
| GET | `[ENDPOINT:GET:/api/myinstants/search]` | sim | `media-search` | query `q`, `page` | `MyInstantsSearchResult{results,page,hasNext}` | Program.cs:228 | `app/workspace-client.tsx` (soundboard) |
| GET | `[ENDPOINT:GET:/api/myinstants/trending]` | sim | `media-search` | query `page` | idem | Program.cs:237 | `app/workspace-client.tsx` (soundboard, aba "Em alta") |
| GET | `[ENDPOINT:GET:/api/filmesjr/featured]` | sim | `media-search` | — | `FilmesJrSearchResult{results}` com imagens HTTPS normalizadas | Program.cs | `app/room-client.tsx` (capas iniciais do catálogo privado via proxy autenticado) |
| GET | `[ENDPOINT:GET:/api/filmesjr/search]` | sim | `media-search` | query `q` | `FilmesJrSearchResult{results}` | Program.cs | `app/room-client.tsx` (catálogo privado no player sincronizado) |
| GET | `[ENDPOINT:GET:/api/filmesjr/titles/{id}]` | sim | `media-search` | id interno UUID ou externalId | `{title: FilmesJrTitle}`; consulta primeiro o detalhe ao vivo e, para UUID não encontrado, recua ao catálogo persistido | Program.cs | `app/room-client.tsx` (filme/temporadas/episódios) |
| POST | `[ENDPOINT:POST:/api/media/upload]` | sim | `media-upload` | multipart `IFormFile` | `{media: StoredMedia}` | Program.cs:116 | `app/room-client.tsx` (anexo de chat), `app/workspace-client.tsx` (avatar/banner/ícone de servidor) |
| POST | `[ENDPOINT:POST:/api/media/import]` | sim | `media-upload` | `ImportMediaRequest{Url}` | `{media}` | Program.cs:127 | `app/room-client.tsx` (colar link vira figurinha/imagem) |

## Sinalização de voz e chamada (WebRTC)

| Método | Rota | Auth | Rate limit | Request | Response | Arquivo | Consumidor |
|---|---|---|---|---|---|---|---|
| POST | `[ENDPOINT:POST:/api/voice/{channelId}/signal-ticket]` | sim | `turn` | query opcional `resumeSessionId` | 200 `{ticket,sessionId,turnConfigured,iceServers,turnExpiresAt}`; retomada reivindica atomicamente sessão `active/lingering`; 409 `{message,retryable:true,retryAfterMs:1000}` somente se outro claim já está em voo | Program.cs | **nenhum uso confirmado no frontend atual** — ver [unresolved.md](unresolved.md) |
| GET | `[ENDPOINT:GET:/api/voice/{channelId}/ice-servers]` | sim | `turn` | — | `{turnConfigured,iceServers,turnExpiresAt}` | Program.cs:157 | idem, sem uso confirmado |
| GET | `[ENDPOINT:GET:/ws/voice/{channelId}]` | ticket na query | — | upgrade WS | — | Program.cs:166 | idem, sem uso confirmado |
| POST | `[ENDPOINT:POST:/api/calls/{roomId}/signal-ticket]` | sim | `turn` | query opcional `resumeSessionId` | idem; preserva o ID inclusive na corrida browser-1006/backend-FIN | Program.cs | `app/room-client.tsx` — **rota real usada tanto para voz de canal quanto para chamada privada** (confirmado por grep) |
| GET | `[ENDPOINT:GET:/api/calls/{roomId}/ice-servers]` | sim | `turn` | — | idem | Program.cs:182 | `app/room-client.tsx`, confirmado |
| GET | `[ENDPOINT:GET:/ws/calls/{roomId}]` | ticket na query | — | upgrade WS | — | Program.cs:191 | `app/room-client.tsx`, confirmado — ver [realtime.md](realtime.md) |
| POST | `[ENDPOINT:POST:/api/calls/{roomId}/sfu/sessions]` | sim | `sfu` | — | `{configured,sessionId?}` | Program.cs | `app/cloudflare-sfu.ts`; cria sessão sem expor App Secret |
| POST | `[ENDPOINT:POST:/api/calls/{roomId}/sfu/sessions/{sessionId}/tracks]` | sim | `sfu` | SDP + tracks locais/remotas | resposta de negociação Cloudflare | Program.cs | `app/cloudflare-sfu.ts` |
| PUT | `[ENDPOINT:PUT:/api/calls/{roomId}/sfu/sessions/{sessionId}/renegotiate]` | sim | `sfu` | SDP answer | resposta Cloudflare | Program.cs | `app/cloudflare-sfu.ts` |
| PUT | `[ENDPOINT:PUT:/api/calls/{roomId}/sfu/sessions/{sessionId}/tracks/close]` | sim | `sfu` | tracks a fechar | resposta Cloudflare | Program.cs | `app/cloudflare-sfu.ts` |
| POST | `[ENDPOINT:POST:/api/direct/{conversationId}/calls]` | sim | — | — | 201 `{call}` | Program.cs:382 | `app/workspace-client.tsx` (`startPrivateCall`); empurra `call_changed` pelo hub de workspace (ver abaixo) e agenda expiração de chamada não atendida (61s) |
| GET | `[ENDPOINT:GET:/api/private-calls/active]` | sim | — | — | `{call}` (no-store) | Program.cs:374 | `app/workspace-client.tsx`, chamado no mount e ao receber `call_changed` — não é mais poll de 1000ms |
| POST | `[ENDPOINT:POST:/api/private-calls/{callId}/{action}]` | sim | — | action=accept\|reject\|end | `{call}` | Program.cs:390 | `app/workspace-client.tsx`; empurra `call_changed` |

## Autenticação e administração — ver [authentication.md](authentication.md) para o fluxo completo

| Método | Rota | Auth | Rate limit | Request | Response | Arquivo |
|---|---|---|---|---|---|---|
| POST | `[ENDPOINT:POST:/api/auth/register]` | não | `auth` (12/min/IP) | `RegisterRequest{DisplayName,Username,Email,Password}` | 201 admin ou 202 pending | Program.cs:197 |
| POST | `[ENDPOINT:POST:/api/auth/login]` | não | `auth` | `LoginRequest{Email,Password}` | `{user}` + cookie | Program.cs:226 |
| POST | `[ENDPOINT:POST:/api/auth/forgot-password]` | não | `password-reset-request` (6/h/IP) | `ForgotPasswordRequest{Email}` | 202 genérico, sem revelar se a conta existe; 503 para todos os endereços quando o transporte de e-mail não está configurado | Program.cs |
| POST | `[ENDPOINT:POST:/api/auth/reset-password]` | token no body | `auth` | `ResetPasswordRequest{Token,Password}` | 200 e revoga sessões, ou 400 se inválido/expirado/usado | Program.cs |
| POST | `[ENDPOINT:POST:/api/auth/logout]` | não | — | — | 204 + apaga cookie | Program.cs:239 |
| POST | `[ENDPOINT:POST:/api/auth/logout-all]` | sim | `auth` | — | `{sessionsRemoved}` + apaga cookie — "sair de todos os dispositivos", apaga TODA sessão do usuário, inclusive a atual | Program.cs |
| GET | `[ENDPOINT:GET:/api/auth/me]` | sim | — | — | `{user}` | Program.cs:246 |
| GET | `[ENDPOINT:GET:/api/admin/pending]` | admin | — | — | `{users[]}` | Program.cs:252 |
| POST | `[ENDPOINT:POST:/api/admin/approve]` | admin | — | `{UserId}` | `{approved:true}` | Program.cs:259 |
| GET | `[ENDPOINT:GET:/api/admin/approve-token]` | token na URL | — | query `token` | HTML | Program.cs:266 |

## Perfil e conta

| Método | Rota | Auth | Request | Response | Arquivo | Consumidor |
|---|---|---|---|---|---|---|
| GET | `[ENDPOINT:GET:/api/profile]` | sim | — | `{user}` | Program.cs:281 | `app/workspace-client.tsx` |
| GET | `[ENDPOINT:GET:/api/profiles/{userId}]` | sim | — | `{user}` via `PublicProfile()` — mesmo shape de `PublicUser()` **sem `email`** (corrigido em 2026-10-15, vazava o email de qualquer usuário) | Program.cs:287 | `app/workspace-client.tsx` (`openProfile`) |
| PATCH | `[ENDPOINT:PATCH:/api/profile]` | sim | `UpdateProfileRequest` | `{user}` | Program.cs:294 | `app/workspace-client.tsx` (`saveSettings`) |
| PATCH | `[ENDPOINT:PATCH:/api/profile/status]` | sim | `{Status}` (online\|away\|busy\|do_not_disturb\|invisible) | `{user}` | Program.cs:309 | `app/workspace-client.tsx`; empurra `members_changed` (hub de workspace) a todo colega de servidor |

## `[MODULE:FRIENDS]` Amizades

| Método | Rota | Auth | Request | Response | Consumidor |
|---|---|---|---|---|---|
| GET | `[ENDPOINT:GET:/api/friends]` | sim | — | `FriendOverview{friends,incoming,outgoing}` | `app/workspace-client.tsx`, chamado no mount e ao receber `social_changed` do hub de workspace — não é mais poll de 4000ms |
| POST | `[ENDPOINT:POST:/api/friends/requests]` | sim | `{UserId}` | 202 `{sent:true}` | `app/workspace-client.tsx`; empurra `social_changed` a remetente e destinatário |
| POST | `[ENDPOINT:POST:/api/friends/requests/{id}/{action}]` | sim | action=accept\|reject | `{accepted}` | `app/workspace-client.tsx`; empurra `social_changed` |
| DELETE | `[ENDPOINT:DELETE:/api/friends/{friendId}]` | sim | — | 204 | `app/workspace-client.tsx`; empurra `social_changed` |
| GET | `[ENDPOINT:GET:/api/users/search]` | sim | `user-search` rate limit; query `q` (@username) | `{user: UserSearchResult}` | `app/workspace-client.tsx` (`searchFriend`) |

## `[MODULE:DIRECT]` Mensagens diretas e conversas

| Método | Rota | Auth | Request | Response | Consumidor |
|---|---|---|---|---|---|
| GET | `[ENDPOINT:GET:/api/direct]` | sim | — | `{conversations[]}` | `app/workspace-client.tsx`, chamado junto de `/api/friends` (mesmo gatilho `social_changed`) |
| POST | `[ENDPOINT:POST:/api/direct]` | sim | `{UserId}` | `{conversation}` (exige amizade) | `app/workspace-client.tsx` (`startDirect`); empurra `social_changed` |
| GET | `[ENDPOINT:GET:/api/direct/{conversationId}/messages]` | sim | — | `{messages[]}` | `app/room-client.tsx` (`messageScope="direct"`) |
| POST | `[ENDPOINT:POST:/api/direct/{conversationId}/messages]` | sim | `PostMessageRequest` | 201 `{message}` | `app/room-client.tsx`; empurra `mention_changed` a quem foi @mencionado |
| GET/POST/DELETE | `[ENDPOINT:GET:/api/direct/{conversationId}/typing]` | sim | — | `{users[]}` | `app/room-client.tsx` — confirmado por grep (`typingEndpoint`) |
| PATCH | `[ENDPOINT:PATCH:/api/direct/{conversationId}/messages/{messageId}]` | sim | `{Body}` | `{message}` | `app/room-client.tsx` |
| POST | `[ENDPOINT:POST:/api/direct/{conversationId}/messages/{id}/reactions]` | sim | `ToggleMessageReactionRequest{Kind,Value}` | `{reactions[]}` | `app/room-client.tsx` — confirmado por grep |
| GET | `[ENDPOINT:GET:/api/direct/{conversationId}/mentions]` | sim | query `q` | `{users[]}` | `app/room-client.tsx` — confirmado por grep (`mentionEndpoint`) |

## `[MODULE:SERVERS]` Servidores, canais e mensagens de canal

| Método | Rota | Auth | Request | Response | Consumidor |
|---|---|---|---|---|---|
| GET | `[ENDPOINT:GET:/api/servers]` | sim | — | `{servers[]}` | `app/workspace-client.tsx` |
| POST | `[ENDPOINT:POST:/api/servers]` | sim | `{Name}` | 201 `{server}` | `app/workspace-client.tsx` |
| PATCH | `[ENDPOINT:PATCH:/api/servers/{serverId}]` | dono/admin | `UpdateServerProfileRequest` | `{server}` | `app/workspace-client.tsx` (`saveServerProfile`) |
| DELETE | `[ENDPOINT:DELETE:/api/servers/{serverId}]` | dono/admin | — | 204 | `app/workspace-client.tsx` |
| GET | `[ENDPOINT:GET:/api/servers/{serverId}/members]` | membro | — | `{members[]}` | `app/workspace-client.tsx` (`openMembers`; e `refreshMembers`, chamado quando o painel está aberto e chega `members_changed` do hub de workspace — não é mais poll de 4000ms) |
| POST | `[ENDPOINT:POST:/api/servers/{serverId}/invites]` | membro | — | `{invite}` | `app/workspace-client.tsx` |
| POST | `[ENDPOINT:POST:/api/invites/{token}/accept]` | sim | — | `{serverId}` | `app/workspace-client.tsx` (via hash `#invite=`); empurra `members_changed` a todo membro do servidor |
| POST | `[ENDPOINT:POST:/api/servers/{serverId}/channels]` | membro | `{Name,Kind}` | 201 `{channel}` | `app/workspace-client.tsx` |
| DELETE | `[ENDPOINT:DELETE:/api/channels/{channelId}]` | criador/dono/admin | — | 204 | `app/workspace-client.tsx` |
| GET | `[ENDPOINT:GET:/api/channels/{channelId}/messages]` | membro | — | `{messages[]}` | `app/room-client.tsx` (`messageScope="channel"`) |
| POST | `[ENDPOINT:POST:/api/channels/{channelId}/messages]` | sim | `PostMessageRequest` | 201 `{message}` | `app/room-client.tsx`; empurra `mention_changed` a quem foi @mencionado |
| GET/POST/DELETE | `[ENDPOINT:GET:/api/channels/{channelId}/typing]` | sim | — | `{users[]}` | `app/room-client.tsx` |
| PATCH | `[ENDPOINT:PATCH:/api/channels/{channelId}/messages/{messageId}]` | sim | `{Body}` | `{message}` | `app/room-client.tsx` |
| POST | `[ENDPOINT:POST:/api/channels/{channelId}/messages/{id}/reactions]` | sim | `ToggleMessageReactionRequest` | `{reactions[]}` | `app/room-client.tsx` |
| GET | `[ENDPOINT:GET:/api/channels/{channelId}/mentions]` | sim | query `q` | `{users[]}` | `app/room-client.tsx` |
| GET | `[ENDPOINT:GET:/api/stickers]` | sim | — | `{stickers[]}` | `app/room-client.tsx` |
| POST | `[ENDPOINT:POST:/api/stickers]` | sim | `{Name,Url}` | 201 `{sticker}` | `app/room-client.tsx` |

## `[MODULE:NOTIFICATIONS]` Notificações (menções)

| Método | Rota | Auth | Request | Response | Consumidor |
|---|---|---|---|---|---|
| GET | `[ENDPOINT:GET:/api/notifications]` | sim | — | `{notifications[]}` | `app/workspace-client.tsx`, chamado no mount e ao receber `mention_changed` do hub de workspace — não é mais poll de 3000ms |
| POST | `[ENDPOINT:POST:/api/notifications/{id}/read]` | sim | — | 204 | `app/workspace-client.tsx` |

## `[MODULE:WORKSPACE]` Hub de tempo real da sessão de usuário

Substitui o polling REST periódico que existia em `app/workspace-client.tsx`
(chamada privada, amizades/DMs, membros de servidor, menções e presença de
voz global) por eventos empurrados. Uma conexão por aba/dispositivo logado
(não por sala) — ver [`backend/WorkspaceRealtime.cs`](../../backend/WorkspaceRealtime.cs)
e [realtime.md](realtime.md#hub-de-workspace-sessão-de-usuário).

| Método | Rota | Auth | Rate limit | Response | Consumidor |
|---|---|---|---|---|---|
| POST | `[ENDPOINT:POST:/api/workspace/signal-ticket]` | sim | `workspace-ticket` (30/min/IP) | `{ticket}` | `app/workspace-client.tsx` |
| GET | `[ENDPOINT:GET:/ws/workspace]` | ticket na query | — | upgrade WS | `app/workspace-client.tsx` |

Eventos servidor→cliente (`{type, payload?}`): `call_changed`, `social_changed`,
`members_changed` (payload opcional `{serverId}`), `mention_changed`,
`voice_roster_changed` (payload `{kind: "joined"\|"updated"\|"left", member: VoiceMember}`).
Os quatro primeiros são só "algo mudou" — o cliente decide o refetch certo;
`voice_roster_changed` já carrega o dado, reaproveitando `upsertRealtimePresence`/
`removeRealtimePresence` (o mesmo caminho já usado pela presença P2P da sala ativa).

## `[MODULE:PRESENCE]` Presença geral e presença de voz

| Método | Rota | Auth | Request | Response | Consumidor |
|---|---|---|---|---|---|
| POST | `[ENDPOINT:POST:/api/presence/heartbeat]` | sim | `PresenceHeartbeatRequest{SessionId,LastActivityAt}`; rate limit `presence` | `{presenceStatus}` efetivo | `app/workspace-client.tsx`, heartbeat de 20s (inalterado — fora do escopo da migração para WebSocket) |
| POST | `[ENDPOINT:POST:/api/presence/leave]` | sim | query `sessionId`; rate limit `presence` | 204 | `app/workspace-client.tsx` (`pagehide`/desmontagem) |
| GET | `[ENDPOINT:GET:/api/voice/presence]` | sim | — | `{members[]}` (no-store) | `app/workspace-client.tsx`, chamado só no mount/resync — deltas chegam por `voice_roster_changed` (ver hub de workspace acima), não é mais poll de 3000ms |
| POST | `[ENDPOINT:POST:/api/voice/{channelId}/presence]` | sim | `VoicePresenceRequest{Level,Muted,OutputMuted}` | `{joined:true}` | `app/workspace-client.tsx`, só a chamada única de registro ao entrar na sala (`registerVoice`) — o heartbeat periódico de 1500ms foi removido |
| DELETE | `[ENDPOINT:DELETE:/api/voice/presence]` | sim | — | 204 | `app/workspace-client.tsx` |
| POST | `[ENDPOINT:POST:/api/voice/presence/leave]` | sim | — | 204 | `app/workspace-client.tsx` (via `sendBeacon` no `pagehide`) |

## Divergência confirmada: rotas `/api/voice/{channelId}/signal-ticket`, `/api/voice/{channelId}/ice-servers` e `/ws/voice/{channelId}`

Existem no backend (`Program.cs:140-166`) mas **nenhum arquivo em `app/`
chama essas três rotas** — confirmado por busca textual em todo `app/`. O
frontend usa exclusivamente `/api/calls/{roomId}/...` e `/ws/calls/{roomId}`
para sinalização, tanto de voz de canal quanto de chamada privada (o
`roomId` é o `activeVoiceChannelId`, que vale tanto para um `channelId` de
sala quanto para o id de uma chamada privada). As rotas `/api/voice/...`
usadas de fato pelo frontend são outras — `/api/voice/presence`,
`/api/voice/{channelId}/presence`, `/api/voice/presence/leave` — que são a
heartbeat **REST** de presença, sem relação com sinalização WebRTC. Ver
[unresolved.md](unresolved.md) para a hipótese (não confirmada) de que as
três rotas de sinalização em `/api/voice/` são código morto de uma versão
anterior antes da unificação com `/api/calls/`.
