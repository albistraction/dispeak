# Banco de dados — PostgreSQL

`[MODULE:SERVERS]` `[MODULE:AUTH]` `[MODULE:FRIENDS]` `[MODULE:DIRECT]`
`[MODULE:NOTIFICATIONS]` `[MODULE:REACTIONS]` `[MODULE:PRESENCE]`

## Responsabilidade

Schema Postgres inteiro, criado em código por
`AppDatabase.InitializeAsync()` ([`backend/Data/Database.cs`](../../backend/Data/Database.cs),
linhas 16-268) — **não há migrations em arquivo separado**. Toda tabela nova
é um `CREATE TABLE IF NOT EXISTS`, e alterações são `ALTER TABLE ... IF NOT
EXISTS` acrescentados ao fim da lista (nunca editando um statement já
publicado — regra de `.claude/docs/convencoes.md`, confirmada pelo padrão
real do arquivo).

## Tabelas

| Tabela | Arquivo que cria | Colunas principais | Índices/constraints notáveis |
|---|---|---|---|
| `[TABLE:users]` | `Database.cs` | id, display_name, username (único, case-insensitive), email (único), password_hash/salt/iterations, role (admin\|member), status (approved\|pending\|disabled), avatar_url, banner_url, bio, accent_color, presence_status | `idx_users_status`, `idx_users_username_unique` |
| `[TABLE:sessions]` | `Database.cs` | token_hash (PK), user_id, expires_at | `idx_sessions_user_id`, `idx_sessions_expires_at`; **sem job de limpeza** (ver [unresolved.md](unresolved.md)) |
| `[TABLE:approval_tokens]` | `Database.cs` | token_hash (PK), user_id, expires_at, used_at | uso único (`used_at IS NULL`), expira em 7 dias |
| `[TABLE:password_reset_tokens]` | `Database.cs` | token_hash (PK), user_id, expires_at, used_at, created_at | hash SHA-256 do token; uso único; expira em 30 minutos; throttle de 2 minutos por usuário |
| `[TABLE:community_servers]` | `Database.Communities.cs` | id, name, owner_id, description, icon_url, banner_url, accent_color | — |
| `[TABLE:server_members]` | `Database.Communities.cs` | server_id + user_id (PK composta) | `idx_server_members_user` |
| `[TABLE:server_invites]` | `Database.Communities.cs` | token_hash (PK), server_id, created_by, expires_at | 7 dias; **sem campo de uso único** — reutilizável até expirar (ver [unresolved.md](unresolved.md)) |
| `[TABLE:community_channels]` | `Database.Communities.cs` | id, server_id, name, kind (text\|voice), created_by | `idx_channels_server`, `UNIQUE(server_id, name, kind)` |
| `[TABLE:channel_messages]` | `Database.Communities.cs` | id, channel_id, user_id, body (≤1000), media_url, media_kind, edited_at, reply_to_message_id | `idx_messages_channel`, `idx_messages_reply` |
| `[TABLE:server_roles]` | `Database.cs` (schema), `Database.Roles.cs` (consultas) | id, server_id, name (≤32), color (`#rrggbb` ou nulo), position, hoist, created_at | `ON DELETE CASCADE` com o servidor; `idx_server_roles_server (server_id, position DESC)` |
| `[TABLE:server_member_roles]` | `Database.cs` (schema), `Database.Roles.cs` (consultas) | role_id + user_id (PK), server_id, assigned_at | FK `(server_id, user_id)` → `server_members` com `ON DELETE CASCADE` (sair do servidor tira os cargos); `idx_server_member_roles_member` |
| `[TABLE:filmesjr_progress]` | `Database.cs` (schema), `Database.FilmesJr.cs` (consultas) | room_id + title_id (PK), season_number?, episode_number?, position_seconds, duration_seconds?, updated_by → users (`ON DELETE SET NULL`), updated_at | "Continuar de onde parou" do catálogo FilmesJr por sala da chamada; room_id é canal de voz OU conversa direta, por isso sem FK (linha órfã é inerte); metadado de reprodução, nunca mídia. Reverter: a tabela é inerte para o código antigo |
| `[TABLE:stream_quality_reports]` | `Database.cs` (schema), `Database.QualityReports.cs` (consultas) | id, room_id (sem FK: voz OU conversa direta), broadcaster_id → users (`ON DELETE CASCADE`), stream_id, created_at, emailed_at?, attempts, skipped_reason?, kind (`quality`\|`watch_failed`, padrão `quality`, 2026-11-12) | `UNIQUE(broadcaster_id, stream_id)` = 1 relatório (e 1 e-mail) por transmissão; `idx_stream_quality_reports_pending` (parcial, pendentes), `idx_stream_quality_reports_emailed` (conta o limite de 5/24 h). [ADR 0006](../adr/0006-relatorio-automatico-de-qualidade.md). Reverter: inerte para o código antigo |
| `[TABLE:stream_quality_report_parts]` | `Database.cs` (schema), `Database.QualityReports.cs` | id, report_id → stream_quality_reports (`ON DELETE CASCADE`), author_id → users, role (viewer\|sender), client_report_id, summary, log (texto, ≤ 512 KB) | `UNIQUE(report_id, author_id, role)`; só o log de estatísticas da tela — nunca mídia, IP ou candidato ICE |
| `[TABLE:direct_conversations]` | `Database.Direct.cs` | id | sempre 2 participantes — ver `direct_participants` |
| `[TABLE:friend_requests]` | `Database.Social.cs` | id, sender_id, receiver_id, status (pending\|accepted\|rejected) | `CHECK sender≠receiver`; `idx_friend_pair` (único, par não-ordenado, só pending/accepted) — **fonte de verdade da amizade**; `idx_friend_requests_receiver` |
| `[TABLE:direct_participants]` | `Database.Direct.cs` | conversation_id + user_id (PK composta) | `idx_direct_participant_user`; migração faz backfill a partir de conversas antigas de 2 participantes |
| `[TABLE:direct_messages]` | `Database.Direct.cs` | id, conversation_id, user_id, body, media_url, media_kind, edited_at, reply_to_message_id | `idx_direct_messages_conversation`, `idx_direct_messages_reply` |
| `[TABLE:chat_mentions]` | `Database.Notifications.cs` | id, recipient_user_id, sender_user_id, channel_message_id XOR direct_message_id, read_at | `CHECK num_nonnulls(...)=1`; `idx_chat_mentions_recipient`; `UNIQUE(recipient,channel_message_id)`, `UNIQUE(recipient,direct_message_id)` — **é a tabela de notificações** |
| `[TABLE:private_calls]` | `Database.Direct.cs` | id, conversation_id, caller_id, callee_id, status (ringing\|accepted\|rejected\|ended) | `CHECK caller≠callee`; `idx_private_calls_participants`; "ringing" expira só sob demanda (ver [unresolved.md](unresolved.md)) |
| `[TABLE:user_stickers]` | `Database.Social.cs` | id, user_id, name, url | `idx_user_stickers_user` — figurinhas próprias do usuário |
| `[TABLE:message_reactions]` | `Database.Reactions.cs` | id, channel_message_id XOR direct_message_id, user_id, kind (emoji\|sticker), value | `UNIQUE(user,message,kind,value)`; toggle = delete-then-insert numa transação |
| `[TABLE:voice_presence]` | `Database.cs` | user_id (PK), channel_id, level, muted, output_muted, joined_at, last_seen | `idx_voice_presence_channel`; uma linha por usuário (1 sala por vez); registros parados >10s são limpos a cada leitura |
| `[TABLE:user_presence_sessions]` | `Database.cs` | session_id (PK), user_id, last_activity_at, last_seen, created_at | uma linha por página/dispositivo; heartbeat a cada 20s, expiração lógica em 90s e limpeza física após 1 dia |

