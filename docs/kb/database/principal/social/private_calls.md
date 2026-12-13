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

## Ligações

```mermaid
flowchart LR
  private_calls["private_calls"]
  direct_conversations["direct_conversations"]
  users["users"]
  private_calls -->|"conversation_id"| direct_conversations
  private_calls -->|"caller_id"| users
  private_calls -->|"callee_id"| users
  classDef focus stroke-width:3px
  class private_calls focus
```

| Ligação | Tabela | Pelo campo | Em palavras |
|---|---|---|---|
| pertence a | [direct_conversations](direct_conversations.md) | `conversation_id` | Cada registro de private_calls aponta para um registro de direct_conversations. Um registro de direct_conversations pode ter vários de private_calls. |
| pertence a | [users](../contas/users.md) | `caller_id` | Cada registro de private_calls aponta para um registro de users. Um registro de users pode ter vários de private_calls. |
| pertence a | [users](../contas/users.md) | `callee_id` | Cada registro de private_calls aponta para um registro de users. Um registro de users pode ter vários de private_calls. |

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Obrigatória | Detalhes |
|---|---|---|---|
| `id` | uuid | sim | 🔑 chave primária |
| `conversation_id` | uuid | sim | liga com [direct_conversations](direct_conversations.md) |
| `caller_id` | uuid | sim | liga com [users](../contas/users.md) |
| `callee_id` | uuid | sim | liga com [users](../contas/users.md) |
| `status` | varchar(20) | sim | `ringing` Tocando, esperando resposta · `accepted` Atendida · `rejected` Recusada · `ended` Encerrada |
| `created_at` | timestamptz | sim | padrão `now()` |
| `answered_at` | timestamptz | não |  |
| `ended_at` | timestamptz | não |  |

## Índices
<!-- kb:audience technical -->

- `idx_private_calls_participants` (caller_id, callee_id, status, created_at DESC)

_Origem:_ `backend/Data/Database.cs:200`
<!-- kb:gen:end -->

## Quem usa

| Fluxo | Operação |
|---|---|
| [Chamada privada](../../../flows/chamada-privada.md) | grava (passo 1); lê (passo 2); grava (passo 3); grava (passo 4); grava (passo 5) |
