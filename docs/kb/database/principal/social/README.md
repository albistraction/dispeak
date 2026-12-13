---
type: db-module
id: principal/social
database: principal
---
# Social — dados

_Para que serve este grupo de tabelas, em uma ou duas frases._

<!-- kb:gen:begin -->
## Diagrama

```mermaid
erDiagram
  users ||--o{ friend_requests : "sender_id"
  users ||--o{ friend_requests : "receiver_id"
  direct_conversations ||--o{ direct_participants : "conversation_id"
  users ||--o{ direct_participants : "user_id"
  direct_conversations ||--o{ direct_messages : "conversation_id"
  users ||--o{ direct_messages : "user_id"
  direct_messages ||--o{ direct_messages : "reply_to_message_id"
  direct_messages ||--o{ chat_mentions : "direct_message_id"
  direct_conversations ||--o{ private_calls : "conversation_id"
  users ||--o{ private_calls : "caller_id"
  users ||--o{ private_calls : "callee_id"
  direct_messages ||--o{ message_reactions : "direct_message_id"
  direct_conversations {
    uuid id PK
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
  private_calls {
    uuid id PK
    uuid conversation_id FK
    uuid caller_id FK
    uuid callee_id FK
  }
  users {
    uuid id PK
  }
  chat_mentions {
    uuid id PK
    uuid recipient_user_id FK
    uuid sender_user_id FK
    uuid channel_message_id FK
    uuid direct_message_id FK
  }
  message_reactions {
    uuid id PK
    uuid channel_message_id FK
    uuid direct_message_id FK
    uuid user_id FK
  }
```

## Tabelas

| Tabela | O que é |
|---|---|
| [direct_conversations](direct_conversations.md) |  |
| [friend_requests](friend_requests.md) |  |
| [direct_participants](direct_participants.md) |  |
| [direct_messages](direct_messages.md) |  |
| [private_calls](private_calls.md) |  |
<!-- kb:gen:end -->
