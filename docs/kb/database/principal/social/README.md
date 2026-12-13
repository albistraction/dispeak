---
type: db-module
id: principal/social
database: principal
---
# Social — dados

_Para que serve este grupo de tabelas, em uma ou duas frases._

<!-- kb:gen:begin -->
## Diagrama

Cada seta vai de quem aponta para quem é apontado ("pertence a"), com o campo que faz a ligação. Tabelas tracejadas são de outros módulos.

```mermaid
flowchart LR
  direct_conversations["direct_conversations"]
  friend_requests["friend_requests"]
  direct_participants["direct_participants"]
  direct_messages["direct_messages"]
  private_calls["private_calls"]
  users["users"]
  chat_mentions["chat_mentions"]
  message_reactions["message_reactions"]
  friend_requests -->|"sender_id"| users
  friend_requests -->|"receiver_id"| users
  direct_participants -->|"conversation_id"| direct_conversations
  direct_participants -->|"user_id"| users
  direct_messages -->|"conversation_id"| direct_conversations
  direct_messages -->|"user_id"| users
  direct_messages -->|"reply_to_message_id"| direct_messages
  chat_mentions -->|"direct_message_id"| direct_messages
  private_calls -->|"conversation_id"| direct_conversations
  private_calls -->|"caller_id"| users
  private_calls -->|"callee_id"| users
  message_reactions -->|"direct_message_id"| direct_messages
  classDef other stroke-dasharray:4 3,opacity:0.75
  class users,chat_mentions,message_reactions other
```

## Tabelas

| Tabela | O que é |
|---|---|
| [direct_conversations](direct_conversations.md) |  |
| [friend_requests](friend_requests.md) |  |
| [direct_participants](direct_participants.md) |  |
| [direct_messages](direct_messages.md) |  |
| [private_calls](private_calls.md) |  |

## Ligações

| Tabela | Ligação | Com | Pelo campo | Em palavras |
|---|---|---|---|---|
| [friend_requests](friend_requests.md) | pertence a | [users](../contas/users.md) | `sender_id` | Cada registro de friend_requests aponta para um registro de users. Um registro de users pode ter vários de friend_requests. |
| [friend_requests](friend_requests.md) | pertence a | [users](../contas/users.md) | `receiver_id` | Cada registro de friend_requests aponta para um registro de users. Um registro de users pode ter vários de friend_requests. |
| [direct_participants](direct_participants.md) | pertence a | [direct_conversations](direct_conversations.md) | `conversation_id` | Cada registro de direct_participants aponta para um registro de direct_conversations. Um registro de direct_conversations pode ter vários de direct_participants. |
| [direct_participants](direct_participants.md) | pertence a | [users](../contas/users.md) | `user_id` | Cada registro de direct_participants aponta para um registro de users. Um registro de users pode ter vários de direct_participants. |
| [direct_messages](direct_messages.md) | pertence a | [direct_conversations](direct_conversations.md) | `conversation_id` | Cada registro de direct_messages aponta para um registro de direct_conversations. Um registro de direct_conversations pode ter vários de direct_messages. |
| [direct_messages](direct_messages.md) | pertence a | [users](../contas/users.md) | `user_id` | Cada registro de direct_messages aponta para um registro de users. Um registro de users pode ter vários de direct_messages. |
| [direct_messages](direct_messages.md) | pode pertencer a | [direct_messages](direct_messages.md) | `reply_to_message_id` | Pode apontar para outra linha desta mesma tabela. |
| [chat_mentions](../chat/chat_mentions.md) | pode pertencer a | [direct_messages](direct_messages.md) | `direct_message_id` | Cada registro de chat_mentions pode apontar para um registro de direct_messages. Um registro de direct_messages pode ter vários de chat_mentions. |
| [private_calls](private_calls.md) | pertence a | [direct_conversations](direct_conversations.md) | `conversation_id` | Cada registro de private_calls aponta para um registro de direct_conversations. Um registro de direct_conversations pode ter vários de private_calls. |
| [private_calls](private_calls.md) | pertence a | [users](../contas/users.md) | `caller_id` | Cada registro de private_calls aponta para um registro de users. Um registro de users pode ter vários de private_calls. |
| [private_calls](private_calls.md) | pertence a | [users](../contas/users.md) | `callee_id` | Cada registro de private_calls aponta para um registro de users. Um registro de users pode ter vários de private_calls. |
| [message_reactions](../chat/message_reactions.md) | pode pertencer a | [direct_messages](direct_messages.md) | `direct_message_id` | Cada registro de message_reactions pode apontar para um registro de direct_messages. Um registro de direct_messages pode ter vários de message_reactions. |
<!-- kb:gen:end -->
