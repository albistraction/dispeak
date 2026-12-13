---
type: db-module
id: principal/contas
database: principal
---
# Contas e acesso — dados

_Para que serve este grupo de tabelas, em uma ou duas frases._

<!-- kb:gen:begin -->
## Diagrama

Cada seta vai de quem aponta para quem é apontado ("pertence a"), com o campo que faz a ligação. Tabelas tracejadas são de outros módulos.

```mermaid
flowchart LR
  users["users"]
  sessions["sessions"]
  approval_tokens["approval_tokens"]
  user_presence_sessions["user_presence_sessions"]
  password_reset_tokens["password_reset_tokens"]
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
  classDef other stroke-dasharray:4 3,opacity:0.75
  class community_servers,server_members,server_invites,community_channels,channel_messages,friend_requests,direct_participants,direct_messages,chat_mentions,private_calls,user_stickers,message_reactions,voice_presence,filmesjr_progress,stream_quality_reports,stream_quality_report_parts other
```

## Tabelas

| Tabela | O que é |
|---|---|
| [users](users.md) |  |
| [sessions](sessions.md) |  |
| [approval_tokens](approval_tokens.md) |  |
| [user_presence_sessions](user_presence_sessions.md) |  |
| [password_reset_tokens](password_reset_tokens.md) |  |

## Ligações

| Tabela | Ligação | Com | Pelo campo | Em palavras |
|---|---|---|---|---|
| [sessions](sessions.md) | pertence a | [users](users.md) | `user_id` | Cada registro de sessions aponta para um registro de users. Um registro de users pode ter vários de sessions. |
| [approval_tokens](approval_tokens.md) | pertence a | [users](users.md) | `user_id` | Cada registro de approval_tokens aponta para um registro de users. Um registro de users pode ter vários de approval_tokens. |
| [community_servers](../comunidades/community_servers.md) | pertence a | [users](users.md) | `owner_id` | Cada registro de community_servers aponta para um registro de users. Um registro de users pode ter vários de community_servers. |
| [server_members](../comunidades/server_members.md) | pertence a | [users](users.md) | `user_id` | Cada registro de server_members aponta para um registro de users. Um registro de users pode ter vários de server_members. |
| [server_invites](../comunidades/server_invites.md) | pertence a | [users](users.md) | `created_by` | Cada registro de server_invites aponta para um registro de users. Um registro de users pode ter vários de server_invites. |
| [community_channels](../comunidades/community_channels.md) | pertence a | [users](users.md) | `created_by` | Cada registro de community_channels aponta para um registro de users. Um registro de users pode ter vários de community_channels. |
| [channel_messages](../chat/channel_messages.md) | pertence a | [users](users.md) | `user_id` | Cada registro de channel_messages aponta para um registro de users. Um registro de users pode ter vários de channel_messages. |
| [friend_requests](../social/friend_requests.md) | pertence a | [users](users.md) | `sender_id` | Cada registro de friend_requests aponta para um registro de users. Um registro de users pode ter vários de friend_requests. |
| [friend_requests](../social/friend_requests.md) | pertence a | [users](users.md) | `receiver_id` | Cada registro de friend_requests aponta para um registro de users. Um registro de users pode ter vários de friend_requests. |
| [direct_participants](../social/direct_participants.md) | pertence a | [users](users.md) | `user_id` | Cada registro de direct_participants aponta para um registro de users. Um registro de users pode ter vários de direct_participants. |
| [direct_messages](../social/direct_messages.md) | pertence a | [users](users.md) | `user_id` | Cada registro de direct_messages aponta para um registro de users. Um registro de users pode ter vários de direct_messages. |
| [chat_mentions](../chat/chat_mentions.md) | pertence a | [users](users.md) | `recipient_user_id` | Cada registro de chat_mentions aponta para um registro de users. Um registro de users pode ter vários de chat_mentions. |
| [chat_mentions](../chat/chat_mentions.md) | pertence a | [users](users.md) | `sender_user_id` | Cada registro de chat_mentions aponta para um registro de users. Um registro de users pode ter vários de chat_mentions. |
| [private_calls](../social/private_calls.md) | pertence a | [users](users.md) | `caller_id` | Cada registro de private_calls aponta para um registro de users. Um registro de users pode ter vários de private_calls. |
| [private_calls](../social/private_calls.md) | pertence a | [users](users.md) | `callee_id` | Cada registro de private_calls aponta para um registro de users. Um registro de users pode ter vários de private_calls. |
| [user_stickers](../chat/user_stickers.md) | pertence a | [users](users.md) | `user_id` | Cada registro de user_stickers aponta para um registro de users. Um registro de users pode ter vários de user_stickers. |
| [message_reactions](../chat/message_reactions.md) | pertence a | [users](users.md) | `user_id` | Cada registro de message_reactions aponta para um registro de users. Um registro de users pode ter vários de message_reactions. |
| [voice_presence](../voz/voice_presence.md) | pertence a | [users](users.md) | `user_id` | Cada registro de voice_presence aponta para um registro de users. Um registro de users pode ter vários de voice_presence. |
| [user_presence_sessions](user_presence_sessions.md) | pertence a | [users](users.md) | `user_id` | Cada registro de user_presence_sessions aponta para um registro de users. Um registro de users pode ter vários de user_presence_sessions. |
| [password_reset_tokens](password_reset_tokens.md) | pertence a | [users](users.md) | `user_id` | Cada registro de password_reset_tokens aponta para um registro de users. Um registro de users pode ter vários de password_reset_tokens. |
| [filmesjr_progress](../assistir-junto/filmesjr_progress.md) | pode pertencer a | [users](users.md) | `updated_by` | Cada registro de filmesjr_progress pode apontar para um registro de users. Um registro de users pode ter vários de filmesjr_progress. |
| [stream_quality_reports](../transmissao/stream_quality_reports.md) | pertence a | [users](users.md) | `broadcaster_id` | Cada registro de stream_quality_reports aponta para um registro de users. Um registro de users pode ter vários de stream_quality_reports. |
| [stream_quality_report_parts](../transmissao/stream_quality_report_parts.md) | pertence a | [users](users.md) | `author_id` | Cada registro de stream_quality_report_parts aponta para um registro de users. Um registro de users pode ter vários de stream_quality_report_parts. |
<!-- kb:gen:end -->
