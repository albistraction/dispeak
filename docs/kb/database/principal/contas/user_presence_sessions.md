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

## Ligações

```mermaid
flowchart LR
  user_presence_sessions["user_presence_sessions"]
  users["users"]
  user_presence_sessions -->|"user_id"| users
  classDef focus stroke-width:3px
  class user_presence_sessions focus
```

| Ligação | Tabela | Pelo campo | Em palavras |
|---|---|---|---|
| pertence a | [users](users.md) | `user_id` | Cada registro de user_presence_sessions aponta para um registro de users. Um registro de users pode ter vários de user_presence_sessions. |

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Obrigatória | Detalhes |
|---|---|---|---|
| `session_id` | uuid | sim | 🔑 chave primária |
| `user_id` | uuid | sim | liga com [users](users.md) |
| `last_activity_at` | timestamptz | sim |  |
| `last_seen` | timestamptz | sim | padrão `now()` |
| `created_at` | timestamptz | sim | padrão `now()` |

## Índices
<!-- kb:audience technical -->

- `idx_user_presence_sessions_user` (user_id, last_seen DESC)
- `idx_user_presence_sessions_expiry` (last_seen)

_Origem:_ `backend/Data/Database.cs:269`
<!-- kb:gen:end -->

## Quem usa

_Nenhum fluxo documentado nesta base toca esta tabela ainda. Veja os pendentes no [inventário](../../../_inventario.md)._
