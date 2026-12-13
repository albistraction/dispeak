---
type: db-module
id: principal/contas
database: principal
---
# Contas e acesso — dados

_Para que serve este grupo de tabelas, em uma ou duas frases._

<!-- kb:gen:begin -->
## Diagrama

```mermaid
erDiagram
  users ||--o{ sessions : "user_id"
  users ||--o{ approval_tokens : "user_id"
  users ||--o{ community_servers : "owner_id"
  users ||--o{ server_members : "user_id"
  users ||--o{ server_invites : "created_by"
  users ||--o{ community_channels : "created_by"
  users ||--o{ channel_messages : "user_id"
  users ||--o{ friend_requests : "sender_id"
  users ||--o{ friend_requests : "receiver_id"
  users ||--o{ direct_participants : "user_id"
  users ||--o{ direct_messages : "user_id"
  users ||--o{ chat_mentions : "recipient_user_id"
  users ||--o{ chat_mentions : "sender_user_id"
  users ||--o{ private_calls : "caller_id"
  users ||--o{ private_calls : "callee_id"
  users ||--o{ user_stickers : "user_id"
  users ||--o{ message_reactions : "user_id"
  users ||--o{ voice_presence : "user_id"
  users ||--o{ user_presence_sessions : "user_id"
  users ||--o{ password_reset_tokens : "user_id"
  users ||--o{ filmesjr_progress : "updated_by"
  users ||--o{ stream_quality_reports : "broadcaster_id"
  users ||--o{ stream_quality_report_parts : "author_id"
  users {
    uuid id PK
  }
  sessions {
    char_64_ token_hash PK
    uuid user_id FK
  }
  approval_tokens {
    char_64_ token_hash PK
    uuid user_id FK
  }
  user_presence_sessions {
    uuid session_id PK
    uuid user_id FK
  }
  password_reset_tokens {
    char_64_ token_hash PK
    uuid user_id FK
  }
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
  channel_messages {
    uuid id PK
    uuid channel_id FK
    uuid user_id FK
    uuid reply_to_message_id FK
  }
  friend_requests {
    uuid id PK
    uuid sender_id FK
    uuid receiver_id FK
  }
  direct_participants {
    uuid conversation_id PK
    uuid user_id PK
  }
  direct_messages {
    uuid id PK
    uuid conversation_id FK
    uuid user_id FK
    uuid reply_to_message_id FK
  }
  chat_mentions {
    uuid id PK
    uuid recipient_user_id FK
    uuid sender_user_id FK
    uuid channel_message_id FK
    uuid direct_message_id FK
  }
  private_calls {
    uuid id PK
    uuid conversation_id FK
    uuid caller_id FK
    uuid callee_id FK
  }
  user_stickers {
    uuid id PK
    uuid user_id FK
  }
  message_reactions {
    uuid id PK
    uuid channel_message_id FK
    uuid direct_message_id FK
    uuid user_id FK
  }
  voice_presence {
    uuid user_id PK
    uuid channel_id FK
  }
  filmesjr_progress {
    uuid room_id PK
    varchar_160_ title_id PK
    uuid updated_by FK
  }
  stream_quality_reports {
    uuid id PK
    uuid broadcaster_id FK
  }
  stream_quality_report_parts {
    uuid id PK
    uuid report_id FK
    uuid author_id FK
  }
```

## Tabelas

| Tabela | O que é |
|---|---|
| [users](users.md) |  |
| [sessions](sessions.md) |  |
| [approval_tokens](approval_tokens.md) |  |
| [user_presence_sessions](user_presence_sessions.md) |  |
| [password_reset_tokens](password_reset_tokens.md) |  |
<!-- kb:gen:end -->
