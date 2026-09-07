# AGENTS.md — entrada para agentes

## Propósito

Concord é uma sala privada para um grupo pequeno assistir algo junto (pensado
originalmente para acompanhar uma aba do Paramount+), com voz, chat de texto,
amizades, mensagens diretas, chamada privada e votação de pausa. Frontend
React 19 + vinext, backend ASP.NET Core 10 (namespace `Circulo.Api`),
PostgreSQL, voz/webcam por WebRTC P2P em malha e tela pelo Cloudflare
Realtime SFU com fallback P2P — **o backend nunca vê bytes de mídia**, só
autentica e sinaliza as conexões.

## Stack principal

- **Frontend**: React 19, vinext (Vite + RSC), TypeScript, publicado como
  Cloudflare Worker (`worker/index.ts` faz headers de segurança/CSP).
- **Backend**: ASP.NET Core 10 minimal API, Npgsql cru (sem EF, sem Dapper),
  PostgreSQL 17.
- **Mídia**: WebRTC P2P em malha para voz/webcam; Cloudflare Realtime SFU
  para tela com fallback mesh; STUN público e TURN temporário Cloudflare.
- **Upload de mídia**: Cloudflare R2 (S3-compatível), com proxy de download
  autenticado e defesa SSRF.
- **Integrações opcionais**: Resend (e-mail de aprovação), Giphy (GIFs),
  YouTube Data API (busca de vídeo no Watch Together) e FilmesJr (catálogo
  privado autenticado server-to-server) — todas degradam graciosamente sem
  configuração.

## Comandos

```bash
npm run dev                     # frontend em :3000
npm run build && npm test       # builda e roda node --test em tests/**/*.test.mjs
npm run lint                    # eslint flat config (react-hooks, jsx-a11y, next/core-web-vitals)
npm run test:backend            # dotnet test tests/backend (xunit)
dotnet run --project backend    # backend em :8080
docker compose up --build       # stack completa: postgres + backend + frontend
```

Requer **Node.js ≥22.18.0** (os testes importam `.ts` direto — o type
stripping nativo só é padrão a partir dessa versão) e **.NET 10**.

## Onde fica o quê

- **Frontend**: `app/` — um componente `"use client"` por área, mais alguns
  módulos de apoio sem JSX. `worker/index.ts` é a borda Cloudflare (CSP e
  headers de segurança).
- **Backend**: `backend/` — endpoints inline em `Program.cs`; um
  `Database.<Área>.cs` (partial de `AppDatabase`) por domínio grande.
- **Testes**: `tests/*.test.mjs` (frontend, Node test runner nativo) e
  `tests/backend/` (xunit — projeto separado, fora do contexto do
  `backend/Dockerfile` de produção).
- **Resíduo do template, não usar**: `db/`, `drizzle/`, `drizzle.config.ts`,
  `examples/`, `app/chatgpt-auth.ts`, `next.config.ts`.

## Por tipo de tarefa, leia primeiro

| Tarefa | Leia primeiro |
|---|---|
| autenticação, sessão, aprovação de conta | [`docs/agent-index/authentication.md`](docs/agent-index/authentication.md) |
| voz, tela, webcam, WebRTC, mesh, STUN/TURN | [`docs/agent-index/media-and-webrtc.md`](docs/agent-index/media-and-webrtc.md) |
| WebSocket, presença, digitação, condições de corrida | [`docs/agent-index/realtime.md`](docs/agent-index/realtime.md) |
| chat de sala, amigos, DMs, notificações, reações | [`docs/agent-index/frontend.md`](docs/agent-index/frontend.md) + [`docs/agent-index/api.md`](docs/agent-index/api.md) |
| endpoints e contratos de API | [`docs/agent-index/api.md`](docs/agent-index/api.md) |
| schema/tabelas do Postgres | [`docs/agent-index/database.md`](docs/agent-index/database.md) |
| deploy, Docker, Railway, CSP | [`docs/agent-index/deployment.md`](docs/agent-index/deployment.md) |
| testes existentes e lacunas | [`docs/agent-index/testing.md`](docs/agent-index/testing.md) |
| entender um fluxo ponta a ponta | [`docs/agent-index/workflows.md`](docs/agent-index/workflows.md) |
| avaliar o impacto de uma mudança antes de fazê-la | [`docs/agent-index/change-impact-map.md`](docs/agent-index/change-impact-map.md) |
| Concord Desktop (Windows, WPF/WebView2, captura de jogo, atualização) | [`docs/agent-index/desktop.md`](docs/agent-index/desktop.md) + [`desktop/README.md`](desktop/README.md) |

