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

## Ligações

```mermaid
flowchart LR
  community_channels["community_channels"]
  community_servers["community_servers"]
  users["users"]
  channel_messages["channel_messages"]
  voice_presence["voice_presence"]
  community_channels -->|"server_id"| community_servers
  community_channels -->|"created_by"| users
  channel_messages -->|"channel_id"| community_channels
  voice_presence -->|"channel_id"| community_channels
  classDef focus stroke-width:3px
  class community_channels focus
```

| Ligação | Tabela | Pelo campo | Em palavras |
|---|---|---|---|
| pertence a | [community_servers](community_servers.md) | `server_id` | Cada registro de community_channels aponta para um registro de community_servers. Um registro de community_servers pode ter vários de community_channels. |
| pertence a | [users](../contas/users.md) | `created_by` | Cada registro de community_channels aponta para um registro de users. Um registro de users pode ter vários de community_channels. |
| tem vários | [channel_messages](../chat/channel_messages.md) | `channel_id` | Um registro de community_channels pode ter vários registros de channel_messages ligados a ele. |
| tem vários | [voice_presence](../voz/voice_presence.md) | `channel_id` | Um registro de community_channels pode ter vários registros de voice_presence ligados a ele. |

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Obrigatória | Detalhes |
|---|---|---|---|
| `id` | uuid | sim | 🔑 chave primária |
| `server_id` | uuid | sim | liga com [community_servers](community_servers.md) |
| `name` | varchar(60) | sim |  |
| `kind` | varchar(10) | sim | `text` Canal de texto (chat) · `voice` Canal de voz (chamada) |
| `created_by` | uuid | sim | liga com [users](../contas/users.md) |
| `created_at` | timestamptz | sim | padrão `now()` |

## Índices
<!-- kb:audience technical -->

- `community_channels_server_id_name_kind_key` (server_id, name, kind) · único
- `idx_channels_server` (server_id, created_at)

_Origem:_ `backend/Data/Database.cs:111`
<!-- kb:gen:end -->

## Quem usa

| Fluxo | Operação |
|---|---|
| [Convidar e entrar por convite](../../../flows/convite-e-entrada-no-servidor.md) | lê (passo 2) |
| [Entrar na chamada e conectar a voz](../../../flows/entrar-na-chamada-de-voz.md) | lê (passo 2) |
| [Enviar mensagem (canal ou direta) com anexo, resposta e menção](../../../flows/enviar-mensagem.md) | lê (passo 3) |
