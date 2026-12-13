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

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Significado | Regras |
|---|---|---|---|
| id | uuid, obrigatório |  | chave |
| sender_id | uuid, obrigatório |  | → [users](../contas/users.md) |
| receiver_id | uuid, obrigatório |  | → [users](../contas/users.md) |
| status | varchar(20), obrigatório |  | `pending` Pedido enviado, sem resposta · `accepted` Aceito: as duas pessoas são amigas · `rejected` Recusado |
| created_at | timestamptz, obrigatório |  | padrão `now()` |
| responded_at | timestamptz |  |  |

## Relacionamentos

- → [users](../contas/users.md) por `sender_id`
- → [users](../contas/users.md) por `receiver_id`

## Índices
<!-- kb:audience technical -->

- `idx_friend_pair` (LEAST(sender_id::text,receiver_id::text), GREATEST(sender_id::text,receiver_id::text)) · único
- `idx_friend_requests_receiver` (receiver_id, status, created_at)

<details><summary>Origem</summary>

`backend/Data/Database.cs:145`
</details>
<!-- kb:gen:end -->

## Quem usa

| Fluxo | Operação |
|---|---|
| [Chamada privada](../../../flows/chamada-privada.md) | lê (passo 1) |
| [Entrar na chamada e conectar a voz](../../../flows/entrar-na-chamada-de-voz.md) | lê (passo 2) |
