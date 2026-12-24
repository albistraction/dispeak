# API — inventário de endpoints

`[MODULE:AUTH]` `[MODULE:SERVERS]` `[MODULE:FRIENDS]` `[MODULE:DIRECT]`
`[MODULE:NOTIFICATIONS]` `[MODULE:REACTIONS]` `[MODULE:VOICE]`
`[MODULE:MEDIA]` `[MODULE:FILMESJR]`

Cada área tem um módulo em
[`backend/Endpoints/`](../../backend/Endpoints/) (`<Área>Endpoints.cs`, registrado em `Program.cs`); a coluna de origem aponta o arquivo. "Auth" = precisa de sessão
válida (`CurrentUser()`, cookie `circulo_session`); "Admin" = precisa
`role == "admin"`. DTOs de request/response em
[`backend/Contracts/Models.cs`](../../backend/Contracts/Models.cs). Resposta de sucesso é sempre
objeto nomeado (nunca array na raiz); erro sempre
`{ "message": "texto em pt-BR" }`.

## Saúde e mídia

| Método | Rota | Auth | Rate limit | Request | Response | Arquivo | Consumidor no frontend |
|---|---|---|---|---|---|---|---|
| GET | `[ENDPOINT:GET:/health]` | não | — | — | `{status}` | SystemEndpoints.cs | healthcheck de deploy (Railway/Docker), não chamado pelo app |
| GET | `[ENDPOINT:GET:/health/ready]` | não | — | — | 200 `{status:"ready"}`; 503 `{status:"draining"}` durante o graceful shutdown; 503 `{status:"degraded",reason}` se `REDIS_REQUIRED=true` e o backplane caiu | SystemEndpoints.cs | readiness do balanceador; separado do liveness para não receber tráfego novo enquanto drena o WS. Não chamado pelo app |
| GET | `[ENDPOINT:GET:/api/app-version]` | não | — | — | `FrontendVersionInfo{version,commit,builtAt}` de `FRONTEND_VERSION`/`FRONTEND_COMMIT`/`FRONTEND_BUILT_AT` | SystemEndpoints.cs | `desktop/Concord.Desktop/Updates/DesktopUpdateService.cs` (recarrega o WebView2 quando sai build novo do frontend) |
| GET | `[ENDPOINT:GET:/api/desktop/manifest]` | não | — | — | manifesto Velopack montado de `DESKTOP_FEED_URL`; 404 `{message}` se nada foi publicado | SystemEndpoints.cs | `frontend/app/workspace-client/desktop-update-banner.tsx` (fetch direto, sem cookie), `frontend/app/workspace-client.tsx` (botão "Baixar o app" da barra de servidores, fora do app desktop), `DesktopUpdateService.cs` |
| POST | `[ENDPOINT:POST:/api/media/resolve]` | sim | `media-search` | `ResolveMediaRequest{Url}` | `{url}` HTTPS do mesmo vídeo; 404 se não houver. Só lê cabeçalhos | MediaEndpoints.cs | `frontend/app/room-client.tsx` (`loadSecureSyncSource`) |
| GET | `[ENDPOINT:GET:/api/media/proxy]` | sim | — | query `url` | binário (imagem) | MediaEndpoints.cs | `frontend/app/media-url.ts` (`displayedMediaUrl`), `frontend/app/chat-voice-note.tsx` |
| GET | `[ENDPOINT:GET:/api/gifs/search]` | sim | `media-search` | query `q`, `pos` | `GiphyGifSearch{results,next}` | MediaEndpoints.cs | `frontend/app/room-client.tsx` (busca de GIF no chat) |
| GET | `[ENDPOINT:GET:/api/gifs/featured]` | sim | `media-search` | — | idem | MediaEndpoints.cs | `frontend/app/room-client.tsx` |
| GET | `[ENDPOINT:GET:/api/youtube/search]` | sim | `media-search` | query `q` | `YouTubeSearchResult{results}` | MediaEndpoints.cs | `frontend/app/room-client.tsx` (Watch Together) |
| GET | `[ENDPOINT:GET:/api/myinstants/search]` | sim | `media-search` | query `q`, `page` | `MyInstantsSearchResult{results,page,hasNext}` | MediaEndpoints.cs | `frontend/app/workspace-client.tsx` (soundboard) |
| GET | `[ENDPOINT:GET:/api/myinstants/trending]` | sim | `media-search` | query `page` | idem | MediaEndpoints.cs | `frontend/app/workspace-client.tsx` (soundboard, aba "Em alta") |
| GET | `[ENDPOINT:GET:/api/filmesjr/featured]` | sim | `media-search` | — | `FilmesJrSearchResult{results}` com imagens HTTPS normalizadas | MediaEndpoints.cs | `frontend/app/room-client.tsx` (capas iniciais do catálogo privado via proxy autenticado) |
| GET | `[ENDPOINT:GET:/api/filmesjr/search]` | sim | `media-search` | query `q` | `FilmesJrSearchResult{results}` | MediaEndpoints.cs | `frontend/app/room-client.tsx` (catálogo privado no player sincronizado) |
| GET | `[ENDPOINT:GET:/api/filmesjr/titles/{id}]` | sim | `media-search` | id interno UUID ou externalId | `{title: FilmesJrTitle}`; consulta primeiro o detalhe ao vivo e, para UUID não encontrado, recua ao catálogo persistido | MediaEndpoints.cs | `frontend/app/room-client.tsx` (filme/temporadas/episódios) |
| GET | `[ENDPOINT:GET:/api/filmesjr/rooms/{roomId:guid}/progress/{titleId}]` | sim | `media-search` | sala da chamada (canal de voz ou conversa direta, `CanAccessCallAsync` → 404) + id do título | `{progress}` (`FilmesJrProgress` ou `null`) (temporada, episódio, posição e duração em segundos, updatedAt) | MediaEndpoints.cs | `frontend/app/room-client.tsx` (continuar de onde a sala parou ao abrir o título) |
| PUT | `[ENDPOINT:PUT:/api/filmesjr/rooms/{roomId:guid}/progress/{titleId}]` | sim | `media-search` | `FilmesJrProgressRequest{seasonNumber?, episodeNumber?, positionSeconds, durationSeconds?}` validado por `FilmesJrProgressRules` (400 em pt-BR) | `{progress}`; upsert por sala+título, o último a gravar vence | MediaEndpoints.cs | `frontend/app/room-client.tsx` (quem conduz grava a cada ~15 s e ao pausar/trocar/terminar; só metadado, nunca mídia) |
| POST | `[ENDPOINT:POST:/api/media/upload]` | sim | `media-upload` | multipart `IFormFile` | `{media: StoredMedia}`; imagem/áudio pela assinatura, ou texto UTF-8 até 1 MB gravado como `mensagem.txt` (`text/plain`, download) | MediaEndpoints.cs | `frontend/app/room-client.tsx` (anexo de chat, fila do campo e `mensagem.txt`), `frontend/app/workspace-client.tsx` (avatar/banner/ícone de servidor) |
| POST | `[ENDPOINT:POST:/api/media/import]` | sim | `media-upload` | `ImportMediaRequest{Url}` | `{media}` | MediaEndpoints.cs | `frontend/app/room-client.tsx` (colar link vira figurinha/imagem) |

