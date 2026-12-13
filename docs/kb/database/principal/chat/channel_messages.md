---
type: table
id: channel_messages
database: principal
module: chat
---
# channel_messages

## Em uma frase

Uma linha por mensagem escrita num canal de texto, com texto de até 1000 caracteres, anexo opcional e a mensagem respondida. A aplicação não apaga mensagens: elas só somem se o canal, o servidor ou o autor forem apagados.

<!-- kb:gen:begin -->
**Chave:** `id` · **Módulo:** [Chat](README.md) · **Banco:** [principal](../README.md)

## Ligações

```mermaid
flowchart LR
  channel_messages["channel_messages"]
  community_channels["community_channels"]
  users["users"]
  chat_mentions["chat_mentions"]
  message_reactions["message_reactions"]
  channel_messages -->|"channel_id"| community_channels
  channel_messages -->|"user_id"| users
  channel_messages -->|"reply_to_message_id"| channel_messages
  chat_mentions -->|"channel_message_id"| channel_messages
  message_reactions -->|"channel_message_id"| channel_messages
  classDef focus stroke-width:3px
  class channel_messages focus
```

| Ligação | Tabela | Pelo campo | Em palavras |
|---|---|---|---|
| pertence a | [community_channels](../comunidades/community_channels.md) | `channel_id` | Cada registro de channel_messages aponta para um registro de community_channels. Um registro de community_channels pode ter vários de channel_messages. |
| pertence a | [users](../contas/users.md) | `user_id` | Cada registro de channel_messages aponta para um registro de users. Um registro de users pode ter vários de channel_messages. |
| pode pertencer a | [channel_messages](channel_messages.md) | `reply_to_message_id` | Pode apontar para outra linha desta mesma tabela. |
| tem vários | [chat_mentions](chat_mentions.md) | `channel_message_id` | Um registro de channel_messages pode ter vários registros de chat_mentions ligados a ele. |
| tem vários | [message_reactions](message_reactions.md) | `channel_message_id` | Um registro de channel_messages pode ter vários registros de message_reactions ligados a ele. |

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Obrigatória | Detalhes |
|---|---|---|---|
| `id` | uuid | sim | 🔑 chave primária |
| `channel_id` | uuid | sim | liga com [community_channels](../comunidades/community_channels.md) |
| `user_id` | uuid | sim | liga com [users](../contas/users.md) |
| `body` | varchar(1000) | sim |  |
| `media_url` | varchar(2048) | não |  |
| `media_kind` | varchar(20) | não | `image` Imagem · `gif` GIF · `sticker` Figurinha · `audio` Nota de voz · `file` Texto longo enviado como mensagem.txt |
| `edited_at` | timestamptz | não |  |
| `reply_to_message_id` | uuid | não | liga com [channel_messages](channel_messages.md) |
| `created_at` | timestamptz | sim | padrão `now()` |

## Índices
<!-- kb:audience technical -->

- `idx_messages_channel` (channel_id, created_at DESC)
- `idx_messages_reply` (reply_to_message_id)

_Origem:_ `backend/Data/Database.cs:122`
<!-- kb:gen:end -->

## Quem usa

| Fluxo | Operação |
|---|---|
| [Enviar mensagem (canal ou direta) com anexo, resposta e menção](../../../flows/enviar-mensagem.md) | grava (passo 3); lê (passo 5) |
