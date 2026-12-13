---
type: db-module
id: principal/transmissao
database: principal
---
# Transmissão — dados

_Para que serve este grupo de tabelas, em uma ou duas frases._

<!-- kb:gen:begin -->
## Diagrama

Cada seta vai de quem aponta para quem é apontado ("pertence a"), com o campo que faz a ligação. Tabelas tracejadas são de outros módulos.

```mermaid
flowchart LR
  stream_quality_reports["stream_quality_reports"]
  stream_quality_report_parts["stream_quality_report_parts"]
  users["users"]
  stream_quality_reports -->|"broadcaster_id"| users
  stream_quality_report_parts -->|"report_id"| stream_quality_reports
  stream_quality_report_parts -->|"author_id"| users
  classDef other stroke-dasharray:4 3,opacity:0.75
  class users other
```

## Tabelas

| Tabela | O que é |
|---|---|
| [stream_quality_reports](stream_quality_reports.md) |  |
| [stream_quality_report_parts](stream_quality_report_parts.md) |  |

## Ligações

| Tabela | Ligação | Com | Pelo campo | Em palavras |
|---|---|---|---|---|
| [stream_quality_reports](stream_quality_reports.md) | pertence a | [users](../contas/users.md) | `broadcaster_id` | Cada registro de stream_quality_reports aponta para um registro de users. Um registro de users pode ter vários de stream_quality_reports. |
| [stream_quality_report_parts](stream_quality_report_parts.md) | pertence a | [stream_quality_reports](stream_quality_reports.md) | `report_id` | Cada registro de stream_quality_report_parts aponta para um registro de stream_quality_reports. Um registro de stream_quality_reports pode ter vários de stream_quality_report_parts. |
| [stream_quality_report_parts](stream_quality_report_parts.md) | pertence a | [users](../contas/users.md) | `author_id` | Cada registro de stream_quality_report_parts aponta para um registro de users. Um registro de users pode ter vários de stream_quality_report_parts. |
<!-- kb:gen:end -->
