# Dispeak

Sala privada para um grupo pequeno assistir algo junto, com voz, chat e votação
de pausa. Frontend React 19 + vinext (Vite + RSC) + Tailwind 4 publicado como
Cloudflare Worker; backend ASP.NET Core 10 minimal API (`Circulo.Api`, Npgsql
cru); PostgreSQL 17; voz em malha WebRTC P2P, tela e webcam pelo Cloudflare
Realtime SFU (simulcast, quadros cifrados ponta a ponta) com fallback mesh;
cliente Windows em WPF + WebView2 (`desktop/`) e cliente Linux em Rust
sobre Chromium (`desktop-linux/`, [ADR 0007](docs/adr/0007-desktop-linux-em-rust.md)). Guia de transmissão:
[`docs/transmissao.md`](docs/transmissao.md).

Este arquivo é um **índice**. O detalhe está nos documentos linkados: abra só o
que a tarefa pede.

## Não negociável

- **O backend nunca vê nem persiste a mídia da chamada** — nem microfone,
  webcam, tela ou áudio da tela em tempo real, sem exceções. Ele guarda
  contas/salas/chat e faz sinalização; a supressão de ruído (inclusive o
  perfil "Forte") roda só no navegador. A antiga exceção de 2026-10-14
  (round-trip do microfone por um serviço de aprimoramento no backend) foi
  removida por inteiro em 2026-10-29. Anexos publicados no chat (imagem, GIF,
  figurinha, nota de voz gravada) e clipes do soundboard podem passar pelo
  backend para o R2 ou pelo proxy (decisão de 2026-11-01,
  [ADR 0001](docs/adr/0001-audio-fora-da-chamada.md)). Qualquer proposta de
  levar mídia ao vivo ao backend exige uma decisão explícita, documentada aqui
  antes de implementar. O SFU da Cloudflare só encaminha quadros cifrados no
  navegador, com chave trocada pelo datachannel P2P (decisão de 2026-11-09,
  [ADR 0004](docs/adr/0004-criptografia-ponta-a-ponta-no-sfu.md)): nunca
  publique nem assista pelo SFU em claro.
- **UI em pt-BR acentuado**, identificadores em inglês.
- **Tailwind CSS no JSX** é o padrão de estilo do frontend (decisão de 2026-09-10,
  substitui o antigo sistema de classes semânticas retrô). Componentes de UI
  compartilhados vivem em `frontend/app/ui/`; evite CSS solto fora do Tailwind.
- **Nenhum parâmetro de conexão (URL de sinalização, ICE/STUN/TURN, tickets)
  fica hardcoded ou em env do frontend** — sempre resolvido em runtime a partir
  do backend, como já é o caso de `/api/calls/{roomId}/ice-servers`.
  Desde 2026-11-01 ([ADR 0002](docs/adr/0002-configuracao-de-conexao-em-runtime.md)):
  a URL do backend é a variável de **runtime** `API_URL` do serviço frontend,
  entregue ao navegador pela `<meta name="dispeak-config">` e lida com
  `apiUrl()` no momento do uso; o STUN vem do backend (`ICE_STUN_URLS`). Não
  crie `NEXT_PUBLIC_*` nem constante de conexão avaliada no import.
- **Origem nova (API, `wss:`, mídia) precisa entrar na CSP em `frontend/worker/index.ts`.**
  O `wss:` do backend já sai da `API_URL`; origem de terceiro ainda é manual.
- Sem analytics, sem dependência supérflua, **sem contornar DRM**. Exceção
  única (decisão de 2026-11-11, [ADR 0006](docs/adr/0006-relatorio-automatico-de-qualidade.md)):
  o relatório automático de transmissão ruim — só o log de estatísticas da
  tela (nunca mídia, IP ou candidato ICE), só com problema sustentado, com aviso
  e opt-out, para o e-mail do dono, no máximo 5 por dia. Desde 2026-11-12 cobre
  também a falha ao abrir uma transmissão de tela (clicou em Assistir e nunca
  abriu): só estados e números da conexão dos dois lados, mesmo aviso, opt-out
  e limite compartilhado. Desde 2026-12-02 cobre a chamada presa reconectando
  (linha do tempo da reconexão da própria pessoa, mesmo aviso e opt-out, limite
  próprio de 5/dia); o backend tem contadores da sinalização para o administrador.
- **Layout de comunidade é permitido** (decisão de 2026-10-26, substitui a
  antiga proibição): barra vertical de servidores + lista de canais + chat +
  lista de membros lado a lado. O limite continua sendo propriedade
  intelectual: **nunca** extrair/copiar código, CSS, ícones, logo, sons, fonte
  ou cor de marca de outro produto (UI-08) — a implementação e os assets são
  do Dispeak (tokens próprios,
  ícones Remix Icon `@remixicon/react`, tema claro/escuro).
- **Commits e PRs sem atribuição de IA**: nunca adicione `Co-Authored-By: Claude`,
  "Generated with Claude Code" ou link de sessão. O autor é só o dono do repositório
  (desativado também em `.claude/settings.json` → `attribution`).
- **A descrição do commit é em linguagem natural, não técnica.** Ela vira a nota
  da release que o usuário final lê (o workflow `desktop-release.yml` publica só
  a descrição, sem o título): diga o que mudou para quem usa o app, sem nomes de
  arquivo, classe, função, biblioteca ou jargão. Exemplo: "A chamada não
  engasga mais ao compartilhar a tela", e não "corrige race no encoder WGC".
