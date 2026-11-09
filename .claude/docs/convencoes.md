# Convenções de código — Dispeak

Regras extraídas do código existente. São descritivas do que **já está lá**, e
normativas para o que vier. Quando houver conflito entre esta lista e o código,
o código real vence — atualize este arquivo.

## 0. Idioma

- Toda string visível ao usuário: **português do Brasil**, com acentuação correta.
- Mensagens de erro de API, logs do backend e comentários: **pt-BR**.
- Identificadores (variáveis, funções, tipos, tabelas, colunas, rotas): **inglês**.
- `lang="pt-BR"`, datas com `toLocaleTimeString("pt-BR", …)`.

## 1. Estilo geral

O projeto é deliberadamente **denso**: poucas linhas, sem linha em branco
decorativa, sem comentário óbvio. Siga isso.

- Funções curtas ficam em uma linha só: `function selectText(t: Channel) { setChannelId(t.id); }`
- `try/catch` de uma tentativa fica em uma linha: `catch (caught) { setError(caught instanceof Error ? caught.message : "Falha ao criar sala."); }`
- Comentário só quando explica um **porquê** não óbvio (ex.: `/* a sessão pode estar sendo restaurada */`).
- Sem `console.log` deixado para trás.
- Aspas duplas, ponto e vírgula, 2 espaços de indentação.

## 2. Frontend

### Componentes

- `frontend/app/layout.tsx` é o único server component. Todo o resto começa com `"use client"`.
- Um arquivo por tela/área; componentes auxiliares pequenos (ex.: `AdminPanel`)
  moram no mesmo arquivo de quem os usa.
- Comunicação pai↔filho imperativa usa `forwardRef` + `useImperativeHandle` com
  um tipo `XHandle` exportado (padrão de `RoomClientHandle`). Não introduza
  Context, Redux, Zustand nem React Query.
- Recursos que não podem virar estado (peers, sockets, streams, timers, senders)
  ficam em `useRef`, tipicamente `Map`/`Set`. Estado React só para o que renderiza.
- Todo `useEffect` que abre socket/interval/stream **precisa** de cleanup e do
  guarda `let active = true`.

### Dados

- **Nunca** chame `fetch` direto. Sempre `api<T>(path, init)` de `frontend/app/api-client.ts`
  (já faz `credentials: "include"`, `Content-Type`, extração de `body.message` e
  204 → `undefined`).
- Mensagens/histórico de chat e digitação continuam **polling** HTTP, sempre
  single-flight por `setTimeout` recursivo e com backoff em falha (nunca
  `setInterval`, que acumula requisições quando o backend cai). Desde a
  migração de 2026-09-14, chamada privada, amizades/DMs, membros de servidor,
  menções e presença de voz global (fora da sala ativa do usuário) usam o hub
  de tempo real de sessão (`backend/Realtime/WorkspaceRealtime.cs` + `/ws/workspace`,
  ver `.claude/docs/arquitetura.md#hub-de-tempo-real-de-workspace-sessão-de-usuário`)
  em vez de `setInterval`. Presença geral de conta (`/api/presence/heartbeat`,
  online/ausente) continua por REST a cada 20 s — fora do escopo dessa
  migração. Não reintroduza polling nessas áreas sem razão medida.
- Preferências locais em `localStorage` com prefixo `concord-` (as chaves antigas
  usam `circulo-`; **não renomeie as existentes**, isso quebraria o estado dos
  usuários).
- Presença/roster de voz é identificado **por sessão** (`sessionId` da
  conexão), não só por conta — um usuário pode ter mais de uma sessão
  simultânea (duas abas, dois dispositivos, uma vaga em linger sobreposta por
  uma retomada). Ao adicionar/alterar um caminho de saída de presença, sempre
  remova só a sessão específica; nunca apague o usuário inteiro a menos que
  já esteja confirmado que nenhuma sessão dele continua ativa (ver
  `frontend/app/workspace-client/voice-roster.ts` e `hasAnyActiveSession`).
