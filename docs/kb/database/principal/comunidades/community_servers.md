---
type: table
id: community_servers
database: principal
module: comunidades
---
# community_servers

## Em uma frase

Uma linha por servidor (comunidade). Nasce quando alguém cria o servidor, que vira o dono, e morre quando o servidor é apagado, levando junto canais, membros, convites e cargos.

<!-- kb:gen:begin -->
**Chave:** `id` · **Módulo:** [Comunidades](README.md) · **Banco:** [principal](../README.md)

## Ligações

```mermaid
flowchart LR
  community_servers["community_servers"]
  users["users"]
  server_members["server_members"]
  server_invites["server_invites"]
  community_channels["community_channels"]
  server_roles["server_roles"]
  community_servers -->|"owner_id"| users
  server_members -->|"server_id"| community_servers
  server_invites -->|"server_id"| community_servers
  community_channels -->|"server_id"| community_servers
  server_roles -->|"server_id"| community_servers
  classDef focus stroke-width:3px
  class community_servers focus
```

| Ligação | Tabela | Pelo campo | Em palavras |
|---|---|---|---|
| pertence a | [users](../contas/users.md) | `owner_id` | Cada registro de community_servers aponta para um registro de users. Um registro de users pode ter vários de community_servers. |
| tem vários | [server_members](server_members.md) | `server_id` | Um registro de community_servers pode ter vários registros de server_members ligados a ele. |
| tem vários | [server_invites](server_invites.md) | `server_id` | Um registro de community_servers pode ter vários registros de server_invites ligados a ele. |
| tem vários | [community_channels](community_channels.md) | `server_id` | Um registro de community_servers pode ter vários registros de community_channels ligados a ele. |
| tem vários | [server_roles](server_roles.md) | `server_id` | Um registro de community_servers pode ter vários registros de server_roles ligados a ele. |

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Obrigatória | Detalhes |
|---|---|---|---|
| `id` | uuid | sim | 🔑 chave primária |
| `name` | varchar(60) | sim |  |
| `owner_id` | uuid | sim | liga com [users](../contas/users.md) |
| `created_at` | timestamptz | sim | padrão `now()` |
| `description` | varchar(280) | não |  |
| `icon_url` | varchar(2048) | não |  |
| `banner_url` | varchar(2048) | não |  |
| `accent_color` | varchar(7) | sim | padrão `'#68806e'` |

_Origem:_ `backend/Data/Database.cs:81`
<!-- kb:gen:end -->

## Quem usa

| Fluxo | Operação |
|---|---|
| [Convidar e entrar por convite](../../../flows/convite-e-entrada-no-servidor.md) | lê (passo 2) |
