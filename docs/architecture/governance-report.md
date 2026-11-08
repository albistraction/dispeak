# Relatório de governança para agentes — 2026-11-01

Estruturação feita sobre o commit `9d7dac1` (tag `finecall/pre-ai-governance-v1`).
Nenhum código de produção foi alterado: as mudanças são em documentação,
configuração do Claude Code, `backend/.env.example` (comentários e uma
variável), `frontend/package.json` (um script) e uma ferramenta/teste de verificação.

## 1. Diagnóstico da arquitetura original

Detalhe e evidências: [`current-state.md`](current-state.md). Em resumo:

- Monólito modular por arquivo: frontend React/vinext com dois componentes
  coordenadores grandes (`room-client.tsx` 5,8 mil linhas, `workspace-client.tsx`
  2,5 mil) e módulos puros testados; backend ASP.NET minimal API com 87
  endpoints inline em `Program.cs` e `AppDatabase` parcial por domínio; desktop
  WPF/WebView2 como casca com captura nativa.
- Plano de controle no backend, plano de mídia fora dele (P2P + SFU Cloudflare).
- Já existia governança substancial (`CLAUDE.md`, `AGENTS.md`, `.claude/docs/`,
  `docs/agent-index/`, agente `dev-concord`), mas **sem nenhuma verificação
  mecânica**, e por isso havia derivado: 53 arquivos fora do índice,
  instruções contraditórias (Tailwind proibido pelo agente e obrigatório pelo
  `CLAUDE.md`; `lucide-react` no `CLAUDE.md` e Remix Icon no código), descrição
  de funcionalidade removida, plano marcando o SFU como rejeitado.
- Três conflitos entre regra "não negociável" e código, deixados para o dono
  decidir (P-08 áudio no upload, P-09 STUN fixo, P-10 URL da API em env).
- Baseline vermelho preexistente (P-19).

## 2. Estrutura final

```text
CLAUDE.md                         índice operacional (reescrito)
AGENTS.md                         entrada para outros agentes (ajustado)
.claude/
├── rules/                        NOVO — 9 regras com `paths`
│   ├── frontend.md  ui.md  media-realtime.md  backend.md  database.md
│   └── edge-deploy.md  desktop.md  tests.md  governance.md
├── agents/
│   ├── dev-concord.md            corrigido (Tailwind, testes, leitura progressiva)
│   ├── revisor-concord.md        NOVO
│   └── midia-webrtc.md           NOVO
├── skills/                       NOVO — 7 skills
│   └── implement-feature/ fix-bug/ refactor-code/ database-migration/
│       architecture-change/ review-change/ update-documentation/
├── docs/                         mantido (convencoes.md §5 corrigido)
├── plans/README-status.md        nota de obsolescência
└── README.md                     reescrito
docs/
├── agent-index/                  mantido; index.json completado (20 módulos, 150 arquivos)
├── architecture/                 NOVO — current-state.md, rules.md, este relatório
├── modules/index.md              NOVO — roteamento módulo → doc → testes → regras
├── diagrams/                     NOVO — 6 diagramas + README
└── adr/README.md                 NOVO — modelo e decisões anteriores indexadas
tools/check-governance.mjs        NOVO — verificador sem dependências
tests/governance.test.mjs         NOVO — roda o verificador dentro de `npm test`
```

Não criados de propósito: `docs/standards/` (os padrões já estão em
`.claude/docs/convencoes.md` e `design-system.md`; duplicar seria pior) e
`docs/workflows/` (os workflows são as skills, que o Claude Code carrega
quando a tarefa casa com a descrição).

## 3. Módulos

20 módulos em [`docs/modules/index.md`](../modules/index.md), com a lista
completa de arquivos em `docs/agent-index/index.json`. Novos nesta mudança:
ROLES, PROFILE, UI, BUG_REPORT. Todo arquivo de código em `frontend/app/`, `backend/`,
`frontend/worker/` e `frontend/scripts/` pertence a um módulo (verificado).

## 4. Regras arquiteturais

52 regras com ID estável em [`rules.md`](rules.md) (ARQ, FE, UI, BE, DB, SEC,
OBS, RT, TST, DOC, DSK), cada uma com nível, escopo, porquê, validação e exceção,
mais a política de precedência e exceção. Nenhuma regra nova muda a
arquitetura; todas descrevem o que o código e as decisões datadas já fazem.

## 5. Padrões de código

Mantidos em `.claude/docs/convencoes.md` (com exemplos) e
`.claude/docs/design-system.md`. O que mudou: os padrões passaram a ter ID e
critério de validação, e os verificáveis viraram checagem (§10). Não há
formatador automático (P-15); o lint é o ESLint existente.

