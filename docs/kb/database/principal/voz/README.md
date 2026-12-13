---
type: db-module
id: principal/voz
database: principal
---
# Voz — dados

_Para que serve este grupo de tabelas, em uma ou duas frases._

<!-- kb:gen:begin -->
## Diagrama

```mermaid
erDiagram
  users ||--o{ voice_presence : "user_id"
  community_channels ||--o{ voice_presence : "channel_id"
  voice_presence {
    uuid user_id PK
    uuid channel_id FK
  }
  users {
    uuid id PK
  }
  community_channels {
    uuid id PK
    uuid server_id FK
    uuid created_by FK
  }
```

## Tabelas

| Tabela | O que é |
|---|---|
| [voice_presence](voice_presence.md) |  |
<!-- kb:gen:end -->
