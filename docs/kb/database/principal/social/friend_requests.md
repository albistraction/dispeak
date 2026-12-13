---
type: table
id: friend_requests
database: principal
module: social
---
# friend_requests

## Em uma frase

Uma linha por pedido de amizade. Nasce pendente; aceito, vira a própria amizade; desfazer a amizade apaga a linha. Entre duas pessoas só pode haver um pedido pendente ou aceito.

<!-- kb:gen:begin -->
**Chave:** `id` · **Módulo:** [Social](README.md) · **Banco:** [principal](../README.md)

## Ligações

```mermaid
flowchart LR
  friend_requests["friend_requests"]
  users["users"]
  friend_requests -->|"sender_id"| users
  friend_requests -->|"receiver_id"| users
  classDef focus stroke-width:3px
  class friend_requests focus
```

| Ligação | Tabela | Pelo campo | Em palavras |
|---|---|---|---|
| pertence a | [users](../contas/users.md) | `sender_id` | Cada registro de friend_requests aponta para um registro de users. Um registro de users pode ter vários de friend_requests. |
| pertence a | [users](../contas/users.md) | `receiver_id` | Cada registro de friend_requests aponta para um registro de users. Um registro de users pode ter vários de friend_requests. |

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Obrigatória | Detalhes |
|---|---|---|---|
| `id` | uuid | sim | 🔑 chave primária |
| `sender_id` | uuid | sim | liga com [users](../contas/users.md) |
| `receiver_id` | uuid | sim | liga com [users](../contas/users.md) |
| `status` | varchar(20) | sim | `pending` Pedido enviado, sem resposta · `accepted` Aceito: as duas pessoas são amigas · `rejected` Recusado |
| `created_at` | timestamptz | sim | padrão `now()` |
| `responded_at` | timestamptz | não |  |

## Índices
<!-- kb:audience technical -->

- `idx_friend_pair` (LEAST(sender_id::text,receiver_id::text), GREATEST(sender_id::text,receiver_id::text)) · único
- `idx_friend_requests_receiver` (receiver_id, status, created_at)

_Origem:_ `backend/Data/Database.cs:145`
<!-- kb:gen:end -->

## Quem usa

| Fluxo | Operação |
|---|---|
| [Chamada privada](../../../flows/chamada-privada.md) | lê (passo 1) |
| [Entrar na chamada e conectar a voz](../../../flows/entrar-na-chamada-de-voz.md) | lê (passo 2) |
