---
type: db-module
id: principal/assistir-junto
database: principal
---
# Assistir junto — dados

_Para que serve este grupo de tabelas, em uma ou duas frases._

<!-- kb:gen:begin -->
## Diagrama

```mermaid
erDiagram
  users ||--o{ filmesjr_progress : "updated_by"
  filmesjr_progress {
    uuid room_id PK
    varchar_160_ title_id PK
    uuid updated_by FK
  }
  users {
    uuid id PK
  }
```

## Tabelas

| Tabela | O que é |
|---|---|
| [filmesjr_progress](filmesjr_progress.md) |  |
<!-- kb:gen:end -->