## 6. Skills e critérios de ativação

| Skill | Ativa quando |
|---|---|
| `implement-feature` | adicionar/criar/permitir algo, mudança em várias camadas |
| `fix-bug` | algo quebrado, erro, regressão, sem áudio, tela preta, teste falhando |
| `refactor-code` | refatorar, extrair, limpar sem mudar comportamento |
| `database-migration` | dado novo persistido, coluna, índice |
| `architecture-change` | mídia, topologia, fronteira, dependência estrutural, mudar "Não negociável" |
| `review-change` | revisar diff antes de commit/PR |
| `update-documentation` | rota/tabela/evento/módulo/env nova; `check:governance` acusando |

Avaliadas e não criadas: `create-module` (o único padrão de módulo é
`Database.<Área>.cs`, coberto por `implement-feature`), `write-tests` (coberto
pela regra `tests.md` e pelos passos de cada skill), `security-review` (o
`/security-review` nativo + o checklist de `review-change` cobrem),
`architecture-analysis` (tarefa pontual, não procedimento recorrente).

## 7. Agentes

| Agente | Especialização | Ferramentas | Escalona para |
|---|---|---|---|
| `dev-concord` | implementa e integra em qualquer camada | edição completa | `architecture-change` em decisão arquitetural |
| `revisor-concord` | revisão independente: correção, regras M, segurança | leitura + Bash | `architecture-change` se o diff decide arquitetura sem ADR |
| `midia-webrtc` | diagnóstico de voz/tela/SFU/reconexão em contexto isolado | leitura + Bash | `dev-concord` para implementar |

Roteamento: tabela "Skills e agentes" do `CLAUDE.md`. Correção simples fica no
agente principal. Quem abriu a tarefa é o integrador final. Agentes de banco,
segurança, testes, DevOps, arquitetura e design foram considerados e
rejeitados (motivos em `.claude/README.md`).

## 8. Workflows

Nova funcionalidade → `implement-feature`; bug → `fix-bug`; refatoração →
`refactor-code`; mudança arquitetural → `architecture-change` (ADR +
aprovação antes do código); banco → `database-migration` (inclui
compatibilidade com a versão anterior durante o deploy e estratégia de reversão).

## 9. Diagramas

`docs/diagrams/`: `system-context.md`, `containers.md`, `components.md`,
`request-flow.md` (entrar numa sala de voz), `module-dependencies.md` (gerado
do `index.json`, verificado) e `ai-governance.md`. Cada um cita as fontes no código.

## 10. Validações executadas

### Automáticas (`npm run check:governance`, também dentro de `npm test`)

| Checagem | Regra |
|---|---|
| `doc-links`, `doc-paths` | DOC-02: links e caminhos citados existem |
| `catalog-coverage` | DOC-01: todo arquivo de código tem módulo; todo catalogado existe; módulos no índice |
| `api-coverage`, `table-coverage` | DOC-01: toda rota de `app.Map*`/`MapMethods` está em `api.md`; toda tabela em `database.md` |
| `event-coverage` | RT-02: todo evento empurrado por `PushToUsersAsync` está em `realtime.md` |
| `rule-ids`, `rule-paths`, `agent-frontmatter`, `skill-frontmatter` | DOC-03 (inclui YAML inválido, que faz o Claude Code descartar o agente) |
| `diagram-sync` | diagrama de dependências igual ao `index.json` |
| `ui-layer-imports`, `pure-module-imports` | ARQ-03 |
| `database-no-http` | ARQ-04 (parcial) |
| `no-template-residue` | ARQ-05 |
| `raw-fetch` | FE-01 (com exceções nomeadas) |
| `use-client` | FE-02 (com débito nomeado) |
| `no-global-state` | FE-04 |
| `icon-library` | UI-03 |
| `no-third-party-brand` | UI-08 (cor e fonte) |
| `auth-rate-limit` | BE-03 |
| `no-orm` | BE-04/DB-02 (dependências) |
| `env-documented` | SEC-03 |
| `no-analytics` | SEC-04 |
| `no-exception-leak`, `backend-empty-catch` | BE-07 |
| `handler-cancellation` | BE-08 |
| `frontend-empty-catch` | FE-09 |
| `no-console-log` | OBS-02 |

O verificador foi testado por mutação numa cópia do repositório: 30
violações injetadas, uma por vez, e as 30 foram detectadas pela checagem
esperada; a cópia sem mutação passa.

### Segunda rodada (mesmo dia)

- Documentadas 11 rotas que faltavam em `api.md` (readiness, versão do app,
  manifesto do desktop, relato de bug, prévia de convite e as 6 de cargos), as
  tabelas `server_roles`/`server_member_roles` e o evento `roles_changed`.
