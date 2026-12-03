# Catálogo de regras — Dispeak

Fonte única das regras arquiteturais e de código, com identificador estável.
Os arquivos em [`.claude/rules/`](../../.claude/rules/) carregam, por
diretório, só o enunciado curto e o ID; a justificativa, a validação e a
exceção ficam aqui. Exemplos e detalhes de estilo continuam em
[`.claude/docs/convencoes.md`](../../.claude/docs/convencoes.md) e
[`.claude/docs/design-system.md`](../../.claude/docs/design-system.md).

**Nível**: **M** = obrigatória; **R** = recomendada (desvio permitido com motivo
no PR/commit).
**Validação**: **auto** = verificada por ferramenta (nome da checagem entre
parênteses); **parcial** = a ferramenta cobre parte; **humana** = só revisão.
Uma regra marcada "humana" **não** é garantida por estar escrita aqui.

## Política de conflito e exceção

0. **Categorias**: ARQ arquitetura, FE frontend, UI interface, BE backend, DB
   banco, SEC segurança, OBS observabilidade, RT tempo real, TST testes, DOC
   documentação, DSK desktop.
1. **Precedência**: decisão datada no `CLAUDE.md` > este catálogo >
   `.claude/rules/*` > `convencoes.md`/`design-system.md` > `docs/agent-index/`
   > `AGENTS.md` > planos em `.claude/plans/`. Em fato sobre o código (rota,
   arquivo, tabela), **o código vence** qualquer documento; corrija o documento.
2. **Conflito encontrado** = não escolha em silêncio. Registre em
   [`current-state.md`](current-state.md) §3 (ou em
   [`docs/agent-index/unresolved.md`](../agent-index/unresolved.md)) e siga a
   regra de maior precedência.
3. **Exceção a uma regra M** exige: motivo técnico, escopo mínimo (arquivo ou
   linha) e registro. Exceção permanente vira uma entrada `Exceções vigentes`
   na própria regra; exceção arquitetural vira ADR em [`docs/adr/`](../adr/README.md).
4. **Mudar uma regra** = editar este arquivo e, se ela for automática,
   `tools/check-governance.mjs` na mesma mudança.

---

## ARQ — Arquitetura

### ARQ-01 · M · O backend não recebe mídia da chamada
- **Escopo**: `backend/**`, `frontend/app/**`.
- **Regra**: áudio, vídeo, tela e webcam da chamada em tempo real nunca passam
  pelo backend. Ele autentica, emite tickets/credenciais efêmeras e retransmite
  sinalização. Processamento de áudio (supressão de ruído, inclusive "Forte")
  roda só no navegador.
- **Porquê**: privacidade, custo e a proposta do produto (`CLAUDE.md`).
- **Validação**: parcial — `tests/noise-suppression-ui.test.mjs` impede a volta
  do round-trip `voice-enhance` e do OnnxRuntime no `.csproj`.
- **Exceção**: só com decisão datada no `CLAUDE.md` + ADR, antes de implementar.
- **Fora do escopo** (ADR 0001, 2026-11-01): anexos publicados no chat (imagem,
  GIF, figurinha, nota de voz gravada) e clipes do soundboard podem passar pelo
  backend (`/api/media/upload`, `MediaProxyService`). Não são mídia da chamada.

### ARQ-02 · M · Topologia de mídia
- **Escopo**: `frontend/app/room-client*`, `frontend/app/cloudflare-sfu.ts`, `backend/Cloudflare*`.
- **Regra**: voz em malha P2P; tela e webcam pelo Cloudflare Realtime SFU
  (simulcast, quadros cifrados ponta a ponta) com fallback mesh (ADR 0003,
  ADR 0004). Trocar a topologia (SFU próprio, LiveKit, mídia no servidor, voz
  pelo SFU) é mudança arquitetural.
