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

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Significado | Regras |
|---|---|---|---|
| id | uuid, obrigatório |  | chave |
| room_id | uuid, obrigatório |  |  |
| broadcaster_id | uuid, obrigatório |  | → [users](../contas/users.md) |
| stream_id | varchar(128), obrigatório |  |  |
| created_at | timestamptz, obrigatório |  | padrão `now()` |
| emailed_at | timestamptz |  |  |
| attempts | integer, obrigatório |  | padrão `0` |
| skipped_reason | varchar(120) |  |  |
| kind | varchar(20), obrigatório |  | padrão `'quality'` · `quality` Transmissão travou de forma sustentada · `watch_failed` Clicou em Assistir e a transmissão nunca abriu (desde 2026-11-12) · `connection` A chamada da própria pessoa ficou presa sem conexão (desde 2026-12-02) |

## Relacionamentos

- → [users](../contas/users.md) por `broadcaster_id`
- ← [stream_quality_report_parts](stream_quality_report_parts.md) aponta para esta tabela por `report_id`

## Índices
<!-- kb:audience technical -->

- `stream_quality_reports_broadcaster_id_stream_id_key` (broadcaster_id, stream_id) · único
- `idx_stream_quality_reports_pending` (created_at)
- `idx_stream_quality_reports_emailed` (emailed_at)

<details><summary>Origem</summary>

`backend/Data/Database.cs:352`
</details>
<!-- kb:gen:end -->

## Quem usa

| Fluxo | Operação |
|---|---|
| [Reconexão da chamada e reinício do backend](../../../flows/reconexao-da-chamada.md) | grava (passo 7) |
| [Relatório automático de problema (transmissão ruim, transmissão que não abriu, chamada presa)](../../../flows/relatorio-automatico-de-qualidade.md) | grava (passo 3); lê (passo 4) |
