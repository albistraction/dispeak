---
type: db-module
id: principal/transmissao
database: principal
---
# Transmissão — dados

_Para que serve este grupo de tabelas, em uma ou duas frases._

<!-- kb:gen:begin -->
## Diagrama

```mermaid
erDiagram
  users ||--o{ stream_quality_reports : "broadcaster_id"
  stream_quality_reports ||--o{ stream_quality_report_parts : "report_id"
  users ||--o{ stream_quality_report_parts : "author_id"
  stream_quality_reports {
    uuid id PK
    uuid broadcaster_id FK
  }
  stream_quality_report_parts {
    uuid id PK
    uuid report_id FK
    uuid author_id FK
  }
  users {
    uuid id PK
  }
```

## Tabelas

| Tabela | O que é |
|---|---|
| [stream_quality_reports](stream_quality_reports.md) |  |
| [stream_quality_report_parts](stream_quality_report_parts.md) |  |
<!-- kb:gen:end -->