- Regras novas: BE-07 (falhas no backend), BE-08 (cancelamento e
  concorrência), FE-09 (destino das falhas no frontend), OBS-01 (liveness e
  readiness), OBS-02 (diagnóstico sem telemetria). Todas descrevem padrões já
  presentes no código; FE-09 aceita explicitamente o `.catch(() => undefined)`
  de melhor esforço (47 usos) em vez de tratá-lo como violação.
- Corrigido um erro desta própria estruturação: um `:` sem aspas na
  `description` do `dev-concord` tornava o YAML inválido e o agente sumia.

### Resultados

| Comando | Baseline (`9d7dac1`) | Depois |
|---|---|---|
| `npm run lint` | 19 erros, 37 avisos | 19 erros, 37 avisos (idêntico; nada novo em `tools/` nem `tests/governance.test.mjs`) |
| `npm test` | 368/383 (15 falhas) | 369/384 (15 falhas) |
| `dotnet build backend` / `dotnet test tests/backend` | ok / 102 aprovados, 1 ignorado | não reexecutado: nenhum `.cs`/`.csproj` mudou |
| `npm run check:governance` | — (não existia) | limpo |

### 10.1 Comparação

O conjunto de testes que falham depois é **exatamente o mesmo** do baseline
(comparação da lista `test at …` das duas execuções). O único teste a mais é
`tests/governance.test.mjs`, que passa. As 15 falhas são preexistentes (P-19).

### Dependem de revisão humana

Todas as regras marcadas "humana" em `rules.md`, entre elas: ARQ-01 em código
novo, ARQ-06/07 (origem nova na CSP), FE-03/05/07, UI-01/02/04/05/06, BE-01/02,
DB-01 (statement editado em vez de acrescentado), SEC-01/02/05, RT-01/02,
TST-01. Estar escrita em Markdown **não** garante nenhuma delas.

### Terceira rodada (decisões do dono, 2026-11-01)

| Item | Resultado |
|---|---|
| ADR 0001 | "Nenhuma mídia no backend" passa a valer para a mídia **da chamada**; anexos do chat e soundboard ficam fora. `CLAUDE.md` e ARQ-01 reescritos |
| ADR 0002 | Implementado (`dev-concord`, revalidado): `API_URL`/`MEDIA_CDN_URL` de runtime pela `<meta name="concord-config">`, CSP montada da `API_URL`, STUN de `ICE_STUN_URLS` no backend, `frontend/Dockerfile` sem `NEXT_PUBLIC_*` |
| Correção pós-revisão | A primeira versão lia a meta **no import** (`export const API_URL = …`): um script `async` do `<head>` podia avaliar o módulo antes de a meta existir e congelar `http://localhost:8080`. Agora é `apiUrl()`/`mediaCdnUrl()`, lido no uso e memorizado só depois que a meta aparece; teste de regressão em `tests/runtime-config.test.mjs` |
| Baseline | **Verde**: lint 0 erros (eram 19), `npm test` 403/403 (eram 15 falhas), backend 118 aprovados + 1 ignorado, desktop 96/96. Um dos 15 era regressão real (3 `title=` nativos em vez de `data-tooltip`), corrigida no código |
| Formatação | `dotnet format --verify-no-changes` ligado (`npm run format:check`, `format:check:desktop`); o código já estava formatado, salvo um comentário em `Program.cs` |
| CI | `.github/workflows/ci.yml`: job próprio de governança, `dotnet format` no backend, job do desktop no Windows (runtime .NET 8 + 10). **Ainda não versionado** |
| Consolidação | `AGENTS.md` virou ponteiro para o `CLAUDE.md`; em `.claude/docs/arquitetura.md`, as seções Camadas, Contratos de API, Fluxos-chave e Deploy viraram ponteiros (−120 linhas), depois de mover para `api.md` e `workflows.md` os fatos que só existiam ali |
| Medição de tokens | `tools/measure-context.mjs` (sessões headless só leitura, antes = tag, depois = árvore atual); resultado na §12 |

Pontos do ADR 0002 que pedem ação no Railway antes do próximo deploy: criar
`API_URL=https://${{backend.RAILWAY_PUBLIC_DOMAIN}}` (e `MEDIA_CDN_URL`) no
serviço frontend. Sem isso, o fallback lê `NEXT_PUBLIC_API_URL` **só se** ela
for variável de serviço (e não apenas build arg). A CSP agora libera só o
`wss:` do próprio backend: um frontend de homologação não fala mais com o
backend de produção.

## 11. Tag Git

