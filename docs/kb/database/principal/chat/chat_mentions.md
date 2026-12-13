---
type: table
id: chat_mentions
database: principal
module: chat
---
# chat_mentions

## Em uma frase

Uma linha por menção a alguém numa mensagem (de canal ou direta): é a notificação dessa pessoa. Nasce com a mensagem e fica lida quando `read_at` é preenchido; no máximo uma por pessoa e mensagem.

<!-- kb:gen:begin -->
**Chave:** `id` · **Módulo:** [Chat](README.md) · **Banco:** [principal](../README.md)

## Ligações

```mermaid
flowchart LR
  chat_mentions["chat_mentions"]
  users["users"]
  channel_messages["channel_messages"]
  direct_messages["direct_messages"]
  chat_mentions -->|"recipient_user_id"| users
  chat_mentions -->|"sender_user_id"| users
  chat_mentions -->|"channel_message_id"| channel_messages
  chat_mentions -->|"direct_message_id"| direct_messages
  classDef focus stroke-width:3px
  class chat_mentions focus
```

| Ligação | Tabela | Pelo campo | Em palavras |
|---|---|---|---|
| pertence a | [users](../contas/users.md) | `recipient_user_id` | Cada registro de chat_mentions aponta para um registro de users. Um registro de users pode ter vários de chat_mentions. |
| pertence a | [users](../contas/users.md) | `sender_user_id` | Cada registro de chat_mentions aponta para um registro de users. Um registro de users pode ter vários de chat_mentions. |
| pode pertencer a | [channel_messages](channel_messages.md) | `channel_message_id` | Cada registro de chat_mentions pode apontar para um registro de channel_messages. Um registro de channel_messages pode ter vários de chat_mentions. |
| pode pertencer a | [direct_messages](../social/direct_messages.md) | `direct_message_id` | Cada registro de chat_mentions pode apontar para um registro de direct_messages. Um registro de direct_messages pode ter vários de chat_mentions. |

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Obrigatória | Detalhes |
|---|---|---|---|
| `id` | uuid | sim | 🔑 chave primária |
| `recipient_user_id` | uuid | sim | liga com [users](../contas/users.md) |
| `sender_user_id` | uuid | sim | liga com [users](../contas/users.md) |
| `channel_message_id` | uuid | não | liga com [channel_messages](channel_messages.md) |
| `direct_message_id` | uuid | não | liga com [direct_messages](../social/direct_messages.md) |
| `created_at` | timestamptz | sim | padrão `now()` |
| `read_at` | timestamptz | não |  |

## Índices
<!-- kb:audience technical -->

- `chat_mentions_recipient_user_id_channel_message_id_key` (recipient_user_id, channel_message_id) · único
- `chat_mentions_recipient_user_id_direct_message_id_key` (recipient_user_id, direct_message_id) · único
- `idx_chat_mentions_recipient` (recipient_user_id, read_at, created_at DESC)

_Origem:_ `backend/Data/Database.cs:186`
<!-- kb:gen:end -->

## Quem usa

| Fluxo | Operação |
|---|---|
| [Enviar mensagem (canal ou direta) com anexo, resposta e menção](../../../flows/enviar-mensagem.md) | grava (passo 4) |
