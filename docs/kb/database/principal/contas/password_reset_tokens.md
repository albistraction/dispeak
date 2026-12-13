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

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Significado | Regras |
|---|---|---|---|
| token_hash | char(64), obrigatório | 🔒  | chave |
| user_id | uuid, obrigatório |  | → [users](users.md) |
| expires_at | timestamptz, obrigatório |  |  |
| used_at | timestamptz |  |  |
| created_at | timestamptz, obrigatório |  | padrão `now()` |

## Relacionamentos

- → [users](users.md) por `user_id`

## Índices
<!-- kb:audience technical -->

- `idx_password_reset_tokens_user` (user_id, created_at DESC)
- `idx_password_reset_tokens_expiry` (expires_at)

<details><summary>Origem</summary>

`backend/Data/Database.cs:300`
</details>
<!-- kb:gen:end -->

## Quem usa

| Fluxo | Operação |
|---|---|
| [Recuperação de senha](../../../flows/recuperacao-de-senha.md) | lê (passo 1); grava (passo 1); grava (passo 3) |