- **Porquê**: custo e privacidade; o upload de quem transmite é o gargalo conhecido.
- **Validação**: parcial — `tests/rendered-html.test.mjs` proíbe `livekit` no `frontend/package.json`.
- **Exceção**: ADR + aprovação do dono.

### ARQ-03 · M · Direção das dependências no frontend
- **Escopo**: `frontend/app/**`.
- **Regra**: `frontend/app/ui/` não importa de `room-client*` nem de `workspace-client*`.
  Módulos puros extraídos (`frontend/app/room-client/*.ts`, `frontend/app/workspace-client/*.ts`)
  não importam os componentes coordenadores (`room-client.tsx`,
  `workspace-client.tsx`) — só tipos (`import type`).
- **Porquê**: mantém a camada compartilhada reutilizável e os módulos puros testáveis por `node --test`.
- **Validação**: auto (`ui-layer-imports`, `pure-module-imports`).
- **Exceção**: nenhuma prevista.

### ARQ-04 · M · Direção das dependências no backend
- **Escopo**: `backend/**`.
- **Regra**: `Endpoints/` → `Data/` (`AppDatabase`, SQL), `Integrations/`, `Realtime/` e `Domain/`.
  `Data/` não faz HTTP para terceiros; `Integrations/` não acessa o banco.
- **Porquê**: SQL e I/O externo com falhas e timeouts diferentes; separação facilita teste.
- **Validação**: auto (`database-no-http`, `integration-no-database`).
- **Exceção**: registrar na regra.

### ARQ-05 · M · Sem ORM nem resíduo de template
- **Escopo**: `frontend/app/**`, `frontend/worker/**`, `backend/**`.
- **Regra**: não reintroduzir `db/`, `drizzle/`, `drizzle-orm`, `examples/`,
  login `chatgpt-auth` nem a hospedagem `.openai/`/`sites-vite-plugin` (removidos em
  2026-11-02). Dados só pelo backend com Npgsql cru (BE-04).
- **Validação**: auto (`no-template-residue`).
- **Exceção**: nenhuma; trocar a camada de dados exige ADR.

### ARQ-06 · M · Parâmetros de conexão vêm do backend em runtime
- **Escopo**: `frontend/app/**`, `frontend/worker/**`.
- **Regra**: URL de sinalização, TURN, credenciais e tickets são obtidos do
  backend (`/api/calls/{roomId}/ice-servers`, `/signal-ticket`, `/sfu/sessions`).
  Nada disso fica fixo no código nem em env de build do frontend.
- **Como é feito** (ADR 0002, 2026-11-01): `API_URL`/`MEDIA_CDN_URL` são
  variáveis de runtime do serviço frontend, entregues pela `<meta name="dispeak-config">`
  (`frontend/app/layout.tsx`) e lidas por `apiUrl()`/`mediaCdnUrl()` no uso
  (`frontend/app/runtime-config.ts`); o STUN vem de `ICE_STUN_URLS` no backend
  (`backend/Realtime/IceStunServers.cs`). O frontend guarda um STUN só como último
  recurso até a primeira resposta. `NEXT_PUBLIC_API_URL` é fallback de transição.
- **Validação**: parcial — `tests/runtime-config.test.mjs` (inclui a corrida
  da meta) e o teste de CSP de `tests/rendered-html.test.mjs`.

### ARQ-07 · M · Origem nova entra na CSP
- **Escopo**: `frontend/worker/index.ts`, `frontend/app/**`.
- **Regra**: toda origem nova (API, `wss:`, mídia, `frame-src`, script) entra na
  CSP de `frontend/worker/index.ts`, e o teste de CSP é atualizado junto.
- **Porquê**: sem isso a funcionalidade quebra só em produção.
- **Validação**: humana (o teste de CSP trava as origens atuais, não detecta uma nova).

