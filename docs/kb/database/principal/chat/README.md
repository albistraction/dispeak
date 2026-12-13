---
type: db-module
id: principal/chat
database: principal
---
# Chat — dados

_Para que serve este grupo de tabelas, em uma ou duas frases._

<!-- kb:gen:begin -->
## Diagrama

Cada seta vai de quem aponta para quem é apontado ("pertence a"), com o campo que faz a ligação. Tabelas tracejadas são de outros módulos.

```mermaid
flowchart LR
  channel_messages["channel_messages"]
  chat_mentions["chat_mentions"]
  user_stickers["user_stickers"]
  message_reactions["message_reactions"]
  community_channels["community_channels"]
  users["users"]
  direct_messages["direct_messages"]
  channel_messages -->|"channel_id"| community_channels
  channel_messages -->|"user_id"| users
  channel_messages -->|"reply_to_message_id"| channel_messages
  chat_mentions -->|"recipient_user_id"| users
  chat_mentions -->|"sender_user_id"| users
  chat_mentions -->|"channel_message_id"| channel_messages
  chat_mentions -->|"direct_message_id"| direct_messages
  user_stickers -->|"user_id"| users
  message_reactions -->|"channel_message_id"| channel_messages
  message_reactions -->|"direct_message_id"| direct_messages
  message_reactions -->|"user_id"| users
  classDef other stroke-dasharray:4 3,opacity:0.75
  class community_channels,users,direct_messages other
```

## Tabelas

| Tabela | O que é |
|---|---|
| [channel_messages](channel_messages.md) |  |
| [chat_mentions](chat_mentions.md) |  |
| [user_stickers](user_stickers.md) |  |
| [message_reactions](message_reactions.md) |  |

## Ligações

| Tabela | Ligação | Com | Pelo campo | Em palavras |
|---|---|---|---|---|
| [channel_messages](channel_messages.md) | pertence a | [community_channels](../comunidades/community_channels.md) | `channel_id` | Cada registro de channel_messages aponta para um registro de community_channels. Um registro de community_channels pode ter vários de channel_messages. |
| [channel_messages](channel_messages.md) | pertence a | [users](../contas/users.md) | `user_id` | Cada registro de channel_messages aponta para um registro de users. Um registro de users pode ter vários de channel_messages. |
| [channel_messages](channel_messages.md) | pode pertencer a | [channel_messages](channel_messages.md) | `reply_to_message_id` | Pode apontar para outra linha desta mesma tabela. |
| [chat_mentions](chat_mentions.md) | pertence a | [users](../contas/users.md) | `recipient_user_id` | Cada registro de chat_mentions aponta para um registro de users. Um registro de users pode ter vários de chat_mentions. |
| [chat_mentions](chat_mentions.md) | pertence a | [users](../contas/users.md) | `sender_user_id` | Cada registro de chat_mentions aponta para um registro de users. Um registro de users pode ter vários de chat_mentions. |
| [chat_mentions](chat_mentions.md) | pode pertencer a | [channel_messages](channel_messages.md) | `channel_message_id` | Cada registro de chat_mentions pode apontar para um registro de channel_messages. Um registro de channel_messages pode ter vários de chat_mentions. |
| [chat_mentions](chat_mentions.md) | pode pertencer a | [direct_messages](../social/direct_messages.md) | `direct_message_id` | Cada registro de chat_mentions pode apontar para um registro de direct_messages. Um registro de direct_messages pode ter vários de chat_mentions. |
| [user_stickers](user_stickers.md) | pertence a | [users](../contas/users.md) | `user_id` | Cada registro de user_stickers aponta para um registro de users. Um registro de users pode ter vários de user_stickers. |
| [message_reactions](message_reactions.md) | pode pertencer a | [channel_messages](channel_messages.md) | `channel_message_id` | Cada registro de message_reactions pode apontar para um registro de channel_messages. Um registro de channel_messages pode ter vários de message_reactions. |
| [message_reactions](message_reactions.md) | pode pertencer a | [direct_messages](../social/direct_messages.md) | `direct_message_id` | Cada registro de message_reactions pode apontar para um registro de direct_messages. Um registro de direct_messages pode ter vários de message_reactions. |
| [message_reactions](message_reactions.md) | pertence a | [users](../contas/users.md) | `user_id` | Cada registro de message_reactions aponta para um registro de users. Um registro de users pode ter vários de message_reactions. |
<!-- kb:gen:end -->
