---
type: table
id: password_reset_tokens
database: principal
module: contas
---
# password_reset_tokens

## Em uma frase

Uma linha por pedido de "esqueci a senha". Vale 30 minutos e é de uso único; um mesmo usuário só pode pedir um novo link a cada 2 minutos.

<!-- kb:gen:begin -->
**Chave:** `token_hash` · **Módulo:** [Contas e acesso](README.md) · **Banco:** [principal](../README.md)

## Ligações

```mermaid
flowchart LR
  password_reset_tokens["password_reset_tokens"]
  users["users"]
  password_reset_tokens -->|"user_id"| users
  classDef focus stroke-width:3px
  class password_reset_tokens focus
```

| Ligação | Tabela | Pelo campo | Em palavras |
|---|---|---|---|
| pertence a | [users](users.md) | `user_id` | Cada registro de password_reset_tokens aponta para um registro de users. Um registro de users pode ter vários de password_reset_tokens. |

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Obrigatória | Detalhes |
|---|---|---|---|
| `token_hash` | char(64) | sim | 🔒 sensível · 🔑 chave primária |
| `user_id` | uuid | sim | liga com [users](users.md) |
| `expires_at` | timestamptz | sim |  |
| `used_at` | timestamptz | não |  |
| `created_at` | timestamptz | sim | padrão `now()` |

## Índices
<!-- kb:audience technical -->

- `idx_password_reset_tokens_user` (user_id, created_at DESC)
- `idx_password_reset_tokens_expiry` (expires_at)

_Origem:_ `backend/Data/Database.cs:300`
<!-- kb:gen:end -->

## Quem usa

| Fluxo | Operação |
|---|---|
| [Recuperação de senha](../../../flows/recuperacao-de-senha.md) | lê (passo 1); grava (passo 1); grava (passo 3) |
