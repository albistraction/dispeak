---
type: flow
id: recuperacao-de-senha
title: Recuperação de senha
module: contas
entrypoints: ["link Esqueceu sua senha?", "POST /api/auth/forgot-password", "link do e-mail #reset-password=", "POST /api/auth/reset-password"]
tables: [users, password_reset_tokens, sessions]
confidence: alta
---
# Recuperação de senha

## Em uma frase

Quem esqueceu a senha informa o e-mail, recebe um link válido por 30 minutos e escolhe uma senha nova; todas as sessões abertas são encerradas.

**Entrada:** e-mail; depois, o link e a senha nova · **Saída:** senha trocada e todos os aparelhos deslogados
**Dispara por:** "Esqueceu sua senha?" na tela de login

## Visão geral

```mermaid
sequenceDiagram
  actor Pessoa
  Pessoa->>Tela: Esqueceu sua senha? (e-mail)
  Tela->>API: POST /api/auth/forgot-password
  API->>Banco: conta aprovada com esse e-mail? pedido nos últimos 2 min?
  API->>Banco: grava password_reset_tokens (30 min)
  API->>Resend: e-mail "Redefina sua senha do Dispeak"
  API-->>Tela: 202 (mesma resposta exista ou não a conta)
  Pessoa->>Tela: abre o link e digita a senha nova
  Tela->>API: POST /api/auth/reset-password
  API->>Banco: consome o token, troca a senha, apaga sessions
  API-->>Tela: "Senha redefinida"
```

## Linha do tempo

### 1. Pedir o link

A resposta é sempre a mesma, exista ou não a conta ("Se existir uma conta aprovada com esse e-mail, enviaremos um link…"), para ninguém descobrir quais e-mails estão cadastrados. Só contas **aprovadas** recebem link. Se a pessoa já pediu há menos de 2 minutos, nada novo é enviado.

- **Entra:** e-mail · **Lê:** [users](../database/principal/contas/users.md), [password_reset_tokens](../database/principal/contas/password_reset_tokens.md) (pedido recente?)
- **Grava:** [password_reset_tokens](../database/principal/contas/password_reset_tokens.md) com o hash de um token aleatório, válido por 30 minutos
- **Sai:** 202; e-mail com o link `{FRONTEND_URL}/#reset-password={token}`
- **Dá errado quando:** e-mail inválido → 400; envio de e-mail não configurado → 503 "Recuperação por e-mail indisponível no momento"; mais de 6 pedidos por hora do mesmo IP → 429; falha no Resend → só registrada no log, a pessoa vê a mesma resposta 202
- <details><summary>Código</summary>

  `backend/Endpoints/AuthEndpoints.cs:53-71` · `AppDatabase.CreatePasswordResetTokenAsync` em `backend/Data/Database.cs:586-619` · e-mail em `backend/Integrations/EmailSender.cs:55-74` · limite em `backend/Configuration/ServiceRegistration.cs:94-96`
  </details>

### 2. Abrir o link

O token vem depois do `#` do endereço, parte que o navegador não envia a servidores. A tela abre direto em "Criar nova senha".

- <details><summary>Código</summary>

  `frontend/app/account-gate.tsx:19`, `:32`
  </details>

### 3. Gravar a senha nova

Numa transação: o token é consumido (só vale se não foi usado nem venceu), a senha é trocada (só em conta aprovada), **todas** as sessões da pessoa são apagadas e qualquer outro link de recuperação pendente dela é invalidado. A tela limpa o token do endereço e mostra "Senha redefinida — as sessões anteriores foram encerradas".

- **Entra:** token e senha nova (12–128 caracteres)
- **Grava:** [password_reset_tokens](../database/principal/contas/password_reset_tokens.md) (`used_at`), [users](../database/principal/contas/users.md) (hash, sal, iterações), apaga [sessions](../database/principal/contas/sessions.md)
- **Dá errado quando:** token inválido, vencido ou já usado → 400 "O link de recuperação é inválido, expirou ou já foi usado."; senha fora do tamanho → 400
- <details><summary>Código</summary>

  `backend/Endpoints/AuthEndpoints.cs:73-82` · `AppDatabase.ResetPasswordAsync` em `backend/Data/Database.cs:621-655` · tela `frontend/app/account-gate.tsx:86-91`, `:134`
  </details>

## Caminhos alternativos e erros

| Situação | O que acontece |
|---|---|
| E-mail não cadastrado ou conta pendente | Mesma resposta 202; nenhum e-mail sai |
| Segundo pedido em menos de 2 minutos | Mesma resposta 202; nenhum link novo |
| Vários links pedidos (com mais de 2 min entre eles) | Qualquer um vale até usar o primeiro; aí todos são invalidados |
| Link aberto depois de 30 minutos | Erro "inválido ou expirou"; é preciso pedir outro |

## Efeitos colaterais

Grava `password_reset_tokens`; atualiza a senha em `users`; apaga todas as `sessions` da pessoa; envia o e-mail de recuperação pelo Resend.

## Perguntas em aberto

- Não existe troca de senha com a pessoa logada; quem quer trocar precisa usar este fluxo. É intencional? (Procurei em `ProfileEndpoints.cs` e em `UpdateProfileRequest`.)