**Ponto de entrada completo do índice**: [`docs/agent-index/README.md`](docs/agent-index/README.md).
Para implementar features respeitando arquitetura/convenções/design system,
use o agente [`dev-concord`](.claude/agents/dev-concord.md).

## Contrato visual permanente

Toda tarefa que crie ou altere interface deve seguir a seção **Governança
visual permanente** de [`.claude/docs/design-system.md`](.claude/docs/design-system.md).
Essa regra vale mesmo quando o pedido não mencionar design: o agente é
responsável por manter a tela tocada coerente nos temas claro e escuro, em
navegador e WebView2. Antes de concluir, deve inspecionar a tela completa no
estado afetado e corrigir regressões adjacentes de alinhamento, contraste,
camadas, scroll, espaçamento e estados interativos. Não é permitido resolver
inconsistência acrescentando mais um override genérico no fim do CSS sem antes
localizar e consolidar a regra canônica do componente.

## Documentação viva do projeto (continua valendo, complementar a este índice)

- [.claude/docs/arquitetura.md](.claude/docs/arquitetura.md) — camadas, contratos, protocolos, fluxos.
- [.claude/docs/convencoes.md](.claude/docs/convencoes.md) — regras de código obrigatórias.
- [.claude/docs/design-system.md](.claude/docs/design-system.md) — o layout retrô e as classes CSS.

`docs/agent-index/` foi construído por leitura direta do código atual e é
mais granular/pesquisável que esses três; onde eles divergirem do código real
(já aconteceu — ver [`docs/agent-index/unresolved.md`](docs/agent-index/unresolved.md)),
o índice novo e o código vencem.

## Obrigação: manter o índice atualizado

Qualquer alteração estrutural — rota nova ou removida, tabela nova, mensagem
de WebSocket/datachannel nova, módulo novo, variável de ambiente nova —
**precisa** atualizar o(s) arquivo(s) correspondente(s) em `docs/agent-index/`
e o `index.json` **na mesma mudança**. Documentação desatualizada é pior que
nenhuma: este próprio índice corrigiu uma divergência real (`arquitetura.md`
descrevia rotas de sinalização `/api/voice/{channelId}/signal-ticket` e
`/ws/voice/{channelId}` que o frontend não chama mais — o código real usa
`/api/calls/{roomId}/signal-ticket` e `/ws/calls/{roomId}` tanto para voz de
canal quanto para chamada privada; ver
[`docs/agent-index/unresolved.md`](docs/agent-index/unresolved.md)).

## Avisos importantes

- **Autenticação**: cookie de sessão `circulo_session`, `HttpOnly`. Não existe
  refresh de sessão nem revogação em massa por usuário — sessão dura 30 dias
  fixos.
- **WebSocket**: estado de sinalização WebRTC e presença "quente" vive em
  memória de um único processo backend (`ConcurrentDictionary`) — **não
  escala horizontalmente** sem sticky sessions ou um backplane. Indicador de
  digitação tem a mesma limitação.
- **WebRTC**: mídia de voz/tela/webcam nunca passa pelo backend. TURN, SFU e
  upload R2 só tocam o backend de forma limitada (credenciais/negociação
  efêmeras, ou imagem/figurinha/avatar — nunca áudio/vídeo da chamada).
- **Banco**: o schema só cresce por `CREATE ... IF NOT EXISTS` /
  `ALTER ... IF NOT EXISTS` **acrescentados ao fim** de
  `AppDatabase.InitializeAsync`. Nunca editar um statement já publicado.
- **Deploy**: variáveis `NEXT_PUBLIC_*` entram no bundle em build-time
  (mudar exige rebuild do frontend). A CSP em `worker/index.ts` tem o
  domínio de produção do backend **hardcoded** — toda origem nova (API,
  `wss:`, mídia, frame) precisa entrar lá ou quebra em produção sem avisar
  em desenvolvimento local.
- **Segurança**: sem contorno de DRM, sem analytics, sem dependência
  supérflua. Segredo nunca no repositório — some a variável em
  `.env.example`/`backend/.env.example` e documente no `README.md`.
