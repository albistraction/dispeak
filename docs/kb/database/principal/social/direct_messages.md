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

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Significado | Regras |
|---|---|---|---|
| id | uuid, obrigatório |  | chave |
| conversation_id | uuid, obrigatório |  | → [direct_conversations](direct_conversations.md) |
| user_id | uuid, obrigatório |  | → [users](../contas/users.md) |
| body | varchar(1000), obrigatório |  | padrão `''` |
| media_url | varchar(2048) |  |  |
| media_kind | varchar(20) |  | `image` Imagem · `gif` GIF · `sticker` Figurinha · `audio` Nota de voz · `file` Texto longo enviado como mensagem.txt |
| edited_at | timestamptz |  |  |
| reply_to_message_id | uuid |  | → [direct_messages](direct_messages.md) |
| created_at | timestamptz, obrigatório |  | padrão `now()` |

## Relacionamentos

- → [direct_conversations](direct_conversations.md) por `conversation_id`
- → [users](../contas/users.md) por `user_id`
- → [direct_messages](direct_messages.md) por `reply_to_message_id`
- ← [direct_messages](direct_messages.md) aponta para esta tabela por `reply_to_message_id`
- ← [chat_mentions](../chat/chat_mentions.md) aponta para esta tabela por `direct_message_id`
- ← [message_reactions](../chat/message_reactions.md) aponta para esta tabela por `direct_message_id`

## Índices
<!-- kb:audience technical -->

- `idx_direct_messages_conversation` (conversation_id, created_at DESC)
- `idx_direct_messages_reply` (reply_to_message_id)

<details><summary>Origem</summary>

`backend/Data/Database.cs:171`
</details>
<!-- kb:gen:end -->

## Quem usa

| Fluxo | Operação |
|---|---|
| [Enviar mensagem (canal ou direta) com anexo, resposta e menção](../../../flows/enviar-mensagem.md) | grava (passo 3); lê (passo 5) |
