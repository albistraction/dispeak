---
type: table
id: users
database: principal
module: contas
---
# users

## Em uma frase

Uma linha por pessoa cadastrada no Dispeak. Nasce no cadastro como pendente (a primeira conta do sistema já nasce administradora e aprovada) e passa a valer quando um administrador aprova; uma conta desativada continua no banco. Apagar a linha apaga em cascata quase tudo o que a pessoa criou.

<!-- kb:gen:begin -->
**Chave:** `id` · **Módulo:** [Contas e acesso](README.md) · **Banco:** [principal](../README.md)

## Ligações

```mermaid
flowchart LR
  users["users"]
  sessions["sessions"]
  approval_tokens["approval_tokens"]
  community_servers["community_servers"]
  server_members["server_members"]
  server_invites["server_invites"]
  community_channels["community_channels"]
  channel_messages["channel_messages"]
  friend_requests["friend_requests"]
  direct_participants["direct_participants"]
  direct_messages["direct_messages"]
  chat_mentions["chat_mentions"]
  private_calls["private_calls"]
  user_stickers["user_stickers"]
  message_reactions["message_reactions"]
  voice_presence["voice_presence"]
  user_presence_sessions["user_presence_sessions"]
  password_reset_tokens["password_reset_tokens"]
  filmesjr_progress["filmesjr_progress"]
  stream_quality_reports["stream_quality_reports"]
  stream_quality_report_parts["stream_quality_report_parts"]
  sessions -->|"user_id"| users
  approval_tokens -->|"user_id"| users
  community_servers -->|"owner_id"| users
  server_members -->|"user_id"| users
  server_invites -->|"created_by"| users
  community_channels -->|"created_by"| users
  channel_messages -->|"user_id"| users
  friend_requests -->|"sender_id"| users
  friend_requests -->|"receiver_id"| users
  direct_participants -->|"user_id"| users
  direct_messages -->|"user_id"| users
  chat_mentions -->|"recipient_user_id"| users
  chat_mentions -->|"sender_user_id"| users
  private_calls -->|"caller_id"| users
  private_calls -->|"callee_id"| users
  user_stickers -->|"user_id"| users
  message_reactions -->|"user_id"| users
  voice_presence -->|"user_id"| users
  user_presence_sessions -->|"user_id"| users
  password_reset_tokens -->|"user_id"| users
  filmesjr_progress -->|"updated_by"| users
  stream_quality_reports -->|"broadcaster_id"| users
  stream_quality_report_parts -->|"author_id"| users
  classDef focus stroke-width:3px
  class users focus
```

