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

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Significado | Regras |
|---|---|---|---|
| server_id | uuid, obrigatório |  | chave · → [community_servers](community_servers.md) |
| user_id | uuid, obrigatório |  | chave · → [users](../contas/users.md) |
| joined_at | timestamptz, obrigatório |  | padrão `now()` |

## Relacionamentos

- → [community_servers](community_servers.md) por `server_id`
- → [users](../contas/users.md) por `user_id`
- ← [server_member_roles](server_member_roles.md) aponta para esta tabela por `server_id, user_id`

## Índices
<!-- kb:audience technical -->

- `idx_server_members_user` (user_id, joined_at)

<details><summary>Origem</summary>

`backend/Data/Database.cs:93`
</details>
<!-- kb:gen:end -->

## Quem usa

| Fluxo | Operação |
|---|---|
| [Convidar e entrar por convite](../../../flows/convite-e-entrada-no-servidor.md) | lê (passo 1); lê (passo 2); grava (passo 3) |
| [Entrar na chamada e conectar a voz](../../../flows/entrar-na-chamada-de-voz.md) | lê (passo 2) |
| [Enviar mensagem (canal ou direta) com anexo, resposta e menção](../../../flows/enviar-mensagem.md) | lê (passo 1); lê (passo 3) |