### ARQ-08 · M · Topologia de processo
- **Escopo**: `backend/Realtime/VoiceSignaling.cs`, `backend/Realtime/VoiceRealtimeBackplane.cs`, `backend/Realtime/WorkspaceRealtime.cs`.
- **Regra**: estado quente (sinalização, presença, digitação) em memória de
  processo; coordenação entre instâncias só pelo `IVoiceRealtimeBackplane`.
  Não introduza uma segunda forma de estado compartilhado.
- **Validação**: humana.

## FE — Frontend

### FE-01 · M · HTTP só por `api<T>()`
- **Escopo**: `frontend/app/**`.
- **Regra**: chamadas HTTP usam `api<T>()` de `frontend/app/api-client.ts`.
- **Validação**: auto (`raw-fetch`, com lista de exceções).
- **Exceções vigentes**: `frontend/app/chat-voice-note.tsx` (blob de áudio),
  `frontend/app/workspace-client.tsx` (beacons `keepalive` de saída),
  `frontend/app/workspace-client/desktop-update-banner.tsx` (manifesto sem cookie),
  `frontend/app/room-client/text-attachment.tsx` (prévia do `mensagem.txt` no CDN de mídia, fora da API).

### FE-02 · M · Componente com hook é client component
- **Escopo**: `frontend/app/**/*.tsx`.
- **Regra**: `frontend/app/layout.tsx` é o único server component; todo `.tsx` que usa
  hooks começa com `"use client"`. Componentes só de apresentação podem omitir.
- **Validação**: auto (`use-client`).

### FE-03 · M · Recursos imperativos em `useRef`, efeitos com cleanup
- **Escopo**: `frontend/app/**`.
- **Regra**: sockets, peers, streams, timers e senders em `useRef` (`Map`/`Set`);
  todo efeito que abre recurso tem cleanup e o guarda `let active = true`.
- **Validação**: parcial — lint `react-hooks`.

### FE-04 · M · Sem gerenciador de estado global
- **Escopo**: `frontend/app/**`, `frontend/package.json`.
- **Regra**: sem Context, Redux, Zustand, React Query. Pai→filho imperativo por
  `forwardRef` + `useImperativeHandle` com tipo `XHandle`.
- **Validação**: auto (`no-global-state`).

### FE-05 · M · Polling de rede é single-flight
- **Escopo**: `frontend/app/**`.
- **Regra**: polling HTTP por `setTimeout` recursivo com backoff, nunca
  `setInterval`. Áreas já migradas para `/ws/workspace` não voltam a polling.
- **Validação**: humana (`setInterval` de UI, como `call-timer.tsx`, é legítimo).

### FE-06 · M · Chave de `localStorage` só muda com migração
- **Escopo**: `frontend/app/**`.
- **Regra**: chave nova usa `dispeak-`. Renomear uma chave existente exige migrar o valor
  antes da primeira leitura, como `frontend/app/legacy-storage.ts` faz com as `concord-*`
  (rodado inline no `<head>` por `frontend/app/layout.tsx`, desde 2026-11-09).
- **Validação**: auto (`tests/legacy-storage.test.mjs`) para a migração `concord-*` → `dispeak-*`; humana para chave nova.

### FE-07 · M · Reconexão de WebSocket por época
- **Escopo**: `frontend/app/room-client*`, `frontend/app/workspace-client*`.
- **Regra**: época monotônica + trava síncrona antes do primeiro `await`;
  "conectado" só depois do handshake de aplicação (`signal_ready`). Referência:
  `frontend/app/room-client/voice-signal-connection.ts`.
- **Validação**: parcial — `tests/voice-signal-connection.test.mjs`, `tests/realtime-resilience.test.mjs`.

### FE-08 · R · Lógica pura sai do componente
- **Escopo**: `frontend/app/**`.
- **Regra**: cálculo, máquina de estado e parsing vão para um módulo `.ts` sem
  React, com teste executável em `tests/`.
- **Validação**: humana.