## Sinalização de voz e chamada (WebRTC)

| Método | Rota | Auth | Rate limit | Request | Response | Arquivo | Consumidor |
|---|---|---|---|---|---|---|---|
| POST | `[ENDPOINT:POST:/api/voice/{channelId}/signal-ticket]` | sim | `turn` | query opcional `resumeSessionId` | 200 `{ticket,sessionId,turnConfigured,iceServers,turnExpiresAt}`; retomada reivindica atomicamente sessão `active/lingering`; 409 `{message,retryable:true,retryAfterMs:1000}` somente se outro claim já está em voo | VoiceEndpoints.cs | **nenhum uso confirmado no frontend atual** — ver [unresolved.md](unresolved.md) |
| GET | `[ENDPOINT:GET:/api/voice/{channelId}/ice-servers]` | sim | `turn` | — | `{turnConfigured,iceServers,turnExpiresAt}` | VoiceEndpoints.cs | idem, sem uso confirmado |
| GET | `[ENDPOINT:GET:/ws/voice/{channelId}]` | ticket na query | — | upgrade WS | — | VoiceEndpoints.cs | idem, sem uso confirmado |
| POST | `[ENDPOINT:POST:/api/calls/{roomId}/signal-ticket]` | sim | `turn` | query opcional `resumeSessionId` | idem; preserva o ID inclusive na corrida browser-1006/backend-FIN | VoiceEndpoints.cs | `frontend/app/room-client.tsx` — **rota real usada tanto para voz de canal quanto para chamada privada** (confirmado por grep) |
| GET | `[ENDPOINT:GET:/api/calls/{roomId}/ice-servers]` | sim | `turn` | — | idem | VoiceEndpoints.cs | `frontend/app/room-client.tsx`, confirmado |
| GET | `[ENDPOINT:GET:/ws/calls/{roomId}]` | ticket na query | — | upgrade WS | — | VoiceEndpoints.cs | `frontend/app/room-client.tsx`, confirmado — ver [realtime.md](realtime.md) |

