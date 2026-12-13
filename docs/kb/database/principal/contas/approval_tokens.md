---
type: table
id: approval_tokens
database: principal
module: contas
---
# approval_tokens

## Em uma frase

Uma linha por link de aprovação de cadastro enviado por e-mail ao administrador. Vale 7 dias e é de uso único: quando usado, `used_at` é preenchido.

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

- `idx_approval_tokens_user_id` (user_id)

<details><summary>Origem</summary>

`backend/Data/Database.cs:67`
</details>
<!-- kb:gen:end -->

## Quem usa

| Fluxo | Operação |
|---|---|
| [Cadastro e aprovação da conta](../../../flows/cadastro-e-aprovacao.md) | grava (passo 2); lê/grava (passo 4) |