### FE-09 · M · Falha tem destino explícito
- **Escopo**: `frontend/app/**`.
- **Regra**: falha de ação do usuário → `setNotice(…, { kind: "error", title })` ou
  `<FormError>`; falha de rede transitória em fundo (polling, heartbeat, refetch)
  → mantém o último estado, sem toast, com um comentário dizendo por quê
  (padrão `catch { /* mantém o último estado durante falhas transitórias */ }`,
  `frontend/app/workspace-client.tsx:602`). Bloco `catch { }` vazio sem comentário é
  proibido. `.catch(() => undefined)` é o padrão aceito (47 usos) só para
  efeito colateral de melhor esforço cujo fracasso não muda o estado: `play()`
  bloqueado por autoplay, `DELETE` de digitação, beacon de saída, limpeza.
  Nunca para uma operação cujo resultado a tela precisa mostrar.
- **Porquê**: erro engolido sem motivo esconde bug; toast a cada queda de rede vira ruído.
- **Validação**: parcial — auto (`frontend-empty-catch`) para o bloco sem
  comentário; se um `.catch(() => undefined)` está em operação essencial, só a revisão pega.

## UI — Interface

### UI-01 · M · Tailwind no JSX com os tokens do projeto
- **Escopo**: `frontend/app/**/*.tsx`, `frontend/app/globals.css`.
- **Regra**: estilo por utilitários Tailwind usando os tokens de `frontend/app/globals.css`;
  sem CSS solto fora de `globals.css`; sem classes semânticas retrô.
- **Validação**: humana.

### UI-02 · M · Componentes compartilhados em `frontend/app/ui/`
- **Escopo**: `frontend/app/**`.
- **Regra**: botão, diálogo, campo, avatar, badge, toast e tooltip vêm de `frontend/app/ui/`
  (exportados por `frontend/app/ui/index.ts`). Não recrie localmente. Desde 2026-12-02
  ([ADR 0008](../adr/0008-heroui-nos-componentes-compartilhados.md)) esses componentes são
  construídos sobre a HeroUI v3; `@heroui/*` e `react-aria*` só são importados dentro de `frontend/app/ui/`.
- **Validação**: humana; o import fora de `ui/` é automático (`heroui-in-ui`).

### UI-03 · M · Ícones só do Remix Icon
- **Escopo**: `frontend/app/**`, `frontend/package.json`.
- **Regra**: `@remixicon/react`, variante preenchida (`Ri*Fill`) por padrão.
- **Validação**: auto (`icon-library`).

### UI-04 · M · Tema claro e escuro reais
- **Escopo**: `frontend/app/**`.
- **Regra**: toda superfície funciona nos dois temas e no WebView2 do desktop;
  nenhuma fica fixa em um tema.
- **Validação**: humana.

### UI-05 · M · Governança visual permanente
- **Escopo**: `frontend/app/**/*.tsx`.
- **Regra**: cumprir a seção homônima e o checklist de `design-system.md` antes
  de concluir qualquer mudança visual.
- **Validação**: humana.

### UI-06 · M · Texto em pt-BR acentuado
- **Escopo**: `frontend/app/**`, `backend/**`, `desktop/**`.
- **Regra**: UI, erro de API e log em pt-BR acentuado; identificadores em inglês.
- **Validação**: humana.

### UI-07 · M · Acessibilidade
- **Escopo**: `frontend/app/**/*.tsx`.
- **Regra**: `jsx-a11y` sem erro; `<label htmlFor>` em controle; `aria-label` em mídia.
- **Validação**: auto (`npm run lint`).

### UI-08 · M · Nenhum asset de outro produto
- **Escopo**: `frontend/app/**`, `frontend/public/**`.
- **Regra**: o layout de comunidade é permitido; código, CSS, ícones, logo,
  sons, fonte e cor de marca de outro produto não.
- **Validação**: parcial — auto (`no-third-party-brand`) para a cor e a fonte conhecidas.

## BE — Backend

