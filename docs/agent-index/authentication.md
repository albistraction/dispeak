# Autenticação — sessão, cadastro, aprovação e recuperação de senha

`[MODULE:AUTH]`

## Responsabilidade

Login próprio do Dispeak (não é OAuth de terceiro). Cadastro fica **pendente** até um
administrador aprovar; a primeira conta criada no sistema vira admin
automaticamente e entra direto. A recuperação de senha usa link enviado ao
e-mail da conta, token opaco de uso único e revoga todas as sessões anteriores.

## Diretórios e arquivos

- [`backend/Endpoints/AuthEndpoints.cs`](../../backend/Endpoints/AuthEndpoints.cs) e [`AdminEndpoints.cs`](../../backend/Endpoints/AdminEndpoints.cs) — todos os
  endpoints de auth/admin.
- [`backend/Data/Database.cs`](../../backend/Data/Database.cs) — `RegisterAsync`,
  criação/validação de sessão, tabelas `users`/`sessions`/`approval_tokens`/
  `password_reset_tokens` e troca transacional de senha.
- [`backend/Services/PasswordHasher.cs`](../../backend/Services/PasswordHasher.cs) —
  PBKDF2-SHA256, 310 mil iterações, geração de tokens opacos.
- [`backend/Integrations/EmailSender.cs`](../../backend/Integrations/EmailSender.cs) — e-mails de
  aprovação e recuperação via Resend (opcional).
- [`frontend/app/page.tsx`](../../frontend/app/page.tsx) — portão de conta e `AdminPanel`.
- [`frontend/app/api-client.ts`](../../frontend/app/api-client.ts) — `onSessionExpired`,
  cookie via `credentials:"include"`.

## Componentes/símbolos principais

`[SYMBOL:CurrentUser]` (`Endpoints/EndpointSupport.cs`) — helper chamado no início de quase
todo handler autenticado: lê cookie `circulo_session` → resolve `sessions`
→ resolve `users`; devolve `null` se ausente/expirado (handler então
responde `401`). `[SYMBOL:PublicUser]` (`Endpoints/EndpointSupport.cs`) — único
serializador de usuário, nunca expõe `password_hash`/`salt`/`iterations`
(mas expõe `email` também para `/api/profiles/{userId}` de outra pessoa —
ver [unresolved.md](unresolved.md)). `[SYMBOL:SetSessionCookie]` — grava o
cookie `circulo_session`.

## Pontos de entrada

`[ENDPOINT:POST:/api/auth/register]`, `[ENDPOINT:POST:/api/auth/login]`,
`[ENDPOINT:POST:/api/auth/forgot-password]`,
`[ENDPOINT:POST:/api/auth/reset-password]`,
`[ENDPOINT:POST:/api/auth/logout]`, `[ENDPOINT:GET:/api/auth/me]`,
`[ENDPOINT:GET:/api/admin/pending]`, `[ENDPOINT:POST:/api/admin/approve]`,
`[ENDPOINT:GET:/api/admin/approve-token]` — detalhe de request/response em
[api.md](api.md).

## Dependências internas

`AppDatabase` (users/sessions/approval_tokens/password_reset_tokens), `PasswordHasher`,
`EmailSender` (opcional, degrada graciosamente).

Falhas devolvidas pelo Resend são registradas no backend com status HTTP,
código e mensagem sanitizada/limitada do provedor, sem registrar chave, token
de recuperação ou corpo do e-mail.

## Dependências externas

Resend (`[ENV:RESEND_API_KEY]`, `[ENV:EMAIL_FROM]`) — se ausente, o e-mail
de aprovação não é enviado, mas o cadastro continua "pending" e o admin
pode aprovar pelo painel (`AdminPanel` em `page.tsx`). Recuperação também usa
`[ENV:FRONTEND_URL]` para montar o link que abre `#reset-password=...`.

## Estado persistido

`[TABLE:users]`, `[TABLE:sessions]`, `[TABLE:approval_tokens]`,
`[TABLE:password_reset_tokens]` — schema
completo em [database.md](database.md).

## Eventos emitidos/recebidos

Nenhum WebSocket/datachannel — autenticação é 100% requisição/resposta
HTTP.

## Regras de negócio confirmadas