| Ligação | Tabela | Pelo campo | Em palavras |
|---|---|---|---|
| tem vários | [sessions](sessions.md) | `user_id` | Um registro de users pode ter vários registros de sessions ligados a ele. |
| tem vários | [approval_tokens](approval_tokens.md) | `user_id` | Um registro de users pode ter vários registros de approval_tokens ligados a ele. |
| tem vários | [community_servers](../comunidades/community_servers.md) | `owner_id` | Um registro de users pode ter vários registros de community_servers ligados a ele. |
| tem vários | [server_members](../comunidades/server_members.md) | `user_id` | Um registro de users pode ter vários registros de server_members ligados a ele. |
| tem vários | [server_invites](../comunidades/server_invites.md) | `created_by` | Um registro de users pode ter vários registros de server_invites ligados a ele. |
| tem vários | [community_channels](../comunidades/community_channels.md) | `created_by` | Um registro de users pode ter vários registros de community_channels ligados a ele. |
| tem vários | [channel_messages](../chat/channel_messages.md) | `user_id` | Um registro de users pode ter vários registros de channel_messages ligados a ele. |
| tem vários | [friend_requests](../social/friend_requests.md) | `sender_id` | Um registro de users pode ter vários registros de friend_requests ligados a ele. |
| tem vários | [friend_requests](../social/friend_requests.md) | `receiver_id` | Um registro de users pode ter vários registros de friend_requests ligados a ele. |
| tem vários | [direct_participants](../social/direct_participants.md) | `user_id` | Um registro de users pode ter vários registros de direct_participants ligados a ele. |
| tem vários | [direct_messages](../social/direct_messages.md) | `user_id` | Um registro de users pode ter vários registros de direct_messages ligados a ele. |
| tem vários | [chat_mentions](../chat/chat_mentions.md) | `recipient_user_id` | Um registro de users pode ter vários registros de chat_mentions ligados a ele. |
| tem vários | [chat_mentions](../chat/chat_mentions.md) | `sender_user_id` | Um registro de users pode ter vários registros de chat_mentions ligados a ele. |
| tem vários | [private_calls](../social/private_calls.md) | `caller_id` | Um registro de users pode ter vários registros de private_calls ligados a ele. |
| tem vários | [private_calls](../social/private_calls.md) | `callee_id` | Um registro de users pode ter vários registros de private_calls ligados a ele. |
| tem vários | [user_stickers](../chat/user_stickers.md) | `user_id` | Um registro de users pode ter vários registros de user_stickers ligados a ele. |
| tem vários | [message_reactions](../chat/message_reactions.md) | `user_id` | Um registro de users pode ter vários registros de message_reactions ligados a ele. |
| tem vários | [voice_presence](../voz/voice_presence.md) | `user_id` | Um registro de users pode ter vários registros de voice_presence ligados a ele. |
| tem vários | [user_presence_sessions](user_presence_sessions.md) | `user_id` | Um registro de users pode ter vários registros de user_presence_sessions ligados a ele. |
| tem vários | [password_reset_tokens](password_reset_tokens.md) | `user_id` | Um registro de users pode ter vários registros de password_reset_tokens ligados a ele. |
| tem vários | [filmesjr_progress](../assistir-junto/filmesjr_progress.md) | `updated_by` | Um registro de users pode ter vários registros de filmesjr_progress ligados a ele. |
| tem vários | [stream_quality_reports](../transmissao/stream_quality_reports.md) | `broadcaster_id` | Um registro de users pode ter vários registros de stream_quality_reports ligados a ele. |
| tem vários | [stream_quality_report_parts](../transmissao/stream_quality_report_parts.md) | `author_id` | Um registro de users pode ter vários registros de stream_quality_report_parts ligados a ele. |

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Obrigatória | Detalhes |
|---|---|---|---|
| `id` | uuid | sim | 🔑 chave primária |
| `display_name` | varchar(80) | sim |  |
| `email` | varchar(320) | sim | 🔒 sensível |
| `password_hash` | bytea | sim | 🔒 sensível |
| `password_salt` | bytea | sim | 🔒 sensível |
| `password_iterations` | integer | sim |  |
| `role` | varchar(20) | sim | `admin` Administrador: aprova cadastros e administra o sistema · `member` Membro comum |
| `status` | varchar(20) | sim | `approved` Aprovada: pode entrar · `pending` Pendente: esperando aprovação de um administrador · `disabled` Desativada: não pode entrar |
| `created_at` | timestamptz | sim | padrão `now()` |
| `approved_at` | timestamptz | não |  |
| `avatar_url` | varchar(2048) | não |  |
| `banner_url` | varchar(2048) | não |  |
| `bio` | varchar(280) | não |  |
| `accent_color` | varchar(7) | sim | padrão `'#68806e'` |
| `username` | varchar(32) | sim |  |
| `presence_status` | varchar(20) | sim | padrão `'online'` · `online` Online · `away` Ausente · `busy` Ocupado · `do_not_disturb` Não incomodar · `invisible` Invisível (aparece offline) |

## Índices
<!-- kb:audience technical -->

- `users_email_key` (email) · único
- `idx_users_username_unique` (lower(username)) · único
- `idx_users_status` (status)

_Origem:_ `backend/Data/Database.cs:22`
<!-- kb:gen:end -->

## Quem usa

| Fluxo | Operação |
|---|---|
| [Abrir o app (página inicial ou app, configuração de conexão)](../../../flows/abrir-o-app.md) | lê (passo 4) |
| [Cadastro e aprovação da conta](../../../flows/cadastro-e-aprovacao.md) | lê (passo 1); lê (passo 2); grava (passo 2); lê (passo 3b); lê/grava (passo 4) |
| [Enviar mensagem (canal ou direta) com anexo, resposta e menção](../../../flows/enviar-mensagem.md) | lê (passo 1); lê (passo 4) |
| [Login, sessão e saída](../../../flows/login-e-sessao.md) | lê (passo 1); lê (passo 2); lê (passo 4) |
| [Recuperação de senha](../../../flows/recuperacao-de-senha.md) | lê (passo 1); grava (passo 3) |
| [Relatório automático de problema (transmissão ruim, transmissão que não abriu, chamada presa)](../../../flows/relatorio-automatico-de-qualidade.md) | lê (passo 4) |