- Uma conexão WebSocket que reconecta (sinalização de voz, hub de workspace)
  segue o padrão de **época monotônica + trava de tentativa única**: a trava
  (`connecting`) é setada sincronamente antes do primeiro `await`, e todo
  callback assíncrono confere `socket`/`epoch` atuais antes de tocar em
  estado — nunca confie só em `if (refDoSocket) return` (a janela entre
  "começou a conectar" e "socket criado" não é coberta por essa checagem
  sozinha). `onopen` só confirma o upgrade HTTP; "conectado" de verdade só
  depois do handshake de aplicação (`signal_ready`/equivalente) confirmar.
  Ver `frontend/app/room-client/voice-signal-connection.ts` como referência.

### Erros e avisos

- Erro de formulário → estado `error` renderizado em `<p className="form-error">`.
- Aviso efêmero → `setNotice("…")` de `useNotice()` (`frontend/app/ui/toast.tsx`), mostrado pelo `<Toast>` único (topo, ícone por tipo, fechar). O tipo sai do texto; em `catch` passe `{ kind: "error", title }`. Some sozinho (4,2 s informação/sucesso, 6 s aviso, 7 s erro; carregando fica até ser trocado). Ver `design-system.md` → "Aviso (toast)".
- Falha de rede que pode ser transitória é engolida com comentário, não vira toast.

## 3. Backend (.NET)

- Namespace **`Circulo.Api`** — nome legado do projeto. **Não renomear.**
- Camadas por pasta (todas no namespace `Circulo.Api`): `Endpoints/` (rotas),
  `Data/` (`AppDatabase`, SQL), `Integrations/` (HTTP de terceiros, sem banco),
  `Realtime/` (sinalização, hubs, registries em memória/backplane), `Domain/`
  (regras puras), `Services/` (hosted services e utilitários), `Contracts/`
  (DTOs), `Configuration/` (DI). `Program.cs` só compõe.
- Endpoints ficam em `Endpoints/<Área>Endpoints.cs`: uma classe estática com
  `Map<Área>Endpoints(this WebApplication app)`, um `app.MapX` por rota, lambda
  async recebendo `AppDatabase db, HttpContext context, CancellationToken ct`.
  Helpers comuns (`CurrentUser`, `PublicUser`, validações) vêm de
  `EndpointSupport` via `using static Circulo.Api.EndpointSupport;`.
- Autorização, sempre no começo do handler:
  `var user = await CurrentUser(context, db, ct); if (user is null) return Results.Unauthorized();`
  Admin: `if (admin?.Role != "admin") return Results.Forbid();`
- Validação inline, antes de tocar no banco, retornando
  `Results.BadRequest(new { message = "…" })` em pt-BR.
- Resposta de sucesso sempre objeto nomeado: `Results.Ok(new { servers = … })`,
  nunca array na raiz.
- Usuário exposto só via `PublicUser(user)` — nunca serialize `StoredUser`.
- SQL **cru com Npgsql**, parâmetros nomeados. Sem EF, sem Dapper.
- Nova tabela/índice = **acrescentar** um `CREATE TABLE IF NOT EXISTS` /
  `CREATE INDEX IF NOT EXISTS` na lista de `Database.InitializeAsync`. Nunca
  editar destrutivamente um statement já publicado; para alterar, some um
  `ALTER TABLE … IF NOT EXISTS` novo ao fim da lista.
- Novos DTOs: `sealed record` em `Models.cs`.
- Domínio novo e grande → arquivo `Database.<Area>.cs` seguindo `Database.Communities.cs`.
- Rota de autenticação nova → `.RequireRateLimiting("auth")`.
- Log com template estruturado e texto em pt-BR:
  `logger.LogInformation(error, "Sinalização WebRTC inválida de {UserId}", id)`.

## 4. Segurança (não negociável)

- Cookie de sessão: `circulo_session`, `HttpOnly`, `Secure` quando HTTPS,
  `SameSite=None` em HTTPS / `Lax` local, `IsEssential`, `Path=/`.
- Senha 12–128 caracteres, PBKDF2-SHA256 via `PasswordHasher`. Nunca logar senha.
- Token de qualquer natureza: `RandomNumberGenerator.GetBytes(32)` em hex, com
  **hash** no banco (`token_hash`), expiração explícita e uso único quando cabível.
