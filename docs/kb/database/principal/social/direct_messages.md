---
type: table
id: direct_messages
database: principal
module: social
---
# direct_messages

## Em uma frase

Uma linha por mensagem numa conversa direta, com as mesmas regras das mensagens de canal (texto até 1000 caracteres, anexo, resposta).

<!-- kb:gen:begin -->
**Chave:** `id` · **Módulo:** [Social](README.md) · **Banco:** [principal](../README.md)

## Ligações

```mermaid
flowchart LR
  direct_messages["direct_messages"]
  direct_conversations["direct_conversations"]
  users["users"]
  chat_mentions["chat_mentions"]
  message_reactions["message_reactions"]
  direct_messages -->|"conversation_id"| direct_conversations
  direct_messages -->|"user_id"| users
  direct_messages -->|"reply_to_message_id"| direct_messages
  chat_mentions -->|"direct_message_id"| direct_messages
  message_reactions -->|"direct_message_id"| direct_messages
  classDef focus stroke-width:3px
  class direct_messages focus
```

| Ligação | Tabela | Pelo campo | Em palavras |
|---|---|---|---|
| pertence a | [direct_conversations](direct_conversations.md) | `conversation_id` | Cada registro de direct_messages aponta para um registro de direct_conversations. Um registro de direct_conversations pode ter vários de direct_messages. |
| pertence a | [users](../contas/users.md) | `user_id` | Cada registro de direct_messages aponta para um registro de users. Um registro de users pode ter vários de direct_messages. |
| pode pertencer a | [direct_messages](direct_messages.md) | `reply_to_message_id` | Pode apontar para outra linha desta mesma tabela. |
| tem vários | [chat_mentions](../chat/chat_mentions.md) | `direct_message_id` | Um registro de direct_messages pode ter vários registros de chat_mentions ligados a ele. |
| tem vários | [message_reactions](../chat/message_reactions.md) | `direct_message_id` | Um registro de direct_messages pode ter vários registros de message_reactions ligados a ele. |

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Obrigatória | Detalhes |
|---|---|---|---|
| `id` | uuid | sim | 🔑 chave primária |
| `conversation_id` | uuid | sim | liga com [direct_conversations](direct_conversations.md) |
| `user_id` | uuid | sim | liga com [users](../contas/users.md) |
| `body` | varchar(1000) | sim | padrão `''` |
| `media_url` | varchar(2048) | não |  |
| `media_kind` | varchar(20) | não | `image` Imagem · `gif` GIF · `sticker` Figurinha · `audio` Nota de voz · `file` Texto longo enviado como mensagem.txt |
| `edited_at` | timestamptz | não |  |
| `reply_to_message_id` | uuid | não | liga com [direct_messages](direct_messages.md) |
| `created_at` | timestamptz | sim | padrão `now()` |

## Índices
<!-- kb:audience technical -->

- `idx_direct_messages_conversation` (conversation_id, created_at DESC)
- `idx_direct_messages_reply` (reply_to_message_id)

_Origem:_ `backend/Data/Database.cs:171`
<!-- kb:gen:end -->

## Quem usa

| Fluxo | Operação |
|---|---|
| [Enviar mensagem (canal ou direta) com anexo, resposta e menção](../../../flows/enviar-mensagem.md) | grava (passo 3); lê (passo 5) |
