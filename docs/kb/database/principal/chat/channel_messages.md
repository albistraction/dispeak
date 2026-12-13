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

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Significado | Regras |
|---|---|---|---|
| id | uuid, obrigatório |  | chave |
| channel_id | uuid, obrigatório |  | → [community_channels](../comunidades/community_channels.md) |
| user_id | uuid, obrigatório |  | → [users](../contas/users.md) |
| body | varchar(1000), obrigatório |  |  |
| media_url | varchar(2048) |  |  |
| media_kind | varchar(20) |  | `image` Imagem · `gif` GIF · `sticker` Figurinha · `audio` Nota de voz · `file` Texto longo enviado como mensagem.txt |
| edited_at | timestamptz |  |  |
| reply_to_message_id | uuid |  | → [channel_messages](channel_messages.md) |
| created_at | timestamptz, obrigatório |  | padrão `now()` |

## Relacionamentos

- → [community_channels](../comunidades/community_channels.md) por `channel_id`
- → [users](../contas/users.md) por `user_id`
- → [channel_messages](channel_messages.md) por `reply_to_message_id`
- ← [channel_messages](channel_messages.md) aponta para esta tabela por `reply_to_message_id`
- ← [chat_mentions](chat_mentions.md) aponta para esta tabela por `channel_message_id`
- ← [message_reactions](message_reactions.md) aponta para esta tabela por `channel_message_id`

## Índices
<!-- kb:audience technical -->

- `idx_messages_channel` (channel_id, created_at DESC)
- `idx_messages_reply` (reply_to_message_id)

<details><summary>Origem</summary>

`backend/Data/Database.cs:122`
</details>
<!-- kb:gen:end -->

## Quem usa

| Fluxo | Operação |
|---|---|
| [Enviar mensagem (canal ou direta) com anexo, resposta e menção](../../../flows/enviar-mensagem.md) | grava (passo 3); lê (passo 5) |