`finecall/pre-ai-governance-v1` — anotada, local, aponta para
`9d7dac19e3413ecb14cc8d9204ffceac7ab17d71` ("fix: teste de conexão mede o
upload pela taxa enviada quando falta a estimativa"). No momento da criação a
árvore tinha `.github/` não versionado: a tag representa só o commit, não
esse diretório. Não foi publicada no remoto. Nenhum commit foi feito.

## 12. Pendências e recomendações futuras

**Decisões do dono (bloqueiam a coerência das regras):**
1. ~~P-08~~ — decidido em 2026-11-01: a regra vale para a mídia da chamada (ADR 0001).
2. ~~P-09/P-10~~ — ADR 0002 aprovado e implementado; falta criar `API_URL` no Railway.
3. P-14 — versionar `.github/workflows/ci.yml` (o ambiente bloqueia o commit
   desse arquivo por agente; precisa ser feito pelo dono).
4. P-18 — remover as cinco variáveis `DESKTOP_*` obsoletas do `backend/.env.example`.

**Débito técnico (fora do escopo desta mudança):**
5. ~~P-19~~ — baseline zerado em 2026-11-01.
6. ~~FE-02~~ — `"use client"` acrescentado; exceção removida do verificador.
7. P-12/P-13 — remover `drizzle-orm`/`drizzle-kit`, o resíduo do template e
   `rendered-html.test.mjs (.orig)`.
8. P-11 — remover as rotas legadas `/api/voice/{channelId}/signal-ticket` e
   `/ice-servers` se nenhum cliente antigo depender delas.
9. P-16 — continuar extraindo lógica de `room-client.tsx` (skill `refactor-code`).
10. ~~P-15~~ — `dotnet format` ligado para o .NET; o frontend fica só com ESLint (decisão do dono).
11. Inspeção visual nos dois temas e no WebView2 das telas tocadas pelo
    `dev-concord` (dicas dos dois checkboxes, login/redefinição de senha) —
    ninguém abriu no navegador.
12. Confirmar se as configurações do servidor devem abrir para **dono ou
    admin** (o teste novo trava o comportamento atual; o antigo era só dono).

**Medição de contexto (sem números inventados):**
- Sempre carregado: `CLAUDE.md` passou de 2.730 para 6.456 bytes (+3,7 KB),
  mais ~2,4 KB de descrições de skill e ~1,3 KB de descrições de agente. É
  custo fixo maior por sessão.
- Removido: o `dev-concord` exigia ler por inteiro `arquitetura.md`,
  `convencoes.md` e `design-system.md` (135 KB juntos) no início de toda tarefa
  delegada; agora lê o índice e só a seção do módulo. As regras por diretório
  (0,6–1,6 KB cada) só carregam quando um arquivo do escopo é lido.
- **Medido em 2026-11-01** com `node tools/measure-context.mjs` (sessões
  headless só leitura; antes = tag, depois = árvore atual; N=1 por célula).
  As duas sessões de reconexão da 1ª execução bateram no limite de uso e foram
  repetidas com `--tasks reconnect`; os números abaixo são só de sessões completas.

  | Tarefa | Antes US$ | Depois US$ | Turnos antes → depois | Entrada (novos+cache) antes → depois |
  |---|---|---|---|---|
  | Bug de UI (contraste do mic) | 0,513 | 0,503 | 10 → 19 | 264 mil → 527 mil |
  | Endpoint novo (fixar mensagem) | 0,717 | 0,519 | 17 → 17 | 397 mil → 295 mil |
  | Diagnóstico de reconexão | 1,293 | 1,265 | 21 → 34 | 721 mil → 1,19 mi |
  | **Total** | **2,523** | **2,287 (−9%)** | 48 → 70 | 1,38 mi → 2,01 mi |

  **Leitura honesta:** não há economia clara de tokens. O custo caiu 9%, mas
  com uma única amostra por célula isso está dentro do ruído, e o volume de
  entrada **subiu** em duas das três tarefas: o agente de "depois" faz mais
  turnos porque consulta regras, skills e o índice (a maior parte entra como
  leitura de cache, que é barata, por isso o custo não acompanha). Só a tarefa
  do endpoint ficou nitidamente mais barata (−28%).
  **Qualidade:** equivalente. As respostas de "depois" seguem as skills e
  citam as regras e os testes que travam o comportamento (no bug de UI,
  evitaram propor uma mudança que um teste existente rejeitaria); a de "antes"
  achou um diagnóstico mais fino no bug de UI (ícone mudo **e** desativado a
  40% de opacidade). O ganho da estruturação, no que foi medido, é de
  consistência com as regras, não de custo.
  Para reduzir ruído: `node tools/measure-context.mjs --runs 3`.
