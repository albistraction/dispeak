---
type: table
id: voice_presence
database: principal
module: voz
---
# voice_presence

## Em uma frase

Uma linha por pessoa conectada a um canal de voz agora (no máximo um por vez): mudo, som desligado, transmitindo a tela, em sessão sincronizada. É a cópia de segurança da presença de voz que vive em memória no backend; linha sem sinal há mais de 10 segundos é apagada.

<!-- kb:gen:begin -->
**Chave:** `user_id` · **Módulo:** [Voz](README.md) · **Banco:** [principal](../README.md)

## Ligações

```mermaid
flowchart LR
  voice_presence["voice_presence"]
  users["users"]
  community_channels["community_channels"]
  voice_presence -->|"user_id"| users
  voice_presence -->|"channel_id"| community_channels
  classDef focus stroke-width:3px
  class voice_presence focus
```

| Ligação | Tabela | Pelo campo | Em palavras |
|---|---|---|---|
| pertence a | [users](../contas/users.md) | `user_id` | Cada registro de voice_presence aponta para um registro de users. Um registro de users pode ter vários de voice_presence. |
| pertence a | [community_channels](../comunidades/community_channels.md) | `channel_id` | Cada registro de voice_presence aponta para um registro de community_channels. Um registro de community_channels pode ter vários de voice_presence. |

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Obrigatória | Detalhes |
|---|---|---|---|
| `user_id` | uuid | sim | 🔑 chave primária · liga com [users](../contas/users.md) |
| `channel_id` | uuid | sim | liga com [community_channels](../comunidades/community_channels.md) |
| `level` | smallint | sim | padrão `0` |
| `muted` | boolean | sim | padrão `false` |
| `output_muted` | boolean | sim | padrão `false` |
| `screen_sharing` | boolean | sim | padrão `false` |
| `sync_session` | boolean | sim | padrão `false` |
| `sync_session_conductor` | boolean | sim | padrão `false` |
| `joined_at` | timestamptz | sim | padrão `now()` |
| `last_seen` | timestamptz | sim | padrão `now()` |

## Índices
<!-- kb:audience technical -->

- `idx_voice_presence_channel` (channel_id, last_seen DESC)

_Origem:_ `backend/Data/Database.cs:236`
<!-- kb:gen:end -->

## Quem usa

| Fluxo | Operação |
|---|---|
| [Entrar na chamada e conectar a voz](../../../flows/entrar-na-chamada-de-voz.md) | grava (passo 5); grava (passo 6) |
| [Reconexão da chamada e reinício do backend](../../../flows/reconexao-da-chamada.md) | apagada após 10 s sem atualização durante a queda; regravada na retomada (caminhos alternativos) |
