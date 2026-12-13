---
type: db-module
id: principal/assistir-junto
database: principal
---
# Assistir junto — dados

_Para que serve este grupo de tabelas, em uma ou duas frases._

<!-- kb:gen:begin -->
## Diagrama

Cada seta vai de quem aponta para quem é apontado ("pertence a"), com o campo que faz a ligação. Tabelas tracejadas são de outros módulos.

```mermaid
flowchart LR
  filmesjr_progress["filmesjr_progress"]
  users["users"]
  filmesjr_progress -->|"updated_by"| users
  classDef other stroke-dasharray:4 3,opacity:0.75
  class users other
```

## Tabelas

| Tabela | O que é |
|---|---|
| [filmesjr_progress](filmesjr_progress.md) |  |

## Ligações

| Tabela | Ligação | Com | Pelo campo | Em palavras |
|---|---|---|---|---|
| [filmesjr_progress](filmesjr_progress.md) | pode pertencer a | [users](../contas/users.md) | `updated_by` | Cada registro de filmesjr_progress pode apontar para um registro de users. Um registro de users pode ter vários de filmesjr_progress. |
<!-- kb:gen:end -->
