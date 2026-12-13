---
type: table
id: server_roles
database: principal
module: comunidades
---
# server_roles

## Em uma frase

Uma linha por cargo de um servidor (nome, cor, posição e se aparece em seção própria na lista de membros). Nasce e morre nas configurações do servidor.

<!-- kb:gen:begin -->
**Chave:** `id` · **Módulo:** [Comunidades](README.md) · **Banco:** [principal](../README.md)

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Significado | Regras |
|---|---|---|---|
| id | uuid, obrigatório |  | chave |
| server_id | uuid, obrigatório |  | → [community_servers](community_servers.md) |
| name | varchar(32), obrigatório |  |  |
| color | varchar(7) |  |  |
| position | integer, obrigatório |  | padrão `0` |
| hoist | boolean, obrigatório |  | padrão `false` |
| created_at | timestamptz, obrigatório |  | padrão `now()` |

## Relacionamentos

- → [community_servers](community_servers.md) por `server_id`
- ← [server_member_roles](server_member_roles.md) aponta para esta tabela por `role_id`

## Índices
<!-- kb:audience technical -->

- `idx_server_roles_server` (server_id, position DESC)

<details><summary>Origem</summary>

`backend/Data/Database.cs:311`
</details>
<!-- kb:gen:end -->

## Quem usa

_Nenhum fluxo documentado nesta base toca esta tabela ainda. Veja os pendentes no [inventário](../../../_inventario.md)._