- Desempenho ruim se corrige na causa (encoder por hardware, codec, bug);
  nunca reduzindo resolução, fps ou bitrate.

## Onde está cada coisa

| Preciso de… | Abra |
|---|---|
| Achar o módulo/arquivo de uma funcionalidade | [`docs/modules/index.md`](docs/modules/index.md) → [`docs/agent-index/index.json`](docs/agent-index/index.json) |
| Regras com ID, justificativa e validação | [`docs/architecture/rules.md`](docs/architecture/rules.md) |
| Estado real, problemas e conflitos conhecidos | [`docs/architecture/current-state.md`](docs/architecture/current-state.md) |
| Diagramas (contexto, containers, componentes, fluxo) | [`docs/diagrams/`](docs/diagrams/README.md) |
| Decisões de arquitetura | [`docs/adr/`](docs/adr/README.md) |
| Protocolos, contratos e fluxos em profundidade | [`.claude/docs/arquitetura.md`](.claude/docs/arquitetura.md) (1300 linhas: busque a seção) |
| Estilo de código com exemplos | [`.claude/docs/convencoes.md`](.claude/docs/convencoes.md) |
| Tokens, componentes e checklist visual | [`.claude/docs/design-system.md`](.claude/docs/design-system.md) |

As regras por diretório estão em `.claude/rules/` e carregam sozinhas quando um
arquivo do escopo é lido. Conflito entre documentos: siga a política de
precedência em `docs/architecture/rules.md`. Em fato sobre o código, o código vence.

## Como descobrir contexto (barato → caro)

1. Identifique o módulo pela tabela de [`docs/modules/index.md`](docs/modules/index.md).
2. Leia só a seção do documento do módulo em `docs/agent-index/`.
3. Busque o símbolo com Grep; leia o trecho e os chamadores, não o arquivo.
   `frontend/app/room-client.tsx` e `frontend/app/workspace-client.tsx` (tamanho
   atual na "Foto do repositório" que o hook de início de sessão injeta)
   não se leem inteiros. Exceção: mudança na conexão de voz/tela exige ler o
   caminho de conexão completo (ver o agente `dev-dispeak`, passo "Mapear").
4. Não abra `node_modules/`, `dist/`, `.vinext/`, `bin/`, `obj/`,
   `.claude/worktrees/`.

## Skills e agentes

| Intenção | Use |
|---|---|
| Correção pequena e localizada, pergunta, leitura | agente principal, sem delegar |
| Funcionalidade nova ou mudança em várias camadas | skill `implement-feature`; se for grande, delegue ao agente `dev-dispeak` |
| Bug | skill `fix-bug` |
| Refatoração sem mudar comportamento | skill `refactor-code` |
| Tabela, coluna ou índice novo | skill `database-migration` |
| Mudança de fronteira, topologia de mídia, nova dependência estrutural | skill `architecture-change` (ADR antes do código) |
| Tela, componente, estilo ou texto da UI (sem WebRTC) | agente `frontend-dispeak` (implementa e confere por captura de tela) |
| Diagnóstico de voz/tela/webcam/reconexão/SFU | agente `midia-webrtc` (só diagnostica; quem implementa é `dev-dispeak` ou o principal) |
| Princípios de UI/UX, movimento e microinterações ao criar/polir tela (o design system e `.claude/rules/ui.md` vencem) | skill `ui-craft` |
| Auditar acabamento visual e sinais de "feito por IA" antes de publicar | skill `ui-review` |
| Revisar um diff antes de commit/PR, inclusive segurança | skill `review-change` ou agente `revisor-dispeak` para revisão independente |
| Rota, tabela, evento, módulo ou env nova | skill `update-documentation` |

Quem abriu a tarefa integra o resultado: re-roda as validações e confere o diff
do subagente antes de dar por concluído.

## Comandos

```bash
npm run setup                       # instala as dependências do frontend (npm ci em frontend/)
npm run dev                         # frontend em :3000
dotnet run --project backend        # backend em :8080
docker compose up --build           # stack completa (postgres + backend + frontend)
npm run lint                        # eslint flat (react-hooks, jsx-a11y, next)
npm test                            # builda e roda node --test (inclui governança)
npm run test:backend                # xunit de tests/backend
dotnet test desktop/Concord.Desktop.Tests   # desktop, só Windows
npm run check:governance            # links, catálogo, regras automáticas
npm run format:check                # dotnet format do backend e dos testes (desktop: format:check:desktop)
```

O frontend inteiro (código, `package.json`, configs Vite/TS/ESLint, `Dockerfile`) vive em `frontend/`; o `package.json` da raiz só repassa os comandos. `tests/` fica na raiz porque cobre frontend, backend e desktop.
Node ≥ 22.18, .NET 10. O baseline é **verde** desde 2026-11-01 (0 erros de lint,
todos os testes passando): qualquer falha é nova e é sua.

## Sem ORM nem template de terceiros

O resíduo do template vinext/OpenAI (`db/`, `drizzle/`, `examples/`,
`chatgpt-auth`, `.openai/`, `sites-vite-plugin`) foi removido em
2026-11-02. Dados só pelo backend (Npgsql); não reintroduza ORM, D1 nem hospedagem
da OpenAI (ARQ-05).