`iceServers` nas quatro rotas acima (`signal-ticket` e `ice-servers`, de voz e
de chamada) é `IceServerCredential[]` = `{urls: string[], username: string|null,
credential: string|null}[]`, montado por `IceStunServers.With`: primeiro o STUN
de `ICE_STUN_URLS` (um item por URL, `username`/`credential` nulos; padrão
`stun:stun.cloudflare.com:3478` e `stun:stun.l.google.com:19302`), depois os
servidores TURN da Cloudflare (com credencial temporária), sem repetir a URL
STUN que a Cloudflare também devolve. O STUN vem **mesmo com
`turnConfigured: false`**. No frontend, `safeStunServers`/`safeTurnServers`
(`frontend/app/room-client/rtc-config.ts`) separam os dois; `publicStunServers` só vale
até a primeira resposta.
| POST | `[ENDPOINT:POST:/api/calls/{roomId}/sfu/sessions]` | sim | `sfu` | — | `{configured,sessionId?}` | VoiceEndpoints.cs | `frontend/app/cloudflare-sfu.ts`; cria sessão sem expor App Secret |
| POST | `[ENDPOINT:POST:/api/calls/{roomId}/sfu/sessions/{sessionId}/tracks]` | sim | `sfu` | SDP + tracks locais/remotas | resposta de negociação Cloudflare; 400 `{message, code}` com `code` = `sfu_session_invalid` (sessão do chamador desconhecida), `sfu_track_unavailable` (track remota sem registro na sala) ou `sfu_request_invalid` | VoiceEndpoints.cs | `frontend/app/cloudflare-sfu.ts` (vira `SfuProxyError`) |
| PUT | `[ENDPOINT:PUT:/api/calls/{roomId}/sfu/sessions/{sessionId}/renegotiate]` | sim | `sfu` | SDP answer | resposta Cloudflare; 400 `{message, code: "sfu_session_invalid"}` | VoiceEndpoints.cs | `frontend/app/cloudflare-sfu.ts` |
| PUT | `[ENDPOINT:PUT:/api/calls/{roomId}/sfu/sessions/{sessionId}/tracks/close]` | sim | `sfu` | tracks a fechar | resposta Cloudflare; 400 com o mesmo `code` de `tracks` | VoiceEndpoints.cs | `frontend/app/cloudflare-sfu.ts` |
| PUT | `[ENDPOINT:PUT:/api/calls/{roomId}/sfu/sessions/{sessionId}/tracks/update]` | sim | `sfu` | `{tracks:[{location:"remote",sessionId,trackName,mid,simulcast:{preferredRid,priorityOrdering,ridNotAvailable}}]}` | resposta Cloudflare; 400 com o mesmo `code` de `tracks` (`sfu_request_invalid` sem `mid`, track local ou `preferredRid` inválido) | VoiceEndpoints.cs | `frontend/app/cloudflare-sfu.ts` (`setPreferredLayer`, troca de camada do simulcast com histerese, ADR 0003) |
| DELETE | `[ENDPOINT:DELETE:/api/calls/{roomId}/sfu/sessions/{sessionId}]` | sim | `sfu` | — | 204; 400 `{message, code: "sfu_session_invalid"}` se a sessão não for do usuário nesta sala | VoiceEndpoints.cs | `frontend/app/cloudflare-sfu.ts` (`close()`, melhor esforço): apaga o registro de autorização no backplane em vez de esperar o TTL |
| POST | `[ENDPOINT:POST:/api/direct/{conversationId}/calls]` | sim | — | — | 201 `{call}` | DirectEndpoints.cs | `frontend/app/workspace-client.tsx` (`startPrivateCall`); empurra `call_changed` pelo hub de workspace (ver abaixo) e agenda expiração de chamada não atendida (61s) |
| GET | `[ENDPOINT:GET:/api/private-calls/active]` | sim | — | — | `{call}` (no-store) | DirectEndpoints.cs | `frontend/app/workspace-client.tsx`, chamado no mount e ao receber `call_changed` — não é mais poll de 1000ms |
| POST | `[ENDPOINT:POST:/api/private-calls/{callId}/{action}]` | sim | — | action=accept\|reject\|end | `{call}` | DirectEndpoints.cs | `frontend/app/workspace-client.tsx`; empurra `call_changed` |

## Autenticação e administração — ver [authentication.md](authentication.md) para o fluxo completo