### BE-01 · M · Endpoint no módulo da área, com autorização primeiro
- **Escopo**: `backend/Endpoints/`.
- **Regra**: `app.MapX` em `backend/Endpoints/<Área>Endpoints.cs` (extensão
  `Map<Área>Endpoints` registrada em `Program.cs`; área nova = arquivo novo);
  nenhuma rota fora dessa pasta (auto: `endpoints-folder`). A primeira instrução resolve
  `CurrentUser` (`Results.Unauthorized()`), admin (`Results.Forbid()`), depois
  validação.
- **Validação**: humana.

### BE-02 · M · Formato de resposta
- **Escopo**: `backend/Endpoints/`.
- **Regra**: erro = `Results.BadRequest(new { message = "…" })` em pt-BR;
  sucesso = objeto nomeado, nunca array na raiz; usuário só via `PublicUser`.
- **Validação**: humana.

### BE-03 · M · Rota de credencial tem rate limit
- **Escopo**: `backend/Endpoints/AuthEndpoints.cs`.
- **Regra**: `register`, `login`, `forgot-password` e `reset-password` têm
  `.RequireRateLimiting(...)`.
- **Validação**: auto (`auth-rate-limit`).

### BE-04 · M · SQL cru parametrizado
- **Escopo**: `backend/**`.
- **Regra**: Npgsql com parâmetros nomeados; sem EF, sem Dapper, sem interpolar
  entrada no SQL.
- **Validação**: parcial — auto (`no-orm`) para o `.csproj`; interpolação é humana.

### BE-05 · R · DTOs como `sealed record`
- **Escopo**: `backend/**`.
- **Regra**: DTO de API em `Models.cs`; regras de domínio pequenas podem ter
  seus records no próprio arquivo (como `ServerRoles.cs`, `ServerProfile.cs`).
- **Validação**: humana.

### BE-06 · M · Log estruturado
- **Escopo**: `backend/**`.
- **Regra**: template com placeholders (`{UserId}`), texto pt-BR, nunca senha,
  token ou credencial.
- **Validação**: humana.

### BE-07 · M · Tratamento de falhas no backend
- **Escopo**: `backend/**`.
- **Regra**:
  1. Exceção inesperada não é capturada no handler: sobe para o
     `UseExceptionHandler` (`backend/Program.cs`), que loga com `TraceId` e
     responde 500 `{ message, traceId }`. Nunca devolva `exception.Message` ao cliente.
  2. Falha esperada vira status explícito com `{ message }` pt-BR: 400 validação,
     404 inexistente ou sem acesso, 409 corrida, 503 integração não configurada,
     502 integração externa falhou (modelo: `POST /api/bug-reports`, `backend/Endpoints/BugReportEndpoints.cs`).
  3. Integração opcional degrada sem configuração (`Is…Configured`) em vez de
     derrubar o boot.
  4. `catch` vazio só com tipo específico e esperado (`WebSocketException`,
     `ObjectDisposedException`, `OperationCanceledException`, como em
     `VoiceSignaling.cs`); nunca `catch { }` nem `catch (Exception) { }` vazio.
- **Validação**: parcial — auto (`no-exception-leak`, `backend-empty-catch`).

### BE-08 · M · Concorrência e cancelamento no backend
- **Escopo**: `backend/**`.
- **Regra**: handler `async` recebe `CancellationToken ct` e o repassa para banco
  e HTTP (exceção: upgrades `/ws/*`, cujo ciclo de vida é o do socket).
  Estado compartilhado só em registry singleton com coleção concorrente ou
  `lock`/`SemaphoreSlim` (padrão de `VoiceSignaling.cs`); sem campo `static`
  mutável. Corrida de "criar se não existe" no banco se resolve com transação
  `Serializable` ou constraint única, não com checagem prévia.
- **Validação**: parcial — auto (`handler-cancellation`); o resto é humano.

## DB — Banco

