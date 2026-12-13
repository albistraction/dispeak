---
type: table
id: server_member_roles
database: principal
module: comunidades
---
# server_member_roles

## Em uma frase

Uma linha por cargo dado a um membro. Some quando o cargo é tirado, quando o cargo é apagado ou quando a pessoa sai do servidor.

<!-- kb:gen:begin -->
**Chave:** `role_id`, `user_id` · **Módulo:** [Comunidades](README.md) · **Banco:** [principal](../README.md)

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Significado | Regras |
|---|---|---|---|
| server_id | uuid, obrigatório |  |  |
| user_id | uuid, obrigatório |  | chave |
| role_id | uuid, obrigatório |  | chave · → [server_roles](server_roles.md) |
| assigned_at | timestamptz, obrigatório |  | padrão `now()` |

## Relacionamentos

- → [server_roles](server_roles.md) por `role_id`
- → [server_members](server_members.md) por `server_id, user_id`

## Índices
<!-- kb:audience technical -->

- `idx_server_member_roles_member` (server_id, user_id)

<details><summary>Origem</summary>

`backend/Data/Database.cs:322`
</details>
<!-- kb:gen:end -->

## Quem usa

_Nenhum fluxo documentado nesta base toca esta tabela ainda. Veja os pendentes no [inventário](../../../_inventario.md)._
