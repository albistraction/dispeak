---
type: db-module
id: principal/chat
database: principal
---
# Chat — dados

_Para que serve este grupo de tabelas, em uma ou duas frases._

<!-- kb:gen:begin -->
## Diagrama

```mermaid
erDiagram
  community_channels ||--o{ channel_messages : "channel_id"
  users ||--o{ channel_messages : "user_id"
  channel_messages ||--o{ channel_messages : "reply_to_message_id"
  users ||--o{ chat_mentions : "recipient_user_id"
  users ||--o{ chat_mentions : "sender_user_id"
  channel_messages ||--o{ chat_mentions : "channel_message_id"
  direct_messages ||--o{ chat_mentions : "direct_message_id"
  users ||--o{ user_stickers : "user_id"
  channel_messages ||--o{ message_reactions : "channel_message_id"
  direct_messages ||--o{ message_reactions : "direct_message_id"
  users ||--o{ message_reactions : "user_id"
  channel_messages {
    uuid id PK
    uuid channel_id FK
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
  community_channels {
    uuid id PK
    uuid server_id FK
    uuid created_by FK
  }
  users {
    uuid id PK
  }
  direct_messages {
    uuid id PK
    uuid conversation_id FK
    uuid user_id FK
    uuid reply_to_message_id FK
  }
```

## Tabelas

| Tabela | O que é |
|---|---|
| [channel_messages](channel_messages.md) |  |
| [chat_mentions](chat_mentions.md) |  |
| [user_stickers](user_stickers.md) |  |
| [message_reactions](message_reactions.md) |  |
<!-- kb:gen:end -->
