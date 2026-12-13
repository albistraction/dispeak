---
type: table
id: private_calls
database: principal
module: social
---
# private_calls

## Em uma frase

Uma linha por chamada privada numa conversa direta. Nasce tocando; vira atendida, recusada ou encerrada. Chamada que toca por mais de 60 segundos é encerrada quando alguém consulta, e ligar de novo encerra a chamada anterior de quem liga.

<!-- kb:gen:begin -->
**Chave:** `id` · **Módulo:** [Social](README.md) · **Banco:** [principal](../README.md)

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Significado | Regras |
|---|---|---|---|
| id | uuid, obrigatório |  | chave |
| conversation_id | uuid, obrigatório |  | → [direct_conversations](direct_conversations.md) |
| caller_id | uuid, obrigatório |  | → [users](../contas/users.md) |
| callee_id | uuid, obrigatório |  | → [users](../contas/users.md) |
| status | varchar(20), obrigatório |  | `ringing` Tocando, esperando resposta · `accepted` Atendida · `rejected` Recusada · `ended` Encerrada |
| created_at | timestamptz, obrigatório |  | padrão `now()` |
| answered_at | timestamptz |  |  |
| ended_at | timestamptz |  |  |

## Relacionamentos

- → [direct_conversations](direct_conversations.md) por `conversation_id`
- → [users](../contas/users.md) por `caller_id`
- → [users](../contas/users.md) por `callee_id`

## Índices
<!-- kb:audience technical -->

- `idx_private_calls_participants` (caller_id, callee_id, status, created_at DESC)

<details><summary>Origem</summary>

`backend/Data/Database.cs:200`
</details>
<!-- kb:gen:end -->

## Quem usa

| Fluxo | Operação |
|---|---|
| [Chamada privada](../../../flows/chamada-privada.md) | grava (passo 1); lê (passo 2); grava (passo 3); grava (passo 4); grava (passo 5) |
