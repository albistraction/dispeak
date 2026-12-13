---
type: flow
id: cadastro-e-aprovacao
title: Cadastro e aprovação da conta
module: contas
entrypoints: ["tela Pedir uma conta", "POST /api/auth/register", "GET /api/admin/pending", "POST /api/admin/approve", "GET /api/admin/approve-token (link do e-mail)"]
tables: [users, approval_tokens, sessions]
confidence: alta
---
# Cadastro e aprovação da conta

## Em uma frase

Uma pessoa pede uma conta; se for a primeira do sistema, vira administradora e já entra; senão, a conta fica pendente até o administrador aprovar pelo painel ou pelo link que recebe por e-mail.

**Entrada:** nome de exibição, @usuário, e-mail e senha · **Saída:** conta aprovada (e, para a primeira conta, já logada) ou conta pendente com e-mail ao administrador
**Dispara por:** formulário "Pedir uma conta" na tela de entrada; depois, o administrador no painel ou no link do e-mail

## Visão geral

```mermaid
sequenceDiagram
  actor Pessoa
  actor Admin as Administrador
  Pessoa->>Tela de entrada: Pedir uma conta
  Tela de entrada->>API: POST /api/auth/register
  API->>Banco: já existe administrador?
  alt primeira conta
    API->>Banco: grava users (admin, approved) e sessions
    API-->>Tela de entrada: 201, já logada
  else demais
    API->>Banco: grava users (member, pending) e approval_tokens
    API->>Resend: e-mail "Aprovar acesso de …" ao administrador
    API-->>Tela de entrada: 202 "Pedido enviado"
    Admin->>API: clica no link (ou aprova no painel)
    API->>Banco: users.status = approved
  end
```

## Linha do tempo

### 1. Validação do pedido

Os dados são normalizados (e-mail e @usuário em minúsculas, `@` inicial removido) e conferidos antes de tocar no banco. O limite de tentativas protege contra cadastro em massa: 12 pedidos por minuto por endereço IP, somados com login e redefinição de senha.

- **Entra:** nome (2–80 caracteres), @usuário (3–32: letras, números, ponto, hífen, sublinhado), e-mail válido, senha (12–128 caracteres)
- **Lê:** [users](../database/principal/contas/users.md) (o @usuário já existe?)
- **Dá errado quando:** dado fora da regra → 400 com a mensagem; @usuário em uso → 409 "Este @nome já está em uso."; excesso de tentativas → 429
- <details><summary>Código</summary>

  `backend/Endpoints/AuthEndpoints.cs:11-21` · limite "auth" em `backend/Configuration/ServiceRegistration.cs:91-93`
  </details>

### 2. Criação da conta

Numa transação serializável (para dois cadastros simultâneos não virarem dois administradores), o sistema confere se o e-mail já existe e se já há algum administrador. A primeira conta do sistema nasce **administradora e aprovada**; todas as outras nascem **membro e pendente**. A senha é guardada como PBKDF2-SHA256 com 310 mil iterações e sal aleatório, nunca em texto.

- **Lê:** [users](../database/principal/contas/users.md) (e-mail existe? há admin?)
- **Grava:** [users](../database/principal/contas/users.md) (`role`, `status`, `approved_at` só se aprovada)
- **Grava (se pendente):** [approval_tokens](../database/principal/contas/approval_tokens.md) com o hash de um token aleatório, válido por 7 dias
- **Dá errado quando:** e-mail já cadastrado → 409 "Este e-mail já possui uma conta."; corrida no @usuário → 409 pelo índice único
- <details><summary>Código</summary>

  `AppDatabase.RegisterAsync` · `backend/Data/Database.cs:402-461` · hash em `backend/Services/PasswordHasher.cs:7-15`
  </details>

### 3a. Primeira conta: entra direto

A administradora recém-criada ganha uma sessão na hora (ver [login e sessão](login-e-sessao.md), passo 3) e a tela abre o app.

- **Grava:** [sessions](../database/principal/contas/sessions.md) · **Sai:** 201 com o usuário e o cookie `circulo_session`
- <details><summary>Código</summary>

  `backend/Endpoints/AuthEndpoints.cs:28-33`
  </details>

