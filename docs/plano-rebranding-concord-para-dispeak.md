# Plano: terminar o rebranding Concord → Dispeak

> Premissa: o nome novo é **Dispeak** (é o que o README, o AppData e o `legacy-storage.ts` já usam).
> Se o nome desejado for outro, troque antes de começar.

## Estado atual (levantado no repositório)

Já feito (a marca visível): título/README, pasta AppData (`Concord` → `Dispeak` com migração), prefixo de
localStorage (`concord-*` → `dispeak-*` com cópia legada em `app/legacy-storage.ts`), rotas
`/__dispeak/*` (as `/__concord/*` ficam como `LEGACY_*` no worker), repo de releases `dispeak-releases`.

Falta: ~211 arquivos ainda citam "Concord" (~400 ocorrências). Resumo por área:

| Área | O que sobrou |
|---|---|
| Desktop (C#) | pasta/projeto/namespace/assembly `Concord.Desktop` e `Concord.Desktop.Tests` (~110 arquivos), `app.manifest`, `InternalsVisibleTo`, ícones `concord*.ico`, `SingleInstance` (`ConcordDesktop`), `ConcordDesktop-win-Setup.exe` |
| Variáveis de ambiente | `CONCORD_WEB_URL`, `CONCORD_API_URL`, `CONCORD_ENCODER_DUMP`, `CONCORD_CAPTURE_TRACE`, `CONCORD_CAPTURE_NV*` |
| Frontend | `app/concord-desktop.ts` (`isConcordDesktop`, `ensureConcordDesktopBridge`), `room-client/concord-events.ts` (`ConcordEvent`, `concordEvents`…), `public/concord-mark*.png`, classe CSS `concord-tooltip`, canal de dados `concord-control`, `package.json` (`concord`, `concord-chat`), logs `Concord:` |
| Backend | chaves Redis `concord:*` (VoiceRealtimeBackplane), prefixo R2 `concord/`, `client_key=concord_chat` (Giphy), `SetupFileName`, comentários |
| Infra/CI | `ci.yml` e `desktop-release.yml` (caminhos `Concord.Desktop*`), `docker-compose.yml` (`name: concord-chat`, bucket `concord-media`), `.env.example` |
| Domínios | `concord-chat-production.up.railway.app`, `concord-chat-homologacao…`, `concordbeta.lucasmoreira.cc`, `concord.exemplo.dev` |
| Docs/agentes | `CLAUDE.md`, `.claude/**`, `docs/**` (adr, agent-index, architecture, diagrams, modules), `desktop/README.md`, `tests/concord-events.test.mjs` |

## Princípio

Separar **o que é só nome** (seguro, mecânico) de **o que é contrato persistido ou externo** (exige
compatibilidade ou migração). Nada do segundo grupo é renomeado sem ponte de compatibilidade.

## Fases

### Fase 0 — Preparação
1. Commitar ou guardar o trabalho pendente (`.claude/*`, `CLAUDE.md`, `tools/check-governance.mjs`, `TODO.md`) para o rebranding ficar em commits próprios.
2. Criar a branch `chore/rebranding-dispeak`.
3. Linha de base: `npm run` dos testes do frontend, `dotnet test` do backend e do desktop, `dotnet format --verify-no-changes`, `tools/check-governance.mjs`. Anotar o que já falha.
4. Gerar a lista de ocorrências (`git grep -il concord`) para conferir no fim.

### Fase 1 — Texto sem efeito em runtime (baixo risco)
- Comentários, XML-docs, docs (`docs/**`, `.claude/**`, `CLAUDE.md`, READMEs, `agent-index`), mensagens de log e de commit de release.
- Texto exibido ao usuário que ainda diga "Concord" (ex.: `ServerRoles.cs`, splash, tray, notificações).
- Regenerar `docs/agent-index/index.json` se houver script; senão editar à mão.

### Fase 2 — Frontend (nomes internos)
- `git mv` de `app/concord-desktop.ts` → `app/dispeak-desktop.ts` e `room-client/concord-events.ts` → `dispeak-events.ts` (+ teste `tests/dispeak-events.test.mjs`); renomear símbolos (`isDispeakDesktop`, `ensureDispeakDesktopBridge`, `DispeakEvent`, `dispeakEvents`, `installDispeakEventCapture`, `DispeakDisplayMediaOptions`…) e imports.
- Prefixo dos logs capturados (`Concord:` → `Dispeak:`): **aceitar os dois** no filtro por um ciclo, porque um desktop antigo ainda pode emitir o prefixo velho.
- Assets: `concord-mark*.png` → `dispeak-mark*.png`, atualizar README e `<picture>`.
- Classe CSS `concord-tooltip` / keyframes → `dispeak-tooltip`.
- `package.json`/lockfile: `concord`, `concord-chat` → `dispeak`, `dispeak-chat` (conferir se Railway/Cloudflare usam o nome do pacote).
- Canal WebRTC `concord-control` → `dispeak-control`: **protocolo entre pares**. Fazer o receptor aceitar os dois rótulos e só depois trocar o emissor (ver Fase 6).

### Fase 3 — Desktop (C#), a maior
1. `git mv desktop/Concord.Desktop` → `desktop/Dispeak.Desktop` e `Concord.Desktop.Tests` → `Dispeak.Desktop.Tests` (e os `.csproj`, a `.sln` se existir). Usar `git mv` para preservar histórico.
2. Substituir namespace/`RootNamespace`/`AssemblyName`/`InternalsVisibleTo`/`app.manifest` (`Dispeak.Desktop.app`).
3. Ícones: `concord*.ico` → `dispeak*.ico` e ajustar `ApplicationIcon`, `Resource`, `BrandIcon.cs` e `BrandIconTests`.
4. `SingleInstance.DefaultName` (`ConcordDesktop[.Dev]` → `DispeakDesktop[.Dev]`): na troca, uma instância antiga ainda aberta não bloqueia a nova — aceitável, mas anotar.
5. Variáveis de ambiente `CONCORD_*` → `DISPEAK_*`, lendo **as duas** (nova primeiro, antiga como fallback) em `DesktopEnvironment`/`BackendEndpoint`/`CaptureTrace`/`EncoderDump`; remover o fallback depois.
6. Rodar `dotnet build`, `dotnet test`, `dotnet format` ao final da fase.

### Fase 4 — Instalador, atualização e release (**ponto crítico**)
- O ID do pacote Velopack (`ConcordDesktop`) define o diretório de instalação e o feed. Mudar o ID **quebra a atualização automática** das instalações existentes (elas procuram `ConcordDesktop-*-full.nupkg`).
- Decisão necessária: (a) manter o ID interno `ConcordDesktop` por compatibilidade e mudar só o nome exibido; ou (b) publicar uma última versão “ponte” no ID antigo que baixa o instalador novo `DispeakDesktop-win-Setup.exe`. Recomendação: **(a) agora, (b) quando houver base de usuários que justifique**.
- Atualizar `DesktopFeedService.SetupFileName`, `desktop-release.yml` (caminhos, textos, `FRONTEND_URL`), `ci.yml` (caminhos `Dispeak.Desktop*`) e `package.json` (`format:check:desktop`).
- Testar um release de ponta a ponta num canal/tag de teste antes do real.

### Fase 5 — Backend e infraestrutura persistida
- Redis `concord:*` → `dispeak:*` (`VoiceRealtimeBackplane`): chaves têm TTL e o formato é versionado (`v1`). Trocar o prefixo numa janela de deploy, ou durante a transição manter as duas instâncias do backend no mesmo prefixo (não misturar versões novas e antigas no mesmo Redis).
- Prefixo R2 `concord/` em `CloudflareR2Service`: **não renomear os objetos existentes** (URLs já gravadas). Mudar só o prefixo de novos uploads, ou deixar como está e documentar. Bucket `concord-media`: manter o nome (renomear bucket não existe na R2); só o padrão no `.env.example`/compose muda se for criar bucket novo.
- Giphy `client_key=concord_chat` → `dispeak_chat` (sem impacto, só métricas do provedor).
- `docker-compose.yml` `name: concord-chat` → `dispeak-chat` (cria novos volumes/containers: avisar quem roda local).
- `.env.example`: renomear variáveis conforme a Fase 3 e documentar o fallback.

### Fase 6 — Domínios e serviços externos (fora do código, precisa de você)
- Railway: renomear serviços/domínios `concord-chat-production` / `-homologacao`, ou criar domínio customizado Dispeak e manter o `.up.railway.app` antigo como redirecionamento. Atualizar CORS/origens confiáveis (`TrustedOriginPolicy`), `BackendEndpoint` padrão e os `RELEASES`/`FRONTEND_URL` do CI.
- `concordbeta.lucasmoreira.cc` → domínio novo; manter o antigo em redirecionamento 301 por um bom tempo (desktops instalados apontam para ele).
- `concord.exemplo.dev` (placeholder em testes/docs) → `dispeak.exemplo.dev`.
- Após estabilizar: remover rotas `/__concord/*`, o prefixo `concord-` de `legacy-storage.ts`, o fallback `CONCORD_*` e o rótulo `concord-control`.

### Fase 7 — Verificação e encerramento
1. `git grep -il concord` deve voltar só: arquivos de compatibilidade marcados (`legacy-storage.ts`, `LEGACY_*`, `LegacyFolderName`, fallbacks de env, ADRs históricos).
2. Rodar toda a suíte (frontend, backend, desktop), `dotnet format`, `check-governance.mjs`, build do frontend e do desktop.
3. Teste manual: instalar a versão anterior, atualizar para a nova (migra AppData, localStorage e mantém login); entrar numa sala web ↔ desktop (valida o canal de controle e o Redis).
4. Conferir CI verde, atualizar `TODO.md` e registrar a decisão num ADR curto (`docs/adr/000X-rebranding-dispeak.md`).

## Ordem de commits sugerida
1. docs/comentários → 2. frontend → 3. desktop (rename de pastas num commit só, para o `git log --follow` funcionar) → 4. CI/instalador → 5. backend/infra → 6. remoção das pontes de compatibilidade (depois de um ciclo de releases).

## Riscos principais
| Risco | Mitigação |
|---|---|
| Atualização automática do desktop quebra | Fase 4: manter ID Velopack ou publicar versão ponte |
| Usuários perdem preferências/login | já coberto por `legacy-storage.ts` e migração do AppData; testar na Fase 7 |
| Web e desktop falam protocolos diferentes durante o deploy | aceitar rótulos/prefixos antigos e novos por um ciclo |
| Redis com chaves misturadas | trocar prefixo em janela de deploy, sem versões mistas |
| `sed` global quebrando identificadores e URLs de produção | rename em fases, por área, com build e testes a cada uma; nunca substituir domínios por busca e troca |

## Decisões que preciso de você
1. Nome final exato: **Dispeak**?
2. Instalador: manter o ID Velopack antigo ou fazer versão ponte?
3. Novo domínio já existe, ou só o rename interno por enquanto?
4. Renomear os objetos/prefixo R2 e as chaves Redis, ou só o código novo?
