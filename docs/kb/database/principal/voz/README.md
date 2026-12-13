---
type: db-module
id: principal/voz
database: principal
---
# Voz — dados

_Para que serve este grupo de tabelas, em uma ou duas frases._

<!-- kb:gen:begin -->
## Diagrama

Cada seta vai de quem aponta para quem é apontado ("pertence a"), com o campo que faz a ligação. Tabelas tracejadas são de outros módulos.

```mermaid
flowchart LR
  voice_presence["voice_presence"]
  users["users"]
  community_channels["community_channels"]
  voice_presence -->|"user_id"| users
  voice_presence -->|"channel_id"| community_channels
  classDef other stroke-dasharray:4 3,opacity:0.75
  class users,community_channels other
```

## Tabelas

| Tabela | O que é |
|---|---|
| [voice_presence](voice_presence.md) |  |

## Ligações

| Tabela | Ligação | Com | Pelo campo | Em palavras |
|---|---|---|---|---|
| [voice_presence](voice_presence.md) | pertence a | [users](../contas/users.md) | `user_id` | Cada registro de voice_presence aponta para um registro de users. Um registro de users pode ter vários de voice_presence. |
| [voice_presence](voice_presence.md) | pertence a | [community_channels](../comunidades/community_channels.md) | `channel_id` | Cada registro de voice_presence aponta para um registro de community_channels. Um registro de community_channels pode ter vários de voice_presence. |
<!-- kb:gen:end -->
