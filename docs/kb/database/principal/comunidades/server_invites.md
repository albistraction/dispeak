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

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Significado | Regras |
|---|---|---|---|
| token_hash | char(64), obrigatório | 🔒  | chave |
| server_id | uuid, obrigatório |  | → [community_servers](community_servers.md) |
| created_by | uuid, obrigatório |  | → [users](../contas/users.md) |
| expires_at | timestamptz, obrigatório |  |  |
| created_at | timestamptz, obrigatório |  | padrão `now()` |

## Relacionamentos

- → [community_servers](community_servers.md) por `server_id`
- → [users](../contas/users.md) por `created_by`

## Índices
<!-- kb:audience technical -->

- `idx_server_invites_server` (server_id, expires_at)

<details><summary>Origem</summary>

`backend/Data/Database.cs:102`
</details>
<!-- kb:gen:end -->

## Quem usa

| Fluxo | Operação |
|---|---|
| [Convidar e entrar por convite](../../../flows/convite-e-entrada-no-servidor.md) | grava (passo 1); lê (passo 2); lê (passo 3) |
