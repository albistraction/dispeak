---
type: table
id: direct_conversations
database: principal
module: social
---
# direct_conversations

## Em uma frase

Uma linha por conversa direta entre duas pessoas. Nasce na primeira vez que uma abre conversa com a outra e é reaproveitada depois.

<!-- kb:gen:begin -->
**Chave:** `id` · **Módulo:** [Social](README.md) · **Banco:** [principal](../README.md)

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Significado | Regras |
|---|---|---|---|
| id | uuid, obrigatório |  | chave |
| created_at | timestamptz, obrigatório |  | padrão `now()` |

## Relacionamentos

- ← [direct_participants](direct_participants.md) aponta para esta tabela por `conversation_id`
- ← [direct_messages](direct_messages.md) aponta para esta tabela por `conversation_id`
- ← [private_calls](private_calls.md) aponta para esta tabela por `conversation_id`

<details><summary>Origem</summary>

`backend/Data/Database.cs:139`
</details>
<!-- kb:gen:end -->

## Quem usa

_Nenhum fluxo documentado nesta base toca esta tabela ainda. Veja os pendentes no [inventário](../../../_inventario.md)._