## Views

`[VIEW:effective_user_presence]` combina a preferência persistida em
`users.presence_status` com todas as sessões recentes. Uma sessão ativa e com
atividade em até 5 minutos resulta em `online`; sessões vivas porém inativas
resultam em `away`; ausência de heartbeat por 90 segundos resulta em
`invisible` (offline). Preferências manuais de ausente/ocupado/não incomodar e
invisível têm precedência. Amigos, busca de usuário, perfil público e membros
do servidor consultam esta view.

## Dependências internas

Todas as tabelas são lidas/escritas exclusivamente por `AppDatabase`
(`backend/Data/Database*.cs`) — nenhum outro processo acessa o Postgres
diretamente (nem o worker Cloudflare, nem o frontend).

## Estado que **não** é persistido (fica só em memória, propositalmente)

SDP/ICE de sinalização WebRTC, tickets de sinalização (45s), presença
"quente" (nível de fala em tempo real), indicador de digitação — ver
[realtime.md](realtime.md). `voice_presence` no Postgres é só o *fallback*
frio entre reinícios/leituras REST, não a fonte de verdade em tempo real.

## Testes

Nenhum teste de integração contra Postgres real existe hoje — `tests/backend/`
cobre só `PasswordHasher`, `CloudflareTurnService` e a emissão de ticket de
`VoiceSignalingRegistry`, nenhum dos três toca o banco. Ver
[testing.md](testing.md).

## Riscos

- Editar um `CREATE TABLE`/`ALTER TABLE` já publicado (em vez de acrescentar
  um novo ao fim da lista) quebra bancos existentes em produção — a
  migração é idempotente só para frente, nunca destrutiva.
- `sessions` e `server_invites` acumulam linhas sem limpeza automática (ver
  [unresolved.md](unresolved.md)).
- Índices únicos (`idx_friend_pair`, `UNIQUE(server_id,name,kind)`,
  `UNIQUE(user,message,kind,value)`, os dois `UNIQUE` de `chat_mentions`)
  carregam regra de negócio — removê-los sem entender reabre duplicação que
  o código assume impossível.
