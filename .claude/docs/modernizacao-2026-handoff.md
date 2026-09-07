# Handoff — Modernização visual 2026 do Concord

Este documento existe pra qualquer sessão/modelo novo continuar o trabalho de
modernização visual do Concord sem precisar reconstruir contexto do zero.
Leia isto primeiro, depois siga para os documentos permanentes do projeto.

## Onde o trabalho está

- **Worktree git**: `C:\Users\lucas\Documents\ChatGPT\finneCall\.claude\worktrees\ui-modernizacao-2026`
- **Branch**: `worktree-ui-modernizacao-2026` (criada a partir de `main`, nunca
  dividida com push/merge ainda — está só local).
- **NÃO** foi dado push nem aberto PR. Todos os commits abaixo são locais.
- O checkout principal em `C:\Users\lucas\Documents\ChatGPT\finneCall` (fora
  do worktree) está intocado — só a documentação (`AGENTS.md`,
  `.claude/agents/dev-concord.md`, `.claude/docs/design-system.md`) tinha
  mudanças pendentes não commitadas ali, que foram replicadas manualmente no
  worktree e commitadas lá (commit `a57d43b`).

## Commits feitos até agora (mais recente primeiro)

```
0430183 Modernização 2026 etapa 6: consolida voz (voice-tree, voice-dock, own-profile-popover)
b65d6ad Modernização 2026 etapa 5: consolida chat/composer e corrige bugs de cascata (mention/typing/voice-recording, hover do seletor de mídia)
e3721bd Modernização 2026 etapa 4: consolida sidebar de canais e voz (channel-list, channel-row, voice-tree, voice-dock)
e76d047 Modernização 2026 etapa 3: consolida login/conta e casca global (window-title, community-account, server-switcher)
a57d43b Formaliza contrato de governanca visual permanente
```

Uma etapa 7 (transmissão/player/catálogo) pode estar em andamento ou já
commitada dependendo de quando este handoff foi lido — confira
`git log --oneline -10` no worktree antes de continuar.

## O que é este trabalho

O usuário pediu modernização visual **integral** do Concord como produto
único (não tela por tela), preservando a identidade verde-mineral/bege/grafite
e a densidade retrô-evoluída, sem copiar Discord/Teams/Slack nem parecer SaaS
genérico de IA. O trabalho foi dividido em 9 etapas, documentadas com detalhe
em **`.claude/docs/design-system.md`**, seção **"Modernização 2026 (em
andamento, por etapas)"**. Essa seção é a fonte de verdade sobre o que já foi
feito — leia-a inteira, ela tem uma entrada detalhada por etapa concluída
(o que foi tocado, que bugs foram achados, o que falta).

A seção **"Governança visual permanente"**, logo abaixo, é o contrato de
qualidade que toda etapa (passada e futura) precisa seguir: reuso de
tokens/classes existentes, sem `!important`, sem terceira paleta, consolidar
a regra canônica em vez de empilhar override, tema claro/escuro equivalentes,
estados de interação coerentes, revisão da tela inteira antes de declarar
concluído.

## Padrão descoberto e repetido em TODAS as etapas até agora

Cada etapa (3 a 6, muito provavelmente 7 também) encontrou o mesmo problema
estrutural: `app/globals.css` tem, para a mesma classe, uma regra "legada"
perto do topo do arquivo (de antes das passadas de modernização) e uma regra
"moderna" centenas de linhas depois — e a aparência final só funcionava
porque a legada fornecia propriedades estruturais (`display`, `width`,
`align-items`, cor base) que a moderna nunca redeclarava, dependendo
silenciosamente da ordem de cascata. Isso já causou bugs reais e ativos (não
só "CSS feio"): layout quebrado em avisos do composer, texto branco
ilegível no hover de abas, um rótulo forçado a uppercase por especificidade
acidental de um seletor genérico vizinho. **Ao tocar qualquer classe nova,
procure ativamente esse padrão antes de assumir que a regra "moderna" é a
única fonte de verdade** — grep pela classe no arquivo inteiro, não só na
primeira ocorrência.

## Etapas pendentes (7, 8, 9)

Confira o estado real em `design-system.md` antes de começar — pode ser que
a Etapa 7 já tenha sido concluída por uma rodada anterior deste handoff.

- **Etapa 7 — transmissão/player e catálogo**: `.broadcast-panel`,
  `.retro-player`/`.retro-video`, `.stream-spec`, `.ascii-empty`,
  `.old-camera`, `.share-source`/`.share-options`/`.stop-button`, e o
  catálogo/Watch Together (busca YouTube, catálogo FilmesJr, player de
  sincronização) — classes reais a confirmar via grep em `app/room-client.tsx`
  (arquivo de ~3800 linhas que coordena tudo de mídia; leia com calma, não
  toque em lógica de WebRTC/mesh/renegociação, só JSX/CSS visual).
- **Etapa 8 — unificação estrutural de modais, popovers e toasts**: auditar
  todos os `.retro-modal`/dialogs/popovers/toasts do app inteiro e consolidar
  estrutura, elevação, backdrop, fechamento (botão × / clique no backdrop /
  Escape quando não-destrutivo), mapa de camadas `--layer-*`, animação e
  `prefers-reduced-motion`.
- **Etapa 9 — responsividade, tema final e revisão geral**: telas estreitas
  (breakpoints 1050/900/720/600px já documentados), paridade real claro/escuro
  em tudo que foi tocado nas etapas anteriores, comportamento no WebView2 do
  app desktop, e uma passada final de `npm run lint`/`npm test`/inspeção
  visual completa. Também é o momento de atualizar `design-system.md` pra
  fechar a lista de etapas (todas concluídas) e revisar se sobrou algo do
  "O que ainda não foi feito" documentado no topo do arquivo.

