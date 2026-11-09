---
paths:
  - "backend/**/*.cs"
  - "backend/Circulo.Api.csproj"
---

# Backend (`backend/`, namespace `Circulo.Api`)

Responsabilidade: contas, servidores, chat, DMs, presença, sinalização e
integrações. Endpoints: `docs/agent-index/api.md`; serviços: `docs/agent-index/backend.md`.

- **BE-01** endpoint = `app.MapX` em `backend/Endpoints/<Área>Endpoints.cs` (extensão `Map<Área>Endpoints` chamada em `Program.cs`), helpers em `EndpointSupport.cs`; primeiro `CurrentUser` → `Results.Unauthorized()`, admin → `Results.Forbid()`, depois validação.
- **BE-02** erro `Results.BadRequest(new { message = "…" })` em pt-BR; sucesso é objeto nomeado; usuário só via `PublicUser`.
- **BE-03** `register`/`login`/`forgot-password`/`reset-password` com `.RequireRateLimiting(...)`.
- **BE-04** SQL cru Npgsql com parâmetros nomeados; sem EF/Dapper; nunca interpolar entrada.
- **BE-05** DTO de API = `sealed record` em `Models.cs`.
- **BE-06** log estruturado em pt-BR; nunca logar senha, token ou credencial.
- **BE-07** exceção inesperada sobe para o `UseExceptionHandler` (500 `{message, traceId}`); nunca devolva `exception.Message`; falha esperada = 400/404/409/503 (não configurado)/502 (terceiro falhou) com `{ message }`; `catch` vazio só com tipo específico.
- **BE-08** handler `async` recebe `CancellationToken ct` e repassa (exceto `/ws/*`); estado compartilhado só em registry com coleção concorrente/lock; sem `static` mutável.
- **OBS-01** dependência obrigatória nova entra em `/health/ready`; `/health` continua só liveness.
- **ARQ-04** `Data/` não faz HTTP; `Integrations/` não acessa banco; `Endpoints/` orquestra os dois.
- **SEC-03** variável de ambiente nova → `backend/.env.example` (+ `README.md` se for de deploy).

Não renomeie `Circulo.Api`, o cookie `circulo_session` nem rota já consumida
pelo frontend ou pelo desktop. Teste: `npm run test:backend` (projeto em
`tests/backend/`, fora do contexto do `backend/Dockerfile`).
