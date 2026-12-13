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

## Ligações

```mermaid
flowchart LR
  approval_tokens["approval_tokens"]
  users["users"]
  approval_tokens -->|"user_id"| users
  classDef focus stroke-width:3px
  class approval_tokens focus
```

| Ligação | Tabela | Pelo campo | Em palavras |
|---|---|---|---|
| pertence a | [users](users.md) | `user_id` | Cada registro de approval_tokens aponta para um registro de users. Um registro de users pode ter vários de approval_tokens. |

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

- `idx_approval_tokens_user_id` (user_id)

_Origem:_ `backend/Data/Database.cs:67`
<!-- kb:gen:end -->

## Quem usa

| Fluxo | Operação |
|---|---|
| [Cadastro e aprovação da conta](../../../flows/cadastro-e-aprovacao.md) | grava (passo 2); lê/grava (passo 4) |
