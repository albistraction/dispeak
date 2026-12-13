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

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Significado | Regras |
|---|---|---|---|
| id | uuid, obrigatório |  | chave |
| recipient_user_id | uuid, obrigatório |  | → [users](../contas/users.md) |
| sender_user_id | uuid, obrigatório |  | → [users](../contas/users.md) |
| channel_message_id | uuid |  | → [channel_messages](channel_messages.md) |
| direct_message_id | uuid |  | → [direct_messages](../social/direct_messages.md) |
| created_at | timestamptz, obrigatório |  | padrão `now()` |
| read_at | timestamptz |  |  |

## Relacionamentos

- → [users](../contas/users.md) por `recipient_user_id`
- → [users](../contas/users.md) por `sender_user_id`
- → [channel_messages](channel_messages.md) por `channel_message_id`
- → [direct_messages](../social/direct_messages.md) por `direct_message_id`

## Índices
<!-- kb:audience technical -->

- `chat_mentions_recipient_user_id_channel_message_id_key` (recipient_user_id, channel_message_id) · único
- `chat_mentions_recipient_user_id_direct_message_id_key` (recipient_user_id, direct_message_id) · único
- `idx_chat_mentions_recipient` (recipient_user_id, read_at, created_at DESC)

<details><summary>Origem</summary>

`backend/Data/Database.cs:186`
</details>
<!-- kb:gen:end -->

## Quem usa

| Fluxo | Operação |
|---|---|
| [Enviar mensagem (canal ou direta) com anexo, resposta e menção](../../../flows/enviar-mensagem.md) | grava (passo 4) |