| Método | Rota | Auth | Rate limit | Request | Response | Arquivo |
|---|---|---|---|---|---|---|
| POST | `[ENDPOINT:POST:/api/auth/register]` | não | `auth` (12/min/IP) | `RegisterRequest{DisplayName,Username,Email,Password}` | 201 admin ou 202 pending | AuthEndpoints.cs |
| POST | `[ENDPOINT:POST:/api/auth/login]` | não | `auth` | `LoginRequest{Email,Password}` | `{user}` + cookie | AuthEndpoints.cs |
| POST | `[ENDPOINT:POST:/api/auth/forgot-password]` | não | `password-reset-request` (6/h/IP) | `ForgotPasswordRequest{Email}` | 202 genérico, sem revelar se a conta existe; 503 para todos os endereços quando o transporte de e-mail não está configurado | AuthEndpoints.cs |
| POST | `[ENDPOINT:POST:/api/auth/reset-password]` | token no body | `auth` | `ResetPasswordRequest{Token,Password}` | 200 e revoga sessões, ou 400 se inválido/expirado/usado | AuthEndpoints.cs |
| POST | `[ENDPOINT:POST:/api/auth/logout]` | não | — | — | 204 + apaga cookie | AuthEndpoints.cs |
| POST | `[ENDPOINT:POST:/api/auth/logout-all]` | sim | `auth` | — | `{sessionsRemoved}` + apaga cookie — "sair de todos os dispositivos", apaga TODA sessão do usuário, inclusive a atual | AuthEndpoints.cs |
| POST | `[ENDPOINT:POST:/api/auth/change-password]` | sim | `auth` | `ChangePasswordRequest{CurrentPassword,NewPassword}` | 200; encerra as OUTRAS sessões e invalida links de redefinição; 400 se a senha atual não confere ou a nova é inválida | AuthEndpoints.cs |
| GET | `[ENDPOINT:GET:/api/auth/me]` | sim | — | — | `{user}` | AuthEndpoints.cs |
| GET | `[ENDPOINT:GET:/api/admin/pending]` | admin | — | — | `{users[]}` | AdminEndpoints.cs |
| POST | `[ENDPOINT:POST:/api/admin/approve]` | admin | — | `{UserId}` | `{approved:true}` | AdminEndpoints.cs |
| GET | `[ENDPOINT:GET:/api/admin/approve-token]` | token na URL | — | query `token` | HTML | AdminEndpoints.cs |
| GET | `[ENDPOINT:GET:/api/admin/realtime]` | admin | — | — | `{realtime: SignalingHealthSnapshot}`: contadores `SignalingMetrics` do ciclo de vida das sessões de voz desta instância (entradas, retomadas, retomadas expiradas, linger, sessão perdida, saídas, socket anormal, presença não confirmada, "Ao vivo" corrigido pelo heartbeat) e o retrato das sessões conectadas (estado, idade, plataforma, se transmite, se há anúncio). Nunca IP, SDP, candidato ICE ou token. Sem UI ainda (monitoramento, ADR 0006 extensão de 2026-12-02) | AdminEndpoints.cs |

## Perfil e conta

