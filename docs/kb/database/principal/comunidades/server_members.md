---
type: table
id: server_members
database: principal
module: comunidades
---
# server_members

## Em uma frase

Uma linha por pessoa dentro de um servidor. Nasce ao criar o servidor (o dono) ou ao entrar por convite e morre quando a pessoa sai ou é removida, levando os cargos dela naquele servidor.

<!-- kb:gen:begin -->
**Chave:** `server_id`, `user_id` · **Módulo:** [Comunidades](README.md) · **Banco:** [principal](../README.md)

## Ligações

```mermaid
flowchart LR
  server_members["server_members"]
  community_servers["community_servers"]
  users["users"]
  server_member_roles["server_member_roles"]
  server_members -->|"server_id"| community_servers
  server_members -->|"user_id"| users
  server_member_roles -->|"server_id, user_id"| server_members
  classDef focus stroke-width:3px
  class server_members focus
```

| Ligação | Tabela | Pelo campo | Em palavras |
|---|---|---|---|
| pertence a | [community_servers](community_servers.md) | `server_id` | Cada registro de server_members aponta para um registro de community_servers. Um registro de community_servers pode ter vários de server_members. |
| pertence a | [users](../contas/users.md) | `user_id` | Cada registro de server_members aponta para um registro de users. Um registro de users pode ter vários de server_members. |
| tem vários | [server_member_roles](server_member_roles.md) | `server_id, user_id` | Um registro de server_members pode ter vários registros de server_member_roles ligados a ele. |

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Obrigatória | Detalhes |
|---|---|---|---|
| `server_id` | uuid | sim | 🔑 chave primária · liga com [community_servers](community_servers.md) |
| `user_id` | uuid | sim | 🔑 chave primária · liga com [users](../contas/users.md) |
| `joined_at` | timestamptz | sim | padrão `now()` |

## Índices
<!-- kb:audience technical -->

- `idx_server_members_user` (user_id, joined_at)

_Origem:_ `backend/Data/Database.cs:93`
<!-- kb:gen:end -->

## Quem usa

| Fluxo | Operação |
|---|---|
| [Convidar e entrar por convite](../../../flows/convite-e-entrada-no-servidor.md) | lê (passo 1); lê (passo 2); grava (passo 3) |
| [Entrar na chamada e conectar a voz](../../../flows/entrar-na-chamada-de-voz.md) | lê (passo 2) |
| [Enviar mensagem (canal ou direta) com anexo, resposta e menção](../../../flows/enviar-mensagem.md) | lê (passo 1); lê (passo 3) |
