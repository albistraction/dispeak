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

## Ligações

```mermaid
flowchart LR
  server_member_roles["server_member_roles"]
  server_roles["server_roles"]
  server_members["server_members"]
  server_member_roles -->|"role_id"| server_roles
  server_member_roles -->|"server_id, user_id"| server_members
  classDef focus stroke-width:3px
  class server_member_roles focus
```

| Ligação | Tabela | Pelo campo | Em palavras |
|---|---|---|---|
| pertence a | [server_roles](server_roles.md) | `role_id` | Cada registro de server_member_roles aponta para um registro de server_roles. Um registro de server_roles pode ter vários de server_member_roles. |
| pertence a | [server_members](server_members.md) | `server_id, user_id` | Cada registro de server_member_roles aponta para um registro de server_members. Um registro de server_members pode ter vários de server_member_roles. |

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Obrigatória | Detalhes |
|---|---|---|---|
| `server_id` | uuid | sim |  |
| `user_id` | uuid | sim | 🔑 chave primária |
| `role_id` | uuid | sim | 🔑 chave primária · liga com [server_roles](server_roles.md) |
| `assigned_at` | timestamptz | sim | padrão `now()` |

## Índices
<!-- kb:audience technical -->

- `idx_server_member_roles_member` (server_id, user_id)

_Origem:_ `backend/Data/Database.cs:322`
<!-- kb:gen:end -->

## Quem usa

_Nenhum fluxo documentado nesta base toca esta tabela ainda. Veja os pendentes no [inventário](../../../_inventario.md)._