## Como continuar (processo que funcionou bem nas etapas 3-6)

1. Use o agente **`dev-concord`** (`.claude/agents/dev-concord.md`) para cada
   etapa — ele já sabe ler `arquitetura.md`/`convencoes.md`/`design-system.md`
   primeiro e seguir as convenções de código do projeto.
2. Dê ao agente um prompt autocontido (ele não tem memória desta conversa):
   qual etapa, escopo concreto (classes/arquivos), o que NÃO tocar (etapas já
   feitas), e mande explicitamente rodar `npm run lint`/`npm test` de verdade
   e comparar com a baseline (**58 problemas de lint — 25 erros/33 avisos —
   e 9 testes falhando em `tests/rendered-html.test.mjs`, ambos pré-existentes
   e estáveis desde a Etapa 3; não é necessário corrigi-los, só não piorar**).
3. Depois que o agente terminar e commitar, rode você mesmo `npm run lint`
   pra conferir os números batem com a baseline antes de seguir pra próxima
   etapa (mais barato que reler o diff inteiro).
4. Cada etapa deve terminar com um commit local (sem push) e uma atualização
   da seção de etapas do `design-system.md`.

## Infraestrutura local (já configurada nesta máquina)

Nada disso existia antes desta sessão — foi instalado especificamente pra
permitir verificação real (lint/test/build/inspeção visual), com autorização
do usuário:

- **Node.js LTS** instalado via winget (`OpenJS.NodeJS.LTS`). Não fica no
  PATH de sessões novas do Bash automaticamente — prefixe os comandos com
  `export PATH="/c/Program Files/nodejs:$PATH"`.
- **`node_modules/` já instalado** neste worktree (rodei `npm install` aqui,
  é uma cópia separada da do checkout principal).
- **.NET 10 SDK** instalado via winget (`Microsoft.DotNet.SDK.10`) — o SDK que
  já vinha na máquina era só 9.0.317, insuficiente (`Circulo.Api.csproj` pede
  net10.0).
- **PostgreSQL 17** instalado via winget (`PostgreSQL.PostgreSQL.17`), rodando
  como serviço Windows (`postgresql-x64-17`). Superusuário `postgres` com
  senha `postgres` (default do instalador, não alterada).
- **Banco de teste criado**: usuário `circulo` / senha `concord-dev-local`,
  banco `circulo` (mesmo nome que `backend/.env.example` espera).
- **`backend/.env` criado** (gitignored, não é o `.env.example`) com
  `DATABASE_URL=Host=localhost;Port=5432;Database=circulo;Username=circulo;Password=concord-dev-local`
  e o resto copiado de `.env.example`.
- **Atenção**: o backend real (ASP.NET) **não lê `.env`/`backend/.env`
  sozinho** — isso é só usado pelo `docker compose`. Pra rodar
  `dotnet run --project backend` fora do Docker, exporte as variáveis
  manualmente antes:
  ```
  export DATABASE_URL="Host=localhost;Port=5432;Database=circulo;Username=circulo;Password=concord-dev-local"
  export FRONTEND_URL="http://localhost:3000"
  export PUBLIC_API_URL="http://localhost:8080"
  export ASPNETCORE_URLS="http://localhost:8080"
  dotnet run --project backend
  ```
  Sem `ASPNETCORE_URLS`, o Kestrel sobe na porta 5000 por padrão, não 8080
  (o frontend espera 8080).
- **Conta de teste já criada** no banco (primeira conta = admin automático):
  - E-mail: `admin@concord.local`
  - Usuário: `admin`
  - Senha: `concord-teste-123`
  - Já existe um servidor de teste ("Sala dos Amigos") com um canal de texto
    ("geral") e um de voz ("sala principal"), e algumas mensagens de teste
    (uma com menção `@admin` e link, uma mensagem longa pra testar quebra de
    linha, uma curta).
- **Cuidado com conflito de file-watcher**: rodar `dotnet build`/`dotnet run`
  enquanto o `npm run dev` (vinext/Vite) está de olho na árvore inteira do
  worktree pode derrubar o dev server do frontend com `EBUSY` no
  `backend/obj/...cache` (o watcher do Vite tenta observar
  `backend/obj/Debug/net10.0/...` e trava quando o dotnet escreve nele ao
  mesmo tempo). Se isso acontecer, só reiniciar `npm run dev` resolve; não é
  um bug do código, é um efeito colateral de rodar os dois em paralelo nessa
  máquina.

## Verificação visual — pendente

O objetivo era usar a extensão Claude em Chrome pra inspecionar visualmente
cada etapa (claro/escuro, estados de interação, viewports estreitas), como o
"Governança visual permanente" exige. **A extensão ficou instável/desconectando
durante esta sessão** (provavelmente por ser uma sessão em background sem o
Chrome em foco) — consegui confirmar visualmente só a Etapa 3 (tela de login
e cadastro, claro e escuro). As Etapas 4, 5, 6 (e o que vier depois) **não
foram verificadas visualmente**, só por revisão de código + lint/test. A
lista completa de estados que cada etapa pediu pra verificar está registrada
no corpo de cada entrada de etapa em `design-system.md`. Se a extensão do
Chrome estiver estável na próxima sessão, vale fazer essa inspeção antes de
declarar o trabalho pronto — é um requisito explícito da Governança visual
permanente, não um nice-to-have.

## Quando tudo estiver pronto

- Rodar uma passada final de `npm run lint` e `npm test` e comparar com a
  baseline documentada acima.
- Fazer (ou pedir que o usuário faça) a inspeção visual real pendente.
- Não dar push nem abrir PR sem o usuário pedir explicitamente — os commits
  ficam no branch local `worktree-ui-modernizacao-2026` até então.