| Método | Rota | Auth | Request | Response | Arquivo | Consumidor |
|---|---|---|---|---|---|---|
| GET | `[ENDPOINT:GET:/api/profile]` | sim | — | `{user}` | ProfileEndpoints.cs | `frontend/app/workspace-client.tsx` |
| GET | `[ENDPOINT:GET:/api/profiles/{userId}]` | sim | — | `{user}` via `PublicProfile()` — mesmo shape de `PublicUser()` **sem `email`** (corrigido em 2026-10-15, vazava o email de qualquer usuário) | ProfileEndpoints.cs | `frontend/app/workspace-client.tsx` (`openProfile`) |
| PATCH | `[ENDPOINT:PATCH:/api/profile]` | sim | `UpdateProfileRequest` | `{user}` | ProfileEndpoints.cs | `frontend/app/workspace-client.tsx` (`saveProfile`); empurra `profile_changed` a colegas de servidor, amigos, pedidos pendentes e à própria pessoa |
| PATCH | `[ENDPOINT:PATCH:/api/profile/status]` | sim | `{Status}` (online\|away\|busy\|do_not_disturb\|invisible) | `{user}` | ProfileEndpoints.cs | `frontend/app/workspace-client.tsx`; empurra `members_changed` (hub de workspace) a todo colega de servidor e `social_changed` aos amigos |
| POST | `[ENDPOINT:POST:/api/calls/{roomId}/quality-reports]` | sim | `QualityReportRequest{ReportId,Role(viewer\|sender),BroadcasterUserId,StreamId,Summary,Log,Kind?(quality\|watch_failed\|connection; ausente = quality)}` (`connection` exige `Role: sender` e `BroadcasterUserId` = quem envia; `StreamId` = `conexao-<chave do episódio>`; log ≤ 512 KB; 413 se o corpo passa do teto; rate limit `quality-report` 10/10 min) | 202 `{accepted}` (`false` = descartada: relatório da transmissão já enviado, parte repetida ou cheio); 400 validação; 404 se quem envia ou quem transmitia não tem acesso à chamada (`CanAccessCallAsync`) | QualityReportEndpoints.cs | `frontend/app/room-client.tsx` (`sendQualityPart`/`postQualityPart`, relatório automático de transmissão ruim e, com `kind: "watch_failed"`, de "clicou em Assistir e não abriu" e, com `kind: "connection"`, de chamada presa sem conexão (`observeConnectionEpisode`, `frontend/app/room-client/connection-report.ts`; uma parte só, sai na varredura seguinte, limite próprio de 5/24 h) — [ADR 0006](../adr/0006-relatorio-automatico-de-qualidade.md)); o e-mail sai pelo `QualityReportService` (assunto "Não conseguiu assistir — …" no segundo caso) |
| POST | `[ENDPOINT:POST:/api/bug-reports]` | sim | `BugReportRequest{Title,Description}` (título 3–120, descrição 10–4000) | 200 `{message}`; 503 se `RESEND_API_KEY`/`EMAIL_FROM`/`BUG_REPORT_EMAIL` faltam; 502 se o envio falhou | BugReportEndpoints.cs | `frontend/app/bug-report.tsx` (e-mail com usuário e user-agent para `BUG_REPORT_EMAIL`) |

## `[MODULE:FRIENDS]` Amizades

| Método | Rota | Auth | Request | Response | Consumidor |
|---|---|---|---|---|---|
| GET | `[ENDPOINT:GET:/api/friends]` | sim | — | `FriendOverview{friends,incoming,outgoing}` | `frontend/app/workspace-client.tsx`, chamado no mount e ao receber `social_changed` do hub de workspace — não é mais poll de 4000ms |
| POST | `[ENDPOINT:POST:/api/friends/requests]` | sim | `{UserId}` | 202 `{sent:true}` | `frontend/app/workspace-client.tsx`; empurra `social_changed` a remetente e destinatário |
| POST | `[ENDPOINT:POST:/api/friends/requests/{id}/{action}]` | sim | action=accept\|reject | `{accepted}` | `frontend/app/workspace-client.tsx`; empurra `social_changed` |
| DELETE | `[ENDPOINT:DELETE:/api/friends/{friendId}]` | sim | — | 204 | `frontend/app/workspace-client.tsx`; empurra `social_changed` |
| GET | `[ENDPOINT:GET:/api/users/search]` | sim | `user-search` rate limit; query `q` (@username) | `{user: UserSearchResult}` | `frontend/app/workspace-client.tsx` (`searchFriend`) |

## `[MODULE:DIRECT]` Mensagens diretas e conversas

| Método | Rota | Auth | Request | Response | Consumidor |
|---|---|---|---|---|---|
| GET | `[ENDPOINT:GET:/api/direct]` | sim | — | `{conversations[]}` (cada uma com `lastMessageAt`, ordenadas pela mensagem mais recente; desde 2026-11-12) | `frontend/app/workspace-client.tsx`, chamado junto de `/api/friends` (mesmo gatilho `social_changed`) |
| POST | `[ENDPOINT:POST:/api/direct]` | sim | `{UserId}` | `{conversation}` (exige amizade) | `frontend/app/workspace-client.tsx` (`startDirect`); empurra `social_changed` |
| GET | `[ENDPOINT:GET:/api/direct/{conversationId}/messages]` | sim | query `before`, `beforeId` (página anterior; sem elas, a mais recente) | `{messages[]}` | `frontend/app/room-client.tsx` (`messageScope="direct"`) |
| POST | `[ENDPOINT:POST:/api/direct/{conversationId}/messages]` | sim | `PostMessageRequest` | 201 `{message}` | `frontend/app/room-client.tsx`; empurra `mention_changed` a quem foi @mencionado e `direct_message` aos dois participantes; `mediaKind: "file"` só com URL `.txt` (mensagem longa, `ChatAttachmentRules`) |
| GET/POST/DELETE | `[ENDPOINT:GET:/api/direct/{conversationId}/typing]` | sim | — | `{users[]}` | `frontend/app/room-client.tsx` — confirmado por grep (`typingEndpoint`) |
| PATCH | `[ENDPOINT:PATCH:/api/direct/{conversationId}/messages/{messageId}]` | sim | `{Body}` | `{message}` | `frontend/app/room-client.tsx` |
| DELETE | `[ENDPOINT:DELETE:/api/direct/{conversationId}/messages/{messageId}]` | autor | — | 204; 404 se não existe ou não é sua | `frontend/app/room-client.tsx` |
| POST | `[ENDPOINT:POST:/api/direct/{conversationId}/messages/{id}/reactions]` | sim | `ToggleMessageReactionRequest{Kind,Value}` | `{reactions[]}` | `frontend/app/room-client.tsx` — confirmado por grep |
| GET | `[ENDPOINT:GET:/api/direct/{conversationId}/mentions]` | sim | query `q` | `{users[]}` | `frontend/app/room-client.tsx` — confirmado por grep (`mentionEndpoint`) |

