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

## Ligações

```mermaid
flowchart LR
  user_stickers["user_stickers"]
  users["users"]
  user_stickers -->|"user_id"| users
  classDef focus stroke-width:3px
  class user_stickers focus
```

| Ligação | Tabela | Pelo campo | Em palavras |
|---|---|---|---|
| pertence a | [users](../contas/users.md) | `user_id` | Cada registro de user_stickers aponta para um registro de users. Um registro de users pode ter vários de user_stickers. |

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Obrigatória | Detalhes |
|---|---|---|---|
| `id` | uuid | sim | 🔑 chave primária |
| `user_id` | uuid | sim | liga com [users](../contas/users.md) |
| `name` | varchar(60) | sim |  |
| `url` | varchar(2048) | sim |  |
| `created_at` | timestamptz | sim | padrão `now()` |

## Índices
<!-- kb:audience technical -->

- `idx_user_stickers_user` (user_id, created_at)

_Origem:_ `backend/Data/Database.cs:213`
<!-- kb:gen:end -->

## Quem usa

_Nenhum fluxo documentado nesta base toca esta tabela ainda. Veja os pendentes no [inventário](../../../_inventario.md)._
