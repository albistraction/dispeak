---
type: table
id: sessions
database: principal
module: contas
---
# sessions

## Em uma frase

Uma linha por login ativo (um navegador ou app conectado). Nasce no login, vale 30 dias e morre no logout, na troca de senha (as outras sessões caem) ou na limpeza de hora em hora das vencidas. Guarda só o hash do token do cookie, nunca o token.

<!-- kb:gen:begin -->
**Chave:** `token_hash` · **Módulo:** [Contas e acesso](README.md) · **Banco:** [principal](../README.md)

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Significado | Regras |
|---|---|---|---|
| token_hash | char(64), obrigatório | 🔒  | chave |
| user_id | uuid, obrigatório |  | → [users](users.md) |
| expires_at | timestamptz, obrigatório |  |  |
| created_at | timestamptz, obrigatório |  | padrão `now()` |

## Relacionamentos

- → [users](users.md) por `user_id`

## Índices
<!-- kb:audience technical -->

- `idx_sessions_user_id` (user_id)
- `idx_sessions_expires_at` (expires_at)

<details><summary>Origem</summary>

`backend/Data/Database.cs:59`
</details>
<!-- kb:gen:end -->

## Quem usa

| Fluxo | Operação |
|---|---|
| [Abrir o app (página inicial ou app, configuração de conexão)](../../../flows/abrir-o-app.md) | lê (passo 4) |
| [Cadastro e aprovação da conta](../../../flows/cadastro-e-aprovacao.md) | grava (passo 3a) |
| [Canal de tempo real do workspace](../../../flows/canal-de-tempo-real-do-workspace.md) | lê (passo 1) |
| [Login, sessão e saída](../../../flows/login-e-sessao.md) | lê (passo 1); grava (passo 3); lê (passo 4); grava (passo 5); grava (passo 6) |
| [Recuperação de senha](../../../flows/recuperacao-de-senha.md) | grava (passo 3) |
