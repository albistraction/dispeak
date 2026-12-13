---
type: db-module
id: principal/comunidades
database: principal
---
# Comunidades — dados

_Para que serve este grupo de tabelas, em uma ou duas frases._

<!-- kb:gen:begin -->
## Diagrama

```mermaid
erDiagram
  users ||--o{ community_servers : "owner_id"
  community_servers ||--o{ server_members : "server_id"
  users ||--o{ server_members : "user_id"
  community_servers ||--o{ server_invites : "server_id"
  users ||--o{ server_invites : "created_by"
  community_servers ||--o{ community_channels : "server_id"
  users ||--o{ community_channels : "created_by"
  community_channels ||--o{ channel_messages : "channel_id"
  community_channels ||--o{ voice_presence : "channel_id"
  community_servers ||--o{ server_roles : "server_id"
  server_roles ||--o{ server_member_roles : "role_id"
  server_members ||--o{ server_member_roles : "server_id, user_id"
  community_servers {
    uuid id PK
    uuid owner_id FK
  }
  server_members {
    uuid server_id PK
    uuid user_id PK
  }
  server_invites {
    char_64_ token_hash PK
    uuid server_id FK
    uuid created_by FK
  }
  community_channels {
    uuid id PK
    uuid server_id FK
    uuid created_by FK
  }
  server_roles {
    uuid id PK
    uuid server_id FK
  }
  server_member_roles {
    uuid server_id FK
    uuid user_id PK
    uuid role_id PK
  }
  users {
    uuid id PK
  }
  channel_messages {
    uuid id PK
    uuid channel_id FK
    uuid user_id FK
    uuid reply_to_message_id FK
  }
  voice_presence {
    uuid user_id PK
    uuid channel_id FK
  }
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
<!-- kb:gen:end -->