### 3b. Demais contas: pedido ao administrador

O sistema procura o e-mail de um administrador aprovado e manda pelo Resend o e-mail "Aprovar acesso de {nome}" com um link para a API. A tela mostra "Pedido enviado: o administrador recebeu seu cadastro". Se o e-mail não estiver configurado (`RESEND_API_KEY`, `EMAIL_FROM`, `PUBLIC_API_URL`), a conta fica pendente do mesmo jeito e só o painel aprova.

- **Lê:** [users](../database/principal/contas/users.md) (e-mail do administrador)
- **Sai:** 202 `{status: "pending", emailSent}`; e-mail ao administrador
- **Dá errado quando:** e-mail não configurado ou falha no Resend → `emailSent: false`, sem erro para a pessoa
- <details><summary>Código</summary>

  `backend/Endpoints/AuthEndpoints.cs:35-37` · `EmailSender.SendApprovalAsync` em `backend/Integrations/EmailSender.cs:28-39` · tela `frontend/app/account-gate.tsx:93-95`, `:132`
  </details>

### 4. Aprovação

Há dois caminhos. **Pelo link do e-mail:** o token é consumido (marcado como usado) e a conta vira aprovada na mesma transação; o administrador vê uma página simples "Conta aprovada — {nome} já pode entrar no Dispeak". O link não exige login: quem tem o link aprova. **Pelo painel:** o administrador logado vê a lista de pendentes e aprova um a um.

- **Entra:** token do link, ou o id do usuário no painel
- **Lê/Grava:** [approval_tokens](../database/principal/contas/approval_tokens.md) (`used_at`), [users](../database/principal/contas/users.md) (`status = approved`, `approved_at`)
- **Sai:** página HTML de confirmação, ou 200 `{approved: true}` no painel
- **Dá errado quando:** link inválido, vencido ou já usado → página "Link inválido"; painel com usuário inexistente ou já aprovado → 404; quem não é administrador no painel → 403
- <details><summary>Código</summary>

  `backend/Endpoints/AdminEndpoints.cs:10-15`, `:28-41` · `AppDatabase.ApproveUserAsync`/`ApproveByTokenAsync` em `backend/Data/Database.cs:551-584` · painel `frontend/app/features/account/admin-panel.tsx:15-23`
  </details>

### 5. Primeiro acesso

A pessoa aprovada volta à tela e faz login normalmente ([login e sessão](login-e-sessao.md)). Enquanto pendente, o login responde "Sua conta ainda aguarda aprovação."

## Caminhos alternativos e erros

| Situação | O que acontece |
|---|---|
| E-mail não configurado no backend | A conta fica pendente; só o painel do administrador aprova |
| Link de aprovação vencido (mais de 7 dias) | Página "Link inválido"; o administrador ainda pode aprovar pelo painel |
| Administrador aprova pelo painel e depois clica no link | O link ainda consome o token e grava `approved_at` de novo; não muda nada para a pessoa |
| Dois cadastros ao mesmo tempo num sistema vazio | A transação serializável garante um só administrador; suposição: o outro pedido falha com erro 500 (conflito de serialização, não tratado no código) e a pessoa precisa enviar de novo, quando vira pendente |
| Recusar um pedido | Não existe: não há rota para recusar nem para desativar; o pedido fica pendente |

## Efeitos colaterais

Grava `users` e `approval_tokens` (ou `sessions`, na primeira conta); envia o e-mail de aprovação pelo Resend; atualiza `users.status` e `approval_tokens.used_at` na aprovação.

## Perguntas em aberto

- O status `disabled` existe no banco e o login o trata ("Conta desativada."), mas nenhum código grava esse valor (busquei `'disabled'` e `"disabled"` em `backend/`). Como uma conta é desativada hoje: só direto no banco?
- Não há como recusar um pedido; pendentes ficam para sempre na lista. É intencional?
- O e-mail de aprovação vai para "um" administrador aprovado (`LIMIT 1`, sem ordem definida). Com mais de um administrador, qual deveria receber?
