---
type: table
id: stream_quality_reports
database: principal
module: transmissao
---
# stream_quality_reports

## Em uma frase

Uma linha por relatório automático de problema: transmissão que travou, transmissão que não abriu ou chamada presa reconectando. Nasce com a primeira parte enviada e termina quando o e-mail é enviado (`emailed_at`) ou pulado pelo limite diário (`skipped_reason`).

<!-- kb:gen:begin -->
**Chave:** `id` · **Módulo:** [Transmissão](README.md) · **Banco:** [principal](../README.md)

## Ligações

```mermaid
flowchart LR
  stream_quality_reports["stream_quality_reports"]
  users["users"]
  stream_quality_report_parts["stream_quality_report_parts"]
  stream_quality_reports -->|"broadcaster_id"| users
  stream_quality_report_parts -->|"report_id"| stream_quality_reports
  classDef focus stroke-width:3px
  class stream_quality_reports focus
```

| Ligação | Tabela | Pelo campo | Em palavras |
|---|---|---|---|
| pertence a | [users](../contas/users.md) | `broadcaster_id` | Cada registro de stream_quality_reports aponta para um registro de users. Um registro de users pode ter vários de stream_quality_reports. |
| tem vários | [stream_quality_report_parts](stream_quality_report_parts.md) | `report_id` | Um registro de stream_quality_reports pode ter vários registros de stream_quality_report_parts ligados a ele. |

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Obrigatória | Detalhes |
|---|---|---|---|
| `id` | uuid | sim | 🔑 chave primária |
| `room_id` | uuid | sim |  |
| `broadcaster_id` | uuid | sim | liga com [users](../contas/users.md) |
| `stream_id` | varchar(128) | sim |  |
| `created_at` | timestamptz | sim | padrão `now()` |
| `emailed_at` | timestamptz | não |  |
| `attempts` | integer | sim | padrão `0` |
| `skipped_reason` | varchar(120) | não |  |
| `kind` | varchar(20) | sim | padrão `'quality'` · `quality` Transmissão travou de forma sustentada · `watch_failed` Clicou em Assistir e a transmissão nunca abriu (desde 2026-11-12) · `connection` A chamada da própria pessoa ficou presa sem conexão (desde 2026-12-02) |

## Índices
<!-- kb:audience technical -->

- `stream_quality_reports_broadcaster_id_stream_id_key` (broadcaster_id, stream_id) · único
- `idx_stream_quality_reports_pending` (created_at)
- `idx_stream_quality_reports_emailed` (emailed_at)

_Origem:_ `backend/Data/Database.cs:352`
<!-- kb:gen:end -->

## Quem usa

| Fluxo | Operação |
|---|---|
| [Reconexão da chamada e reinício do backend](../../../flows/reconexao-da-chamada.md) | grava (passo 7) |
| [Relatório automático de problema (transmissão ruim, transmissão que não abriu, chamada presa)](../../../flows/relatorio-automatico-de-qualidade.md) | grava (passo 3); lê (passo 4) |
