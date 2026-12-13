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

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Significado | Regras |
|---|---|---|---|
| id | uuid, obrigatório |  | chave |
| report_id | uuid, obrigatório |  | → [stream_quality_reports](stream_quality_reports.md) |
| author_id | uuid, obrigatório |  | → [users](../contas/users.md) |
| role | varchar(10), obrigatório |  | `viewer` Parte enviada por quem assistia · `sender` Parte enviada por quem transmitia (ou pela própria pessoa, no caso connection) |
| client_report_id | varchar(64), obrigatório |  |  |
| summary | varchar(1000), obrigatório |  |  |
| log | text, obrigatório |  |  |
| created_at | timestamptz, obrigatório |  | padrão `now()` |

## Relacionamentos

- → [stream_quality_reports](stream_quality_reports.md) por `report_id`
- → [users](../contas/users.md) por `author_id`

## Índices
<!-- kb:audience technical -->

- `stream_quality_report_parts_report_id_author_id_role_key` (report_id, author_id, role) · único

<details><summary>Origem</summary>

`backend/Data/Database.cs:367`
</details>
<!-- kb:gen:end -->

## Quem usa

| Fluxo | Operação |
|---|---|
| [Relatório automático de problema (transmissão ruim, transmissão que não abriu, chamada presa)](../../../flows/relatorio-automatico-de-qualidade.md) | grava (passo 3); lê (passo 4) |
