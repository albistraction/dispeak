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

## Ligações

```mermaid
flowchart LR
  server_roles["server_roles"]
  community_servers["community_servers"]
  server_member_roles["server_member_roles"]
  server_roles -->|"server_id"| community_servers
  server_member_roles -->|"role_id"| server_roles
  classDef focus stroke-width:3px
  class server_roles focus
```

| Ligação | Tabela | Pelo campo | Em palavras |
|---|---|---|---|
| pertence a | [community_servers](community_servers.md) | `server_id` | Cada registro de server_roles aponta para um registro de community_servers. Um registro de community_servers pode ter vários de server_roles. |
| tem vários | [server_member_roles](server_member_roles.md) | `role_id` | Um registro de server_roles pode ter vários registros de server_member_roles ligados a ele. |

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Obrigatória | Detalhes |
|---|---|---|---|
| `id` | uuid | sim | 🔑 chave primária |
| `server_id` | uuid | sim | liga com [community_servers](community_servers.md) |
| `name` | varchar(32) | sim |  |
| `color` | varchar(7) | não |  |
| `position` | integer | sim | padrão `0` |
| `hoist` | boolean | sim | padrão `false` |
| `created_at` | timestamptz | sim | padrão `now()` |

## Índices
<!-- kb:audience technical -->

- `idx_server_roles_server` (server_id, position DESC)

_Origem:_ `backend/Data/Database.cs:311`
<!-- kb:gen:end -->

## Quem usa

_Nenhum fluxo documentado nesta base toca esta tabela ainda. Veja os pendentes no [inventário](../../../_inventario.md)._
