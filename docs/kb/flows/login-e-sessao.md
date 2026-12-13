---
type: flow
id: login-e-sessao
title: Login, sessão e saída
module: contas
entrypoints: ["tela de login", "POST /api/auth/login", "GET /api/auth/me", "POST /api/auth/logout", "POST /api/auth/logout-all", "job SessionCleanupService (a cada hora)"]
tables: [users, sessions]
confidence: alta
---
# Login, sessão e saída

## Em uma frase

A pessoa entra com e-mail e senha e recebe uma sessão de 30 dias num cookie; cada pedido seguinte ao backend é reconhecido por essa sessão, que termina no logout, em "sair de todos os dispositivos", na redefinição de senha ou no vencimento.

**Entrada:** e-mail e senha · **Saída:** cookie de sessão `circulo_session` e o perfil da pessoa
**Dispara por:** botão "Entrar"; a cada abertura do app, a checagem `GET /api/auth/me`; a limpeza automática de hora em hora

## Visão geral

```mermaid
sequenceDiagram
  actor Pessoa
  Pessoa->>Tela de entrada: e-mail e senha
  Tela de entrada->>API: POST /api/auth/login
  API->>Banco: busca users por e-mail
  API->>API: confere a senha (PBKDF2)
  API->>Banco: grava sessions (hash do token, 30 dias)
  API-->>Tela de entrada: cookie circulo_session + usuário
  Note over Tela de entrada,API: cada pedido seguinte leva o cookie
  Pessoa->>API: POST /api/auth/logout
  API->>Banco: apaga a sessão
  loop a cada hora
    Job->>Banco: apaga sessões vencidas
  end
```

## Linha do tempo

### 1. Abrir o app

Ao abrir, a tela pergunta ao backend quem está logado. Sem sessão válida, mostra o formulário de entrada.

- **Entra:** cookie, se houver · **Lê:** [sessions](../database/principal/contas/sessions.md) + [users](../database/principal/contas/users.md)
- **Sai:** 200 com o usuário, ou 401
- <details><summary>Código</summary>

  `frontend/app/account-gate.tsx:61` · `backend/Endpoints/AuthEndpoints.cs:104-108`
  </details>

### 2. Conferir e-mail e senha

O e-mail é posto em minúsculas e procurado; a senha é conferida contra o hash guardado. A resposta para e-mail inexistente e senha errada é a mesma (401, "E-mail ou senha incorretos." na tela), para não revelar quais e-mails têm conta. Só conta **aprovada** entra.

- **Entra:** e-mail, senha · **Lê:** [users](../database/principal/contas/users.md) (hash, sal, iterações, status)
- **Dá errado quando:** credencial errada → 401; conta pendente → 403 "Sua conta ainda aguarda aprovação."; outro status → 403 "Conta desativada."; mais de 12 tentativas por minuto do mesmo IP → 429
- <details><summary>Código</summary>

  `backend/Endpoints/AuthEndpoints.cs:40-47` · `PasswordHasher.Verify` em `backend/Services/PasswordHasher.cs`
  </details>

### 3. Criar a sessão

O backend gera um token aleatório de 32 bytes, guarda só o hash SHA-256 dele e devolve o token num cookie `HttpOnly` (o JavaScript da página não lê), `Secure` e `SameSite=None` em HTTPS, válido por 30 dias. Cada aparelho ou navegador tem a própria sessão.

- **Grava:** [sessions](../database/principal/contas/sessions.md) (`token_hash`, `user_id`, `expires_at` = agora + 30 dias)
- **Sai:** cookie `circulo_session` e o perfil público (sem dados de senha)
- <details><summary>Código</summary>

  `AppDatabase.CreateSessionAsync` em `backend/Data/Database.cs:476-487` · cookie em `backend/Endpoints/EndpointSupport.cs:57-64`
  </details>

### 4. Usar a sessão

Todo pedido autenticado lê o cookie e procura a sessão: ela só vale se não venceu **e** a conta continua aprovada. Não há renovação: depois de 30 dias a pessoa entra de novo.

- **Lê:** [sessions](../database/principal/contas/sessions.md) junto com [users](../database/principal/contas/users.md)
- **Dá errado quando:** sessão vencida, apagada ou conta não aprovada → 401 e a tela volta ao login
- <details><summary>Código</summary>

  `EndpointSupport.CurrentUser` em `backend/Endpoints/EndpointSupport.cs:7-8` · `AppDatabase.GetSessionUserAsync` em `backend/Data/Database.cs:489-500`
  </details>

### 5. Sair

**Sair** apaga só a sessão deste aparelho. **Sair de todos os dispositivos** apaga todas as sessões da pessoa, inclusive a atual (pensado para suspeita de conta comprometida). Os dois apagam o cookie.

- **Grava:** apaga linhas de [sessions](../database/principal/contas/sessions.md) · **Sai:** 204, ou 200 `{sessionsRemoved}`
- <details><summary>Código</summary>

  `backend/Endpoints/AuthEndpoints.cs:84-102` · `backend/Data/Database.cs:514-532`
  </details>

### 6. Limpeza automática

Sessão vencida já não autentica, mas continuava no banco. Desde uma auditoria de 2026-10-15, uma tarefa em segundo plano apaga as vencidas na subida do backend e depois a cada hora.

- **Grava:** apaga de [sessions](../database/principal/contas/sessions.md) onde `expires_at < now()`
- <details><summary>Código</summary>

  `backend/Services/SessionCleanupService.cs:9-22` · `backend/Data/Database.cs:502-510`
  </details>

## Caminhos alternativos e erros

| Situação | O que acontece |
|---|---|
| Senha redefinida | Todas as sessões da pessoa são apagadas ([recuperação de senha](recuperacao-de-senha.md)) |
| Muitas tentativas de login | 429 por um minuto, contado por IP e somado a cadastro e redefinição |
| Backend reinicia | Sessões continuam (estão no banco) |
| Acesso local sem HTTPS | Cookie sem `Secure` e com `SameSite=Lax`, para funcionar em `localhost` |

## Efeitos colaterais

Grava e apaga `sessions`; define e apaga o cookie `circulo_session`. Nenhum e-mail é enviado no login.

## Perguntas em aberto

- A sessão não é renovada com o uso: quem usa todo dia precisa entrar de novo a cada 30 dias. É intencional? (Procurei renovação em `GetSessionUserAsync` e `EndpointSupport`, sem achar.)
- O limite de tentativas é por IP, não por conta. Pessoas atrás do mesmo IP (mesma rede) dividem as 12 tentativas por minuto.
