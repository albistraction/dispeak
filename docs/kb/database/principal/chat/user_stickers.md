---
type: table
id: user_stickers
database: principal
module: chat
---
# user_stickers

## Em uma frase

Uma linha por figurinha que a pessoa guardou para usar no chat e nas reações; a imagem fica no R2.

<!-- kb:gen:begin -->
**Chave:** `id` · **Módulo:** [Chat](README.md) · **Banco:** [principal](../README.md)

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Significado | Regras |
|---|---|---|---|
| id | uuid, obrigatório |  | chave |
| user_id | uuid, obrigatório |  | → [users](../contas/users.md) |
| name | varchar(60), obrigatório |  |  |
| url | varchar(2048), obrigatório |  |  |
| created_at | timestamptz, obrigatório |  | padrão `now()` |

## Relacionamentos

- → [users](../contas/users.md) por `user_id`

## Índices
<!-- kb:audience technical -->

- `idx_user_stickers_user` (user_id, created_at)

<details><summary>Origem</summary>

`backend/Data/Database.cs:213`
</details>
<!-- kb:gen:end -->

## Quem usa

_Nenhum fluxo documentado nesta base toca esta tabela ainda. Veja os pendentes no [inventário](../../../_inventario.md)._