- **Toda origem nova (API, WSS, mídia, frame) precisa entrar na CSP em
  `frontend/worker/index.ts`.** É o erro mais fácil de cometer e só aparece em produção.
- `FRONTEND_URL` alimenta o CORS — múltiplas origens separadas por vírgula.
- Segredo nunca no repositório; some a variável em `frontend/.env.example` (raiz e/ou
  `backend/.env.example`) e documente no `README.md`.
- O backend não recebe áudio nem vídeo de ninguém: não existe endpoint que
  aceite mídia (o antigo `/ws/calls/{roomId}/voice-enhance` saiu em 2026-10-29).

## 5. Testes

- Suítes: `tests/*.test.mjs` (dezenas de arquivos, um por módulo puro, mais
  `tests/rendered-html.test.mjs`), rodadas por `npm test` (que **builda antes** —
  `npm run build && node --test`); xunit em `tests/backend/` e
  `desktop/Concord.Desktop.Tests/`. Mapa completo em `docs/agent-index/testing.md`.
- Dois estilos usados: (a) render real do worker e asserção sobre o HTML/headers;
  (b) asserção por **regex sobre o código-fonte**, garantindo que invariantes não
  sumam (ex.: `assert.match(room, /getDisplayMedia/)`).
- Feature nova = pelo menos uma asserção nova. Se a feature muda a CSP, o teste da
  CSP precisa ser atualizado junto.
- `npm run lint` precisa passar limpo (eslint flat config com react-hooks,
  jsx-a11y e next/core-web-vitals).

## 6. Acessibilidade

`eslint-plugin-jsx-a11y` está ligado e é levado a sério no código atual:
todo `<select>` tem `<label htmlFor>`, `<audio>` tem `aria-label`, botões têm
`title` quando desabilitados por regra de negócio. Mantenha.

## 7. O que **não** fazer

- Não adicionar dependência sem necessidade real — o `frontend/package.json` é enxuto de propósito.
- Desde 2026-09-10 o padrão é o oposto do que valia antes: **use classes utilitárias
  do Tailwind no JSX** (ver `design-system.md`) e evite CSS solto fora de
  `frontend/app/globals.css`/`frontend/app/ui/`.
- Sem ORM nem D1 no frontend: dados só pelo backend (o resíduo do template foi removido em 2026-11-02).
- Não mover mídia para o backend sem decisão arquitetural explícita (o P2P é
  o produto). Não há exceção hoje: o round-trip de áudio do perfil "Forte"
  foi removido em 2026-10-29 e a supressão de ruído roda só no navegador.
- Não introduzir analytics, telemetria ou terceiros — o rodapé promete "Sem analytics".
- Não fazer nada que contorne DRM.

## 5.1 Onde cada tipo de teste mora (histórico de 2026-08-23 — a tabela abaixo mostra só as três suítes originais; a lista atual está em `docs/agent-index/testing.md`)

| Suíte | Comando | O que cobre |
|---|---|---|
| `tests/rendered-html.test.mjs` | `npm test` | Render real do worker (HTML + headers) e **asserções de regex sobre o código-fonte**, que travam invariantes contra remoção acidental |
| `tests/screen-quality.test.mjs` | `npm test` | **Teste unitário de verdade**: executa `frontend/app/screen-quality.ts` e verifica a aritmética do orçamento de upload |
| `tests/backend/` (xunit) | `npm run test:backend` | **Teste unitário de verdade** do backend: `PasswordHasher` e emissão de tickets de sinalização |

Regra prática: **lógica pura sai do componente para um módulo próprio e ganha
teste executável.** Regex sobre fonte serve para garantir que uma feature não
sumiu — não substitui teste de comportamento. Quando extrair lógica, atualize as
asserções de regex correspondentes: elas apontam para o código antigo e falham.

O projeto de teste .NET fica em `tests/backend/`, **fora de `backend/`**, para não
entrar no contexto do `backend/Dockerfile`. Ele não altera o `.csproj` de produção.

⚠️ `engines.node` subiu para `>=22.18.0`: os testes importam `.ts` direto, e o
type stripping do Node só é padrão a partir dessa versão.