## `[MODULE:SERVERS]` Servidores, canais e mensagens de canal

| Método | Rota | Auth | Request | Response | Consumidor |
|---|---|---|---|---|---|
| GET | `[ENDPOINT:GET:/api/servers]` | sim | — | `{servers[]}` | `frontend/app/workspace-client.tsx` |
| POST | `[ENDPOINT:POST:/api/servers]` | sim | `{Name}` (2–60) + `Description`/`IconUrl`/`BannerUrl`/`AccentColor` opcionais, validados por `ServerProfileRules` (a mesma regra do PATCH) e gravados na mesma transação | 201 `{server}`; 400 | `frontend/app/workspace-client.tsx` |
| PATCH | `[ENDPOINT:PATCH:/api/servers/{serverId}]` | dono/admin | `UpdateServerProfileRequest` | `{server}` | `frontend/app/workspace-client.tsx` (`saveServerProfile`); empurra `server_changed` a todo membro e ao autor |
| DELETE | `[ENDPOINT:DELETE:/api/servers/{serverId}]` | dono/admin | — | 204 | `frontend/app/workspace-client.tsx` |
| POST | `[ENDPOINT:POST:/api/servers/{serverId}/leave]` | membro que não é dono | — | 204 (empurra `members_changed` aos que ficam); 404 se não é membro; 409 para o dono | `frontend/app/workspace-client.tsx` (`confirmDeletion`, item "Sair do servidor" do menu do servidor) |
| DELETE | `[ENDPOINT:DELETE:/api/servers/{serverId}/members/{memberId}]` | dono/admin | — | 204; 404 se não é membro; 409 para o dono. Empurra `server_removed` a quem saiu, `members_changed` aos demais e derruba a voz dele nesta réplica | `frontend/app/workspace-client.tsx` (cartão de perfil) |
| GET | `[ENDPOINT:GET:/api/servers/{serverId}/members]` | membro | — | `{members[] (cada um com roleIds), roles[]}`; 404 | `frontend/app/workspace-client.tsx` (`openMembers`; e `refreshMembers`, chamado quando o painel está aberto e chega `members_changed` do hub de workspace — não é mais poll de 4000ms) |
| GET | `[ENDPOINT:GET:/api/servers/{serverId}/counts]` | membro | — | `{counts: {memberCount, onlineCount}}` (online = presença efetiva diferente de invisível); 404 se não é membro | `frontend/app/workspace-client.tsx` (`previewServerCounts`, no hover da barra de servidores; cache de 30 s no cliente, sem polling) |
| POST | `[ENDPOINT:POST:/api/servers/{serverId}/invites]` | membro | — | `{invite}` | `frontend/app/workspace-client.tsx` |
| GET | `[ENDPOINT:GET:/api/invites/{token}/preview]` | sim | query opcional `channel` | `{server}` com o canal de voz e os nomes de quem está nele (presença quente de `VoiceSignalingRegistry`); 400 token fora de 8–200 caracteres; 404 inválido/expirado | `frontend/app/room-client/invite-message-embed.tsx`, `frontend/app/workspace-client.tsx` |
| GET | `[ENDPOINT:GET:/api/servers/{serverId}/roles]` | membro ou admin | — | `{roles[]}`; 404 para não membro | `frontend/app/workspace-client/server-roles-settings.tsx`, `frontend/app/workspace-client.tsx` |
| POST | `[ENDPOINT:POST:/api/servers/{serverId}/roles]` | dono/admin (`RequireRoleManager`) | `CreateServerRoleRequest{Name,Color,Hoist}` (nome 1–32, cor `#rrggbb`) | 201 `{role}`; 400 acima de `ServerRoleRules.MaxRolesPerServer` | idem; empurra `roles_changed` |
| PUT | `[ENDPOINT:PUT:/api/servers/{serverId}/roles/order]` | dono/admin | `ReorderServerRolesRequest{RoleIds}` | `{roles}`; 409 se os cargos mudaram durante a reordenação | idem; empurra `roles_changed` |
| PATCH | `[ENDPOINT:PATCH:/api/servers/{serverId}/roles/{roleId}]` | dono/admin | `UpdateServerRoleRequest{Name,Color,Hoist}` | `{role}`; 404 | idem; empurra `roles_changed` |
| DELETE | `[ENDPOINT:DELETE:/api/servers/{serverId}/roles/{roleId}]` | dono/admin | — | 204; 404 | idem; empurra `roles_changed` |
| PUT/DELETE | `[ENDPOINT:PUT:/api/servers/{serverId}/members/{memberId}/roles/{roleId}]` | dono/admin | — | atribui (PUT) ou tira (DELETE) o cargo do membro; 204, idempotente; 404 se o cargo ou o membro não é deste servidor | `frontend/app/workspace-client.tsx` (cartão de perfil, otimista); empurra `roles_changed` |
| POST | `[ENDPOINT:POST:/api/invites/{token}/accept]` | sim | — | `{serverId}` | `frontend/app/workspace-client.tsx` (via hash `#invite=`); empurra `members_changed` a todo membro do servidor |
| POST | `[ENDPOINT:POST:/api/servers/{serverId}/channels]` | membro | `{Name,Kind}` | 201 `{channel}`; 409 se já existe sala com esse nome e tipo | `frontend/app/workspace-client.tsx` |
| DELETE | `[ENDPOINT:DELETE:/api/channels/{channelId}]` | criador/dono/admin | — | 204 | `frontend/app/workspace-client.tsx` |
| PATCH | `[ENDPOINT:PATCH:/api/channels/{channelId}]` | criador/dono/admin | `RenameChannelRequest{Name}` | `{channel}`; 409 se o nome já existe; empurra `channels_changed` (criar e remover sala também) | `frontend/app/workspace-client.tsx` |
| GET | `[ENDPOINT:GET:/api/channels/{channelId}/messages]` | membro | query `before`, `beforeId` (página anterior; sem elas, a mais recente) | `{messages[]}` | `frontend/app/room-client.tsx` (`messageScope="channel"`) |
| POST | `[ENDPOINT:POST:/api/channels/{channelId}/messages]` | sim | `PostMessageRequest` | 201 `{message}` | `frontend/app/room-client.tsx`; empurra `mention_changed` a quem foi @mencionado |
| GET/POST/DELETE | `[ENDPOINT:GET:/api/channels/{channelId}/typing]` | sim | — | `{users[]}` | `frontend/app/room-client.tsx` |
| PATCH | `[ENDPOINT:PATCH:/api/channels/{channelId}/messages/{messageId}]` | sim | `{Body}` | `{message}` | `frontend/app/room-client.tsx` |
| DELETE | `[ENDPOINT:DELETE:/api/channels/{channelId}/messages/{messageId}]` | autor/dono do servidor/admin | — | 204; 404 se não existe ou não pode apagar. Leva reações e menções; o anexo no R2 fica | `frontend/app/room-client.tsx` |
| POST | `[ENDPOINT:POST:/api/channels/{channelId}/messages/{id}/reactions]` | sim | `ToggleMessageReactionRequest` | `{reactions[]}` | `frontend/app/room-client.tsx` |
| GET | `[ENDPOINT:GET:/api/channels/{channelId}/mentions]` | sim | query `q` | `{users[]}` | `frontend/app/room-client.tsx` |
| GET | `[ENDPOINT:GET:/api/stickers]` | sim | — | `{stickers[]}` | `frontend/app/room-client.tsx` |
| POST | `[ENDPOINT:POST:/api/stickers]` | sim | `{Name,Url}` | 201 `{sticker}` | `frontend/app/room-client.tsx` |
| DELETE | `[ENDPOINT:DELETE:/api/stickers/{id}]` | quem enviou | — | 204; 404 se não existe ou não é sua | `frontend/app/room-client.tsx` |

