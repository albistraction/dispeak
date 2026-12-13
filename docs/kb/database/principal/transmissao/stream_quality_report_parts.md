---
type: table
id: stream_quality_report_parts
database: principal
module: transmissao
---
# stream_quality_report_parts

## Em uma frase

Uma linha por parte de um relatório de qualidade: o log de estatísticas de quem assistia ou de quem transmitia. Nunca contém imagem, som, IP ou candidato ICE.

<!-- kb:gen:begin -->
**Chave:** `id` · **Módulo:** [Transmissão](README.md) · **Banco:** [principal](../README.md)

## Ligações

```mermaid
flowchart LR
  stream_quality_report_parts["stream_quality_report_parts"]
  stream_quality_reports["stream_quality_reports"]
  users["users"]
  stream_quality_report_parts -->|"report_id"| stream_quality_reports
  stream_quality_report_parts -->|"author_id"| users
  classDef focus stroke-width:3px
  class stream_quality_report_parts focus
```

| Ligação | Tabela | Pelo campo | Em palavras |
|---|---|---|---|
| pertence a | [stream_quality_reports](stream_quality_reports.md) | `report_id` | Cada registro de stream_quality_report_parts aponta para um registro de stream_quality_reports. Um registro de stream_quality_reports pode ter vários de stream_quality_report_parts. |
| pertence a | [users](../contas/users.md) | `author_id` | Cada registro de stream_quality_report_parts aponta para um registro de users. Um registro de users pode ter vários de stream_quality_report_parts. |

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Obrigatória | Detalhes |
|---|---|---|---|
| `id` | uuid | sim | 🔑 chave primária |
| `report_id` | uuid | sim | liga com [stream_quality_reports](stream_quality_reports.md) |
| `author_id` | uuid | sim | liga com [users](../contas/users.md) |
| `role` | varchar(10) | sim | `viewer` Parte enviada por quem assistia · `sender` Parte enviada por quem transmitia (ou pela própria pessoa, no caso connection) |
| `client_report_id` | varchar(64) | sim |  |
| `summary` | varchar(1000) | sim |  |
| `log` | text | sim |  |
| `created_at` | timestamptz | sim | padrão `now()` |

## Índices
<!-- kb:audience technical -->

- `stream_quality_report_parts_report_id_author_id_role_key` (report_id, author_id, role) · único

_Origem:_ `backend/Data/Database.cs:367`
<!-- kb:gen:end -->

## Quem usa

| Fluxo | Operação |
|---|---|
| [Relatório automático de problema (transmissão ruim, transmissão que não abriu, chamada presa)](../../../flows/relatorio-automatico-de-qualidade.md) | grava (passo 3); lê (passo 4) |