- Primeira conta registrada vira `role="admin"` + `status="approved"`
  automaticamente (`Database.cs`, `RegisterAsync`); as seguintes ficam
  `status="pending"` e recebem um `approval_tokens` de 7 dias.
- Cookie `circulo_session`: `HttpOnly`, `Secure` quando HTTPS,
  `SameSite=None` em HTTPS / `Lax` local, `IsEssential`, `Path=/`. **Sessão
  dura 30 dias fixos, sem refresh.**
- Senha: 12–128 caracteres, PBKDF2-SHA256, custo travado em 310 mil
  iterações. Nunca logada.
- `/api/admin/approve-token` não exige sessão — a segurança depende só do
  token de 256 bits (hex, gerado por `RandomNumberGenerator`) ser secreto e
  de uso único (`used_at`).
- `POST /api/auth/forgot-password` devolve a mesma resposta para endereço
  existente ou desconhecido, aceita no máximo 6 pedidos/hora/IP e impede novo
  token para a mesma conta por 2 minutos. Só contas aprovadas recebem e-mail.
- Quando `RESEND_API_KEY`, `EMAIL_FROM` ou `FRONTEND_URL` estão ausentes, a
  recuperação responde `503` antes de criar o token. Em desenvolvimento a
  mensagem indica as variáveis ausentes; em produção permanece genérica.
- O token de redefinição tem 256 bits, fica persistido somente como SHA-256,
  expira em 30 minutos e é de uso único. Uma troca bem-sucedida invalida todos
  os outros tokens e apaga todas as sessões do usuário.
- `POST /api/auth/register`/`login`/`logout` estão em
  `.RequireRateLimiting("auth")` = 12 requisições/minuto por IP — convenção
  obrigatória para qualquer rota de autenticação nova
  (`.claude/docs/convencoes.md`).

## Variáveis de ambiente

`[ENV:RESEND_API_KEY]`, `[ENV:EMAIL_FROM]`, `[ENV:PUBLIC_API_URL]` (link de
aprovação) e `[ENV:FRONTEND_URL]` (link de recuperação).

## Testes

`tests/backend/PasswordHasherTests.cs` — boa cobertura (hash/verify, salt
novo por chamada, rejeição por senha/salt/iteração errada, formato e
unicidade de tokens). **Sem teste** para `CurrentUser`, o fluxo de
registro/aprovação completo, nem para `EmailSender`. Ver
[testing.md](testing.md).

## Riscos e efeitos colaterais

- Endpoint novo que esquece de chamar `CurrentUser(...)` no início vaza
  dado — não há teste automatizado que pegue isso.
- Sair de todos os aparelhos é `POST /api/auth/logout-all`; trocar a senha
  (`POST /api/auth/change-password`) encerra as outras sessões e mantém a atual,
  e a redefinição por e-mail revoga todas.
- `[TABLE:sessions]` nunca é limpa por job de fundo — linhas expiradas só
  param de autenticar, continuam ocupando espaço (ver
  [unresolved.md](unresolved.md)).
- `PublicUser()` expõe `email` no mesmo shape tanto para `/api/profile`
  (o próprio usuário) quanto para `/api/profiles/{userId}` (perfil de
  outra pessoa) — não há campo "perfil público" reduzido. Pode ser
  intencional (app fechado, convite por admin) ou descuido de privacidade;
  não confirmado pela leitura do código sozinha.

## Caminhos de execução mais importantes

1. **Cadastro**: `POST /api/auth/register` → primeira conta vira admin e
   loga direto; demais ficam `pending`, recebem e-mail (se configurado) e
   aparecem em `GET /api/admin/pending` até um admin chamar
   `POST /api/admin/approve`.
2. **Login**: `POST /api/auth/login` → verifica hash → cria linha em
   `sessions` → `Set-Cookie: circulo_session`.
3. **Recuperação**: `POST /api/auth/forgot-password` → token com hash no banco
   → Resend entrega link para `frontend/app/page.tsx` → `POST /api/auth/reset-password`
   troca o hash da senha e revoga tokens/sessões antigas.
4. **Sessão expirada em uso**: qualquer mutação que devolva `401` fora de
   `/api/auth/*` dispara `onSessionExpired()` em `frontend/app/api-client.ts` →
   `frontend/app/page.tsx` reconfirma via `GET /api/auth/me` e, se de fato expirou,
   desloga o usuário com aviso pt-BR.