### DB-01 · M · Schema só cresce, de forma idempotente
- **Escopo**: `backend/Data/Database*.cs`.
- **Regra**: tabela/índice/coluna nova = statement `IF NOT EXISTS` acrescentado
  **ao fim** da lista de `AppDatabase.InitializeAsync`. Nunca editar ou remover
  statement já publicado.
- **Porquê**: não há ferramenta de migration; o schema roda a cada boot em
  todos os ambientes.
- **Validação**: humana (skill `database-migration`).

### DB-02 · M · Sem ORM nem ferramenta de migration
- **Escopo**: `backend/**`, `frontend/package.json`.
- **Regra**: não adicionar EF Core, Dapper, FluentMigrator; o `drizzle` do
  `frontend/package.json` é resíduo (ARQ-05).
- **Validação**: auto (`no-orm`).

## SEC — Segurança

### SEC-01 · M · Sessão
- **Regra**: cookie `circulo_session`, `HttpOnly`, `Secure` em HTTPS,
  `SameSite=None` em HTTPS / `Lax` local, `Path=/`. Não renomear.
- **Validação**: humana.

### SEC-02 · M · Tokens
- **Regra**: `RandomNumberGenerator.GetBytes(32)` em hex, guardado como hash,
  com expiração e uso único quando cabível.
- **Validação**: humana.

### SEC-03 · M · Segredo e configuração
- **Escopo**: `backend/**`, `frontend/.env.example`, `backend/.env.example`.
- **Regra**: segredo nunca no repositório. Toda variável lida pelo backend
  aparece em `backend/.env.example` (e no `README.md` quando for de deploy).
- **Validação**: auto (`env-documented`).

### SEC-04 · M · Sem analytics nem telemetria
- **Escopo**: `frontend/package.json`, `frontend/app/**`.
- **Exceção** ([ADR 0006](../adr/0006-relatorio-automatico-de-qualidade.md), 2026-11-11): o relatório
  automático de transmissão ruim — só estatística técnica da transmissão de tela, só com problema
  sustentado, com aviso e opção de desligar, destino só o e-mail do dono, no máximo 5 em 24 h. Nada
  de mídia, IP ou candidato ICE; nenhum pacote de analytics. Desde 2026-11-12 (mesmo ADR) cobre
  também a falha ao abrir uma transmissão de tela (Assistir terminou em erro que não é "a
  transmissão acabou"): só estados e números da conexão (nada de SDP, token ou endereço; do par de
  candidatos, só o tipo), mesmo aviso, opt-out e limite de 5 e-mails/24 h compartilhado. Desde
  2026-12-02 (mesmo ADR) cobre também a chamada presa sem conexão: só a linha do tempo da reconexão
  da própria pessoa (fases, códigos, tentativas, estados), mesmo aviso e opt-out, limite próprio de
  5 e-mails/24 h.
- **Validação**: auto (`no-analytics`).

### SEC-05 · M · Sem contorno de DRM, captcha ou detecção de automação
- **Validação**: humana.

### SEC-06 · M · Ponte desktop validada
- **Escopo**: `desktop/**`, `frontend/app/concord-desktop.ts`.
- **Regra**: toda mensagem nativa passa por `NativeMessageValidator`; só origens
  de `TrustedOriginPolicy` falam com a ponte.
- **Validação**: parcial — `desktop/Concord.Desktop.Tests/NativeMessageValidatorTests.cs`, `TrustedOriginPolicyTests.cs`.

## RT — Tempo real

### RT-01 · M · Presença é por sessão
- **Regra**: presença/roster identificados por `sessionId`; um caminho de saída
  remove só aquela sessão (`hasAnyActiveSession`).
- **Validação**: parcial — `tests/voice-roster.test.mjs`.

### RT-02 · M · Mensagem nova de protocolo é documentada
- **Regra**: tipo novo de mensagem WS ou datachannel entra em
  `docs/agent-index/realtime.md` e em `index.json` (`events`) na mesma mudança.
- **Validação**: humana.

