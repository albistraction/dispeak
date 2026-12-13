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

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Significado | Regras |
|---|---|---|---|
| id | uuid, obrigatório |  | chave |
| channel_message_id | uuid |  | → [channel_messages](channel_messages.md) |
| direct_message_id | uuid |  | → [direct_messages](../social/direct_messages.md) |
| user_id | uuid, obrigatório |  | → [users](../contas/users.md) |
| kind | varchar(10), obrigatório |  | `emoji` Reação com emoji (value = o emoji) · `sticker` Reação com figurinha (value = URL da figurinha) |
| value | varchar(2048), obrigatório |  |  |
| created_at | timestamptz, obrigatório |  | padrão `now()` |

## Relacionamentos

- → [channel_messages](channel_messages.md) por `channel_message_id`
- → [direct_messages](../social/direct_messages.md) por `direct_message_id`
- → [users](../contas/users.md) por `user_id`

## Índices
<!-- kb:audience technical -->

- `message_reactions_user_id_channel_message_id_kind_value_key` (user_id, channel_message_id, kind, value) · único
- `message_reactions_user_id_direct_message_id_kind_value_key` (user_id, direct_message_id, kind, value) · único
- `idx_reactions_channel_message` (channel_message_id, created_at)
- `idx_reactions_direct_message` (direct_message_id, created_at)

<details><summary>Origem</summary>

`backend/Data/Database.cs:222`
</details>
<!-- kb:gen:end -->

## Quem usa

_Nenhum fluxo documentado nesta base toca esta tabela ainda. Veja os pendentes no [inventário](../../../_inventario.md)._
