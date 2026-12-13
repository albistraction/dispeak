---
type: table
id: message_reactions
database: principal
module: chat
---
# message_reactions

## Em uma frase

Uma linha por reação (emoji ou figurinha) de uma pessoa a uma mensagem. Clicar de novo na mesma reação apaga a linha.

<!-- kb:gen:begin -->
**Chave:** `id` · **Módulo:** [Chat](README.md) · **Banco:** [principal](../README.md)

## Ligações

```mermaid
flowchart LR
  message_reactions["message_reactions"]
  channel_messages["channel_messages"]
  direct_messages["direct_messages"]
  users["users"]
  message_reactions -->|"channel_message_id"| channel_messages
  message_reactions -->|"direct_message_id"| direct_messages
  message_reactions -->|"user_id"| users
  classDef focus stroke-width:3px
  class message_reactions focus
```

| Ligação | Tabela | Pelo campo | Em palavras |
|---|---|---|---|
| pode pertencer a | [channel_messages](channel_messages.md) | `channel_message_id` | Cada registro de message_reactions pode apontar para um registro de channel_messages. Um registro de channel_messages pode ter vários de message_reactions. |
| pode pertencer a | [direct_messages](../social/direct_messages.md) | `direct_message_id` | Cada registro de message_reactions pode apontar para um registro de direct_messages. Um registro de direct_messages pode ter vários de message_reactions. |
| pertence a | [users](../contas/users.md) | `user_id` | Cada registro de message_reactions aponta para um registro de users. Um registro de users pode ter vários de message_reactions. |

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Obrigatória | Detalhes |
|---|---|---|---|
| `id` | uuid | sim | 🔑 chave primária |
| `channel_message_id` | uuid | não | liga com [channel_messages](channel_messages.md) |
| `direct_message_id` | uuid | não | liga com [direct_messages](../social/direct_messages.md) |
| `user_id` | uuid | sim | liga com [users](../contas/users.md) |
| `kind` | varchar(10) | sim | `emoji` Reação com emoji (value = o emoji) · `sticker` Reação com figurinha (value = URL da figurinha) |
| `value` | varchar(2048) | sim |  |
| `created_at` | timestamptz | sim | padrão `now()` |

## Índices
<!-- kb:audience technical -->

- `message_reactions_user_id_channel_message_id_kind_value_key` (user_id, channel_message_id, kind, value) · único
- `message_reactions_user_id_direct_message_id_kind_value_key` (user_id, direct_message_id, kind, value) · único
- `idx_reactions_channel_message` (channel_message_id, created_at)
- `idx_reactions_direct_message` (direct_message_id, created_at)

_Origem:_ `backend/Data/Database.cs:222`
<!-- kb:gen:end -->

## Quem usa

_Nenhum fluxo documentado nesta base toca esta tabela ainda. Veja os pendentes no [inventário](../../../_inventario.md)._
