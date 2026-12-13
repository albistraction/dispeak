---
type: table
id: community_channels
database: principal
module: comunidades
---
# community_channels

## Em uma frase

Uma linha por canal de um servidor, de texto ou de voz. Nasce quando o dono cria o canal; não podem existir dois canais com o mesmo nome e tipo no mesmo servidor.

<!-- kb:gen:begin -->
**Chave:** `id` · **Módulo:** [Comunidades](README.md) · **Banco:** [principal](../README.md)

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Significado | Regras |
|---|---|---|---|
| id | uuid, obrigatório |  | chave |
| server_id | uuid, obrigatório |  | → [community_servers](community_servers.md) |
| name | varchar(60), obrigatório |  |  |
| kind | varchar(10), obrigatório |  | `text` Canal de texto (chat) · `voice` Canal de voz (chamada) |
| created_by | uuid, obrigatório |  | → [users](../contas/users.md) |
| created_at | timestamptz, obrigatório |  | padrão `now()` |

## Relacionamentos

- → [community_servers](community_servers.md) por `server_id`
- → [users](../contas/users.md) por `created_by`
- ← [channel_messages](../chat/channel_messages.md) aponta para esta tabela por `channel_id`
- ← [voice_presence](../voz/voice_presence.md) aponta para esta tabela por `channel_id`

## Índices
<!-- kb:audience technical -->

- `community_channels_server_id_name_kind_key` (server_id, name, kind) · único
- `idx_channels_server` (server_id, created_at)

<details><summary>Origem</summary>

`backend/Data/Database.cs:111`
</details>
<!-- kb:gen:end -->

## Quem usa

| Fluxo | Operação |
|---|---|
| [Convidar e entrar por convite](../../../flows/convite-e-entrada-no-servidor.md) | lê (passo 2) |
| [Entrar na chamada e conectar a voz](../../../flows/entrar-na-chamada-de-voz.md) | lê (passo 2) |
| [Enviar mensagem (canal ou direta) com anexo, resposta e menção](../../../flows/enviar-mensagem.md) | lê (passo 3) |