## OBS — Observabilidade

### OBS-01 · M · Liveness e readiness
- **Escopo**: `backend/Endpoints/SystemEndpoints.cs`.
- **Regra**: `/health` só diz que o processo está de pé (inclusive drenando);
  `/health/ready` responde 503 durante a drenagem e quando uma dependência
  obrigatória cai (hoje: backplane com `REDIS_REQUIRED=true`). Dependência nova
  sem a qual o backend não serve tráfego entra na readiness.
- **Porquê**: o Railway tira a instância do balanceador pela readiness; o
  WebSocket precisa drenar sem receber conexão nova.
- **Validação**: humana.

### OBS-02 · M · Diagnóstico sem telemetria externa
- **Escopo**: `frontend/app/**`, `backend/**`.
- **Regra**: diagnóstico é local: log estruturado no backend (BE-06), `TraceId`
  na resposta 500, `console.debug`/`console.warn` com prefixo `Concord:` no
  navegador, painéis só para administrador (`stream-debug-overlay.tsx`).
  Nada de `console.log` esquecido, nada de envio a serviço de terceiros (SEC-04;
  a única exceção é o relatório automático de transmissão ruim do ADR 0006).
- **Validação**: parcial — auto (`no-console-log`, `no-analytics`).

## TST — Testes

### TST-01 · M · Toda mudança de comportamento tem teste
- **Regra**: feature nova = pelo menos uma asserção nova; bug = teste de
  regressão que falha antes da correção.
- **Validação**: humana.

### TST-02 · M · Não piorar o baseline
- **Regra**: `npm run lint`, `npm test`, `npm run test:backend` (e
  `dotnet test desktop/Concord.Desktop.Tests` se tocou o desktop) não podem
  ter falhas. O baseline é verde desde 2026-11-01 (era 15 testes e 19 erros
  de lint, current-state P-19).
- **Validação**: auto no CI (`.github/workflows/ci.yml`, ainda não versionado).

### TST-03 · R · Regex sobre fonte só para invariantes
- **Regra**: comportamento é testado executando o módulo; regex sobre o fonte
  serve para travar que algo não suma ou não volte.
- **Validação**: humana.

## DOC — Documentação

### DOC-01 · M · Índice acompanha a estrutura
- **Regra**: rota, tabela, mensagem de protocolo, módulo, arquivo de código ou
  variável de ambiente nova atualiza `docs/agent-index/` e `index.json` na
  mesma mudança.
- **Validação**: parcial — auto (`catalog-coverage`) garante que todo arquivo
  de código está em `index.json`; rotas e tabelas são humanas.

### DOC-02 · M · Links internos válidos
- **Escopo**: `CLAUDE.md`, `AGENTS.md`, `.claude/**`, `docs/**`.
- **Validação**: auto (`doc-links`).

### DOC-03 · M · Governança consistente
- **Regra**: todo ID citado em `.claude/rules/` existe aqui; agentes e skills
  têm frontmatter válido; `paths` das regras casam com arquivos reais.
- **Validação**: auto (`rule-ids`, `agent-frontmatter`, `skill-frontmatter`, `rule-paths`).

## DSK — Desktop

### DSK-01 · M · O desktop é casca da web
- **Escopo**: `desktop/**`, `desktop-linux/**`.
- **Regra**: a UI vem do frontend web no WebView2 (Windows) ou num Chromium
  em modo app controlado pelo DevTools (Linux, desde 2026-11-17,
  [ADR 0007](../adr/0007-desktop-linux-em-rust.md)); o código nativo só faz
  captura (WASAPI/WGC), codificação de vídeo da transmissão (desde 2026-11-09,
  [ADR 0005](../adr/0005-codificacao-nativa-da-tela-no-desktop.md)), ponte,
  bandeja e atualização. WebRTC, sinalização, SFU e E2EE continuam na web.
  Funcionalidade de produto nasce na web.
- **Validação**: humana.
