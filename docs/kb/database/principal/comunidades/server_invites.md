---
type: table
id: server_invites
database: principal
module: comunidades
---
# server_invites

## Em uma frase

Uma linha por link de convite para um servidor. Vale 7 dias e pode ser usado por várias pessoas até vencer; guarda só o hash do token do link.

<!-- kb:gen:begin -->
**Chave:** `token_hash` · **Módulo:** [Comunidades](README.md) · **Banco:** [principal](../README.md)

## Ligações

```mermaid
flowchart LR
  server_invites["server_invites"]
  community_servers["community_servers"]
  users["users"]
  server_invites -->|"server_id"| community_servers
  server_invites -->|"created_by"| users
  classDef focus stroke-width:3px
  class server_invites focus
```

| Ligação | Tabela | Pelo campo | Em palavras |
|---|---|---|---|
| pertence a | [community_servers](community_servers.md) | `server_id` | Cada registro de server_invites aponta para um registro de community_servers. Um registro de community_servers pode ter vários de server_invites. |
| pertence a | [users](../contas/users.md) | `created_by` | Cada registro de server_invites aponta para um registro de users. Um registro de users pode ter vários de server_invites. |

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Obrigatória | Detalhes |
|---|---|---|---|
| `token_hash` | char(64) | sim | 🔒 sensível · 🔑 chave primária |
| `server_id` | uuid | sim | liga com [community_servers](community_servers.md) |
| `created_by` | uuid | sim | liga com [users](../contas/users.md) |
| `expires_at` | timestamptz | sim |  |
| `created_at` | timestamptz | sim | padrão `now()` |

## Índices
<!-- kb:audience technical -->

- `idx_server_invites_server` (server_id, expires_at)

_Origem:_ `backend/Data/Database.cs:102`
<!-- kb:gen:end -->

## Quem usa

| Fluxo | Operação |
|---|---|
| [Convidar e entrar por convite](../../../flows/convite-e-entrada-no-servidor.md) | grava (passo 1); lê (passo 2); lê (passo 3) |
