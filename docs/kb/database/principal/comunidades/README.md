---
type: db-module
id: principal/comunidades
database: principal
---
# Comunidades — dados

_Para que serve este grupo de tabelas, em uma ou duas frases._

<!-- kb:gen:begin -->
## Diagrama

Cada seta vai de quem aponta para quem é apontado ("pertence a"), com o campo que faz a ligação. Tabelas tracejadas são de outros módulos.

```mermaid
flowchart LR
  community_servers["community_servers"]
  server_members["server_members"]
  server_invites["server_invites"]
  community_channels["community_channels"]
  server_roles["server_roles"]
  server_member_roles["server_member_roles"]
  users["users"]
  channel_messages["channel_messages"]
  voice_presence["voice_presence"]
  community_servers -->|"owner_id"| users
  server_members -->|"server_id"| community_servers
  server_members -->|"user_id"| users
  server_invites -->|"server_id"| community_servers
  server_invites -->|"created_by"| users
  community_channels -->|"server_id"| community_servers
  community_channels -->|"created_by"| users
  channel_messages -->|"channel_id"| community_channels
  voice_presence -->|"channel_id"| community_channels
  server_roles -->|"server_id"| community_servers
  server_member_roles -->|"role_id"| server_roles
  server_member_roles -->|"server_id, user_id"| server_members
  classDef other stroke-dasharray:4 3,opacity:0.75
  class users,channel_messages,voice_presence other
```

## Tabelas

| Tabela | O que é |
|---|---|
| [community_servers](community_servers.md) |  |
| [server_members](server_members.md) |  |
| [server_invites](server_invites.md) |  |
| [community_channels](community_channels.md) |  |
| [server_roles](server_roles.md) |  |
| [server_member_roles](server_member_roles.md) |  |

## Ligações

| Tabela | Ligação | Com | Pelo campo | Em palavras |
|---|---|---|---|---|
| [community_servers](community_servers.md) | pertence a | [users](../contas/users.md) | `owner_id` | Cada registro de community_servers aponta para um registro de users. Um registro de users pode ter vários de community_servers. |
| [server_members](server_members.md) | pertence a | [community_servers](community_servers.md) | `server_id` | Cada registro de server_members aponta para um registro de community_servers. Um registro de community_servers pode ter vários de server_members. |
| [server_members](server_members.md) | pertence a | [users](../contas/users.md) | `user_id` | Cada registro de server_members aponta para um registro de users. Um registro de users pode ter vários de server_members. |
| [server_invites](server_invites.md) | pertence a | [community_servers](community_servers.md) | `server_id` | Cada registro de server_invites aponta para um registro de community_servers. Um registro de community_servers pode ter vários de server_invites. |
| [server_invites](server_invites.md) | pertence a | [users](../contas/users.md) | `created_by` | Cada registro de server_invites aponta para um registro de users. Um registro de users pode ter vários de server_invites. |
| [community_channels](community_channels.md) | pertence a | [community_servers](community_servers.md) | `server_id` | Cada registro de community_channels aponta para um registro de community_servers. Um registro de community_servers pode ter vários de community_channels. |
| [community_channels](community_channels.md) | pertence a | [users](../contas/users.md) | `created_by` | Cada registro de community_channels aponta para um registro de users. Um registro de users pode ter vários de community_channels. |
| [channel_messages](../chat/channel_messages.md) | pertence a | [community_channels](community_channels.md) | `channel_id` | Cada registro de channel_messages aponta para um registro de community_channels. Um registro de community_channels pode ter vários de channel_messages. |
| [voice_presence](../voz/voice_presence.md) | pertence a | [community_channels](community_channels.md) | `channel_id` | Cada registro de voice_presence aponta para um registro de community_channels. Um registro de community_channels pode ter vários de voice_presence. |
| [server_roles](server_roles.md) | pertence a | [community_servers](community_servers.md) | `server_id` | Cada registro de server_roles aponta para um registro de community_servers. Um registro de community_servers pode ter vários de server_roles. |
| [server_member_roles](server_member_roles.md) | pertence a | [server_roles](server_roles.md) | `role_id` | Cada registro de server_member_roles aponta para um registro de server_roles. Um registro de server_roles pode ter vários de server_member_roles. |
| [server_member_roles](server_member_roles.md) | pertence a | [server_members](server_members.md) | `server_id, user_id` | Cada registro de server_member_roles aponta para um registro de server_members. Um registro de server_members pode ter vários de server_member_roles. |
<!-- kb:gen:end -->
