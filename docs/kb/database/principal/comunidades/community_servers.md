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

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Significado | Regras |
|---|---|---|---|
| id | uuid, obrigatório |  | chave |
| name | varchar(60), obrigatório |  |  |
| owner_id | uuid, obrigatório |  | → [users](../contas/users.md) |
| created_at | timestamptz, obrigatório |  | padrão `now()` |
| description | varchar(280) |  |  |
| icon_url | varchar(2048) |  |  |
| banner_url | varchar(2048) |  |  |
| accent_color | varchar(7), obrigatório |  | padrão `'#68806e'` |

## Relacionamentos

- → [users](../contas/users.md) por `owner_id`
- ← [server_members](server_members.md) aponta para esta tabela por `server_id`
- ← [server_invites](server_invites.md) aponta para esta tabela por `server_id`
- ← [community_channels](community_channels.md) aponta para esta tabela por `server_id`
- ← [server_roles](server_roles.md) aponta para esta tabela por `server_id`

<details><summary>Origem</summary>

`backend/Data/Database.cs:81`
</details>
<!-- kb:gen:end -->

## Quem usa

| Fluxo | Operação |
|---|---|
| [Convidar e entrar por convite](../../../flows/convite-e-entrada-no-servidor.md) | lê (passo 2) |