## `[MODULE:NOTIFICATIONS]` Notificações (menções)

| Método | Rota | Auth | Request | Response | Consumidor |
|---|---|---|---|---|---|
| GET | `[ENDPOINT:GET:/api/notifications]` | sim | — | `{notifications[]}` | `frontend/app/workspace-client.tsx`, chamado no mount e ao receber `mention_changed` do hub de workspace — não é mais poll de 3000ms |
| POST | `[ENDPOINT:POST:/api/notifications/{id}/read]` | sim | — | 204 | `frontend/app/workspace-client.tsx` |
| POST | `[ENDPOINT:POST:/api/notifications/read-all]` | sim | — | 204 | `frontend/app/workspace-client.tsx` |

## `[MODULE:WORKSPACE]` Hub de tempo real da sessão de usuário

Substitui o polling REST periódico que existia em `frontend/app/workspace-client.tsx`
(chamada privada, amizades/DMs, membros de servidor, menções e presença de
voz global) por eventos empurrados. Uma conexão por aba/dispositivo logado
(não por sala) — ver [`backend/Realtime/WorkspaceRealtime.cs`](../../backend/Realtime/WorkspaceRealtime.cs)
e [realtime.md](realtime.md#hub-de-workspace-sessão-de-usuário).

| Método | Rota | Auth | Rate limit | Response | Consumidor |
|---|---|---|---|---|---|
| POST | `[ENDPOINT:POST:/api/workspace/signal-ticket]` | sim | `workspace-ticket` (30/min/IP) | `{ticket}` | `frontend/app/workspace-client.tsx` |
| GET | `[ENDPOINT:GET:/ws/workspace]` | ticket na query | — | upgrade WS | `frontend/app/workspace-client.tsx` |

Eventos servidor→cliente (`{type, payload?}`): `call_changed`, `social_changed`,
`members_changed` (payload opcional `{serverId}`), `roles_changed` (payload
`{serverId}`), `channels_changed` e `server_removed` (payload `{serverId}`), `mention_changed`, `profile_changed` e `server_changed` (já trazem o perfil novo),
`voice_roster_changed` (payload `{kind: "joined"\|"updated"\|"left", member: VoiceMember}`).
Os cinco primeiros são só "algo mudou" — o cliente decide o refetch certo;
`voice_roster_changed` já carrega o dado, reaproveitando `upsertRealtimePresence`/
`removeRealtimePresence` (o mesmo caminho já usado pela presença P2P da sala ativa).

## `[MODULE:PRESENCE]` Presença geral e presença de voz

| Método | Rota | Auth | Request | Response | Consumidor |
|---|---|---|---|---|---|
| POST | `[ENDPOINT:POST:/api/presence/heartbeat]` | sim | `PresenceHeartbeatRequest{SessionId,LastActivityAt}`; rate limit `presence` | `{presenceStatus}` efetivo | `frontend/app/workspace-client.tsx`, heartbeat de 20s (inalterado — fora do escopo da migração para WebSocket) |
| POST | `[ENDPOINT:POST:/api/presence/leave]` | sim | query `sessionId`; rate limit `presence` | 204 | `frontend/app/workspace-client.tsx` (`pagehide`/desmontagem) |
| GET | `[ENDPOINT:GET:/api/voice/presence]` | sim | — | `{members[]}` (no-store) | `frontend/app/workspace-client.tsx`, chamado só no mount/resync — deltas chegam por `voice_roster_changed` (ver hub de workspace acima), não é mais poll de 3000ms |
| POST | `[ENDPOINT:POST:/api/voice/{channelId}/presence]` | sim | `VoicePresenceRequest{Level,Muted,OutputMuted}`, `?sessionId=` opcional (só essa sessão de voz muda na presença quente — RT-01; sem ela, nenhuma) | `{joined:true}` | `frontend/app/workspace-client.tsx`, só a chamada única de registro ao entrar na sala (`registerVoice`) — o heartbeat periódico de 1500ms foi removido |
| DELETE | `[ENDPOINT:DELETE:/api/voice/presence]` | sim | query opcional `sessionId` (RT-01: só essa sessão; sem ela, todas as do usuário — compatibilidade) | 204 | `frontend/app/workspace-client.tsx` (`leaveVoice`, troca para ligação privada) |
| POST | `[ENDPOINT:POST:/api/voice/presence/leave]` | sim | query opcional `sessionId` (idem) | 204 | `frontend/app/workspace-client.tsx` (via `sendBeacon` no `pagehide`, com a sessão de voz da aba) |

## Divergência confirmada: rotas `/api/voice/{channelId}/signal-ticket`, `/api/voice/{channelId}/ice-servers` e `/ws/voice/{channelId}`

Existem no backend (`Endpoints/VoiceEndpoints.cs`) mas **nenhum arquivo em `frontend/app/`
chama essas três rotas** — confirmado por busca textual em todo `frontend/app/`. O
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
