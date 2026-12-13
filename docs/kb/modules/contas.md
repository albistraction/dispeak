---
type: module
id: contas
title: Contas e acesso
covers:
  - backend/Endpoints/AuthEndpoints.cs
  - backend/Endpoints/AdminEndpoints.cs
  - backend/Endpoints/ProfileEndpoints.cs
  - backend/Services/PasswordHasher.cs
  - backend/Services/SessionCleanupService.cs
  - frontend/app/page.tsx
  - frontend/app/account-gate.tsx
  - frontend/app/features/account/**
  - frontend/app/workspace-client/profile-*.tsx
  - tests/backend/PasswordHasherTests.cs
  - tests/image-crop-dialog.test.mjs
owners: [albistraction]
---
# Contas e acesso

## O que faz

Controla quem entra no Dispeak e como cada pessoa aparece para as outras.

Cuida do cadastro (que fica pendente até um administrador aprovar), do login e da sessão, da recuperação de senha por e-mail (não há troca de senha com a pessoa logada), do perfil (nome de exibição, avatar, banner, bio, cor) e do status de presença escolhido pela pessoa. O painel do administrador também fica aqui.

## Regras de negócio

- A primeira conta criada vira administradora e já entra aprovada; as seguintes ficam pendentes até aprovação pelo painel ou pelo link enviado por e-mail (README do repositório; origem não registrada além disso).
- O link de aprovação vale 7 dias e só pode ser usado uma vez ([docs/agent-index/database.md](https://github.com/albistraction/dispeak/blob/main/docs/agent-index/database.md)).
- O link de recuperação de senha vale 30 minutos, é de uso único, e um mesmo usuário só pode pedir um novo a cada 2 minutos (idem).
- O @usuário é único sem diferenciar maiúsculas de minúsculas.
- Login, cadastro e recuperação de senha têm limite de tentativas (regra BE-03 em [rules.md](https://github.com/albistraction/dispeak/blob/main/docs/architecture/rules.md)).
- Senhas são guardadas como PBKDF2-SHA256 com sal; tokens (sessão, aprovação, recuperação) são guardados só como hash.
- Sessões vencidas são apagadas a cada hora por uma tarefa em segundo plano (auditoria de 2026-10-15, comentário em `backend/Data/Database.cs`).

## Fluxos

| Fluxo | Gatilho | Link |
|---|---|---|
| Cadastro e aprovação | Formulário de cadastro; aprovação no painel ou por e-mail | [cadastro e aprovação](../flows/cadastro-e-aprovacao.md) |
| Login e sessão | Formulário de login | [login e sessão](../flows/login-e-sessao.md) |
| Recuperação de senha | "Esqueci a senha" | [recuperação de senha](../flows/recuperacao-de-senha.md) |
| Editar perfil | Configurações → perfil | pendente (ver o [inventário](../_inventario.md)) |

## Dados

[users](../database/principal/contas/users.md), [sessions](../database/principal/contas/sessions.md), [approval_tokens](../database/principal/contas/approval_tokens.md), [password_reset_tokens](../database/principal/contas/password_reset_tokens.md), [user_presence_sessions](../database/principal/contas/user_presence_sessions.md) e a view [effective_user_presence](../database/principal/contas/effective_user_presence.md).

## Integrações

- Resend (e-mail de aprovação e de recuperação de senha), opcional: sem a chave, a aprovação é só pelo painel.
- Cloudflare R2 para avatar e banner (ver [midia](midia.md)).

## Histórico

| Quando | O quê | Origem |
|---|---|---|
| 2026-10-15 | Limpeza automática de sessões vencidas | auditoria (comentário no código) |
