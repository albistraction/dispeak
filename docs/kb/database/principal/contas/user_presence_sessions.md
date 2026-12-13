---
type: table
id: user_presence_sessions
database: principal
module: contas
---
# user_presence_sessions

## Em uma frase

Uma linha por aba ou aparelho aberto de uma pessoa, usada para calcular se ela está online ou ausente. Recebe sinal de vida periódico; sem sinal por 90 segundos a aba conta como fechada, e linhas sem sinal há mais de um dia são apagadas.

<!-- kb:gen:begin -->
**Chave:** `session_id` · **Módulo:** [Contas e acesso](README.md) · **Banco:** [principal](../README.md)

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Significado | Regras |
|---|---|---|---|
| session_id | uuid, obrigatório |  | chave |
| user_id | uuid, obrigatório |  | → [users](users.md) |
| last_activity_at | timestamptz, obrigatório |  |  |
| last_seen | timestamptz, obrigatório |  | padrão `now()` |
| created_at | timestamptz, obrigatório |  | padrão `now()` |

## Relacionamentos

- → [users](users.md) por `user_id`

## Índices
<!-- kb:audience technical -->

- `idx_user_presence_sessions_user` (user_id, last_seen DESC)
- `idx_user_presence_sessions_expiry` (last_seen)

<details><summary>Origem</summary>

`backend/Data/Database.cs:269`
</details>
<!-- kb:gen:end -->

## Quem usa

_Nenhum fluxo documentado nesta base toca esta tabela ainda. Veja os pendentes no [inventário](../../../_inventario.md)._
