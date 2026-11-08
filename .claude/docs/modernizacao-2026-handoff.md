# Handoff — Modernização visual 2026 do Dispeak

**Status: as 9 etapas planejadas estão concluídas no código** (commits
`e76d047`..`7db4644`), com `npm run lint`/`npm test` estáveis na mesma
baseline desde a Etapa 3. O que falta é **inspeção visual humana completa**
(boa parte já foi verificada nesta sessão via Chrome, mas não tudo) e a
decisão de dar push/abrir PR, que ninguém tomou ainda.

Este documento existe pra qualquer sessão/modelo novo continuar (ou fechar)
o trabalho sem precisar reconstruir contexto do zero. Leia isto primeiro,
depois siga para os documentos permanentes do projeto.

## Onde o trabalho está

- **Worktree git**: `C:\Users\lucas\Documents\ChatGPT\finneCall\.claude\worktrees\ui-modernizacao-2026`
- **Branch**: `worktree-ui-modernizacao-2026` (criada a partir de `main`, nunca
  dividida com push/merge ainda — está só local).
- **NÃO** foi dado push nem aberto PR. Todos os commits abaixo são locais.
- O checkout principal em `C:\Users\lucas\Documents\ChatGPT\finneCall` (fora
  do worktree) está intocado — só a documentação (`AGENTS.md`,
  `.claude/agents/dev-dispeak.md`, `.claude/docs/design-system.md`) tinha
  mudanças pendentes não commitadas ali, que foram replicadas manualmente no
  worktree e commitadas lá (commit `a57d43b`).

## Commits feitos até agora (mais recente primeiro)

```
7db4644 Modernização 2026 etapa 9: revisão final de responsividade e tema
25b9137 Modernização 2026 etapa 8: unifica modais, popovers e toasts
b88e1d1 Modernização 2026 etapa 7: consolida player, transmissão e catálogo
1ebb752 Adiciona handoff da modernizacao 2026 para continuacao em outra sessao
0430183 Modernização 2026 etapa 6: consolida voz (voice-tree, voice-dock, own-profile-popover)
b65d6ad Modernização 2026 etapa 5: consolida chat/composer e corrige bugs de cascata (mention/typing/voice-recording, hover do seletor de mídia)
e3721bd Modernização 2026 etapa 4: consolida sidebar de canais e voz (channel-list, channel-row, voice-tree, voice-dock)
e76d047 Modernização 2026 etapa 3: consolida login/conta e casca global (window-title, community-account, server-switcher)
a57d43b Formaliza contrato de governanca visual permanente
```

Todas as 9 etapas do plano estão commitadas. Confira `git log --oneline -15`
no worktree pra confirmar que nada mudou desde então (por exemplo, se você
mesmo continuar mexendo no código antes de dar push).

## O que é este trabalho

O usuário pediu modernização visual **integral** do Dispeak como produto
único (não tela por tela), preservando a identidade verde-mineral/bege/grafite
e a densidade retrô-evoluída, sem copiar outros apps de chat nem parecer SaaS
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

## Padrão descoberto e repetido em TODAS as etapas (3 a 9, sem exceção)

Cada etapa encontrou o mesmo problema estrutural: `frontend/app/globals.css` tem, para
a mesma classe, uma regra "legada" perto do topo do arquivo (de antes das
passadas de modernização) e uma regra "moderna" centenas de linhas depois —
e a aparência final só funcionava porque a legada fornecia propriedades
estruturais (`display`, `width`, `align-items`, cor base) que a moderna nunca
redeclarava, dependendo silenciosamente da ordem de cascata. Isso causou
bugs reais e ativos, não só "CSS feio": layout quebrado em avisos do
composer, texto branco ilegível no hover de abas, um rótulo forçado a
uppercase por especificidade acidental, um botão piscando quase-branco no
hover, uma caixa marrom vazando no tema escuro de um modal, o `display:grid`
inteiro de `.classic-dialog`/`.settings-dialog` prestes a ser perdido na
Etapa 8 (pego a tempo). **Se esta lista continuar sendo escrita — ou seja,
se alguém tocar `globals.css` de novo no futuro — vale a pena considerar uma
etapa dedicada só a re-auditar o arquivo inteiro uma última vez**, já que o
padrão nunca parou de aparecer nas 7 rodadas em que foi procurado.

## Etapas — todas concluídas

As 9 etapas do plano (inventário, tokens, login/conta/casca global,
sidebar/navegação, chat/composer, voz, player/transmissão/catálogo,
unificação de modais/popovers/toasts, revisão final de responsividade/tema)
estão implementadas e commitadas. O relato completo de cada uma — o que foi
tocado, que bugs foram achados e corrigidos, e a lista de estados que pediam
conferência visual — está em `design-system.md`, seção "Modernização 2026
(em andamento, por etapas)" (o nome do título ficou desatualizado, mas o
conteúdo reflete que está tudo concluído).

**O que falta não é mais código, é verificação e a decisão de publicar**:
ver a seção "Verificação visual" abaixo pro que já foi confirmado nesta
sessão via Chrome e o que ainda não foi, e "Quando tudo estiver pronto" pro
checklist final.

## Como continuar, se algo mais for pedido (processo que funcionou nas etapas 3-9)

1. Use o agente **`dev-dispeak`** (`.claude/agents/dev-dispeak.md`) para cada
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
- **`backend/.env` criado** (gitignored, não é o `frontend/.env.example`) com
  `DATABASE_URL=Host=localhost;Port=5432;Database=circulo;Username=circulo;Password=concord-dev-local`
  e o resto copiado de `frontend/.env.example`.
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

## Verificação visual — parcialmente feita

O objetivo era usar a extensão Claude em Chrome pra inspecionar visualmente
cada etapa (claro/escuro, estados de interação, viewports estreitas), como o
"Governança visual permanente" exige. A extensão ficou instável/desconectando
várias vezes durante esta sessão (provavelmente por ser uma sessão em
background sem o Chrome em foco) — mas quando reconectou, deu pra confirmar
visualmente, em claro e escuro:

- Login e cadastro (Etapa 3).
- Chat com mensagens reais (menção `@admin`, link clicável, mensagem longa
  quebrando linha corretamente), sidebar de canais com servidor real,
  rodapé de voz/dock e card de perfil próprio (Etapas 3-6).
- Modal "Criar sala de texto" (`.classic-dialog`) e modal "Configurações
  pessoais" (`.settings-dialog`, grid de duas colunas intacto) — abertura,
  fechamento por botão × e **por tecla Esc** (a feature nova da Etapa 8).
- Foco visível (`:focus-visible`) retornando ao elemento que abriu o modal
  depois do fechamento por Esc.

**Não verificado ainda**: estar dentro de uma sala de voz de verdade (anel de
fala, múltiplos membros, teste de microfone — exige permissão real de mic,
não tentei automatizar isso pelo risco de travar num prompt do navegador),
transmissão de tela ativa, catálogo Watch Together, a maioria dos popovers
(notificações, cartão de perfil de outro usuário, menu de volume), e os
breakpoints estreitos de verdade (ver limitação de ferramenta abaixo). A
lista completa de estados que cada etapa pediu pra verificar está registrada
no corpo de cada entrada de etapa em `design-system.md`.

**Armadilha real encontrada e resolvida**: depois de várias horas com o mesmo
processo `npm run dev` rodando (sobrevivendo a múltiplas etapas e a um
`EBUSY` anterior), o Vite passou a servir uma versão **desatualizada** de
`frontend/app/workspace-client.tsx` pro navegador — especificamente, uma versão de
antes da Etapa 8 existir, sem a importação de `useEscapeClose`, mesmo com
HMR aparentemente ativo e sem erro nenhum no console. Isso fez todo teste de
"Esc fecha o modal" falhar silenciosamente (nenhum listener de `keydown` era
registrado) até eu confirmar via `fetch('/app/workspace-client.tsx')` no
console do navegador que o `useEscapeClose` realmente não estava no bundle
servido, matar o processo do dev server (`taskkill /F` no PID da porta 3000)
e subir um `npm run dev` novo. Depois do restart, tudo funcionou (Esc fecha
modal, foco visível retorna ao elemento que abriu o modal). **Lição:** depois
de várias etapas seguidas com o dev server vivo o tempo todo, se algo visual
não bater com o código-fonte, reinicie o `npm run dev` antes de assumir que é
bug de verdade — pode ser só o Vite servindo um bundle antigo.

**Outra limitação de ferramenta**: `resize_window` do Claude em Chrome não
mudou o viewport real nesta sessão (`window.innerWidth` continuou 921px
mesmo pedindo 640px) — não deu pra testar os breakpoints 720px/600px de
verdade via captura de tela. Se isso persistir, teste a responsividade
redimensionando a janela do Chrome manualmente, ou com as DevTools (F12 →
modo responsivo) em vez do `resize_window` automatizado.

## Quando tudo estiver pronto (checklist final)

- [x] Código das 9 etapas implementado e commitado localmente.
- [x] `npm run lint` (58 problemas, 25 erros/33 avisos) e `npm test` (81/90
      passando) estáveis na mesma baseline desde a Etapa 3 — confirmado de
      novo depois da Etapa 9.
- [x] Login, cadastro, chat com conteúdo real, sidebar, dock de voz e dois
      modais (incluindo fechamento por Esc) confirmados visualmente em claro
      e escuro.
- [ ] Sala de voz com alguém falando/mudo, transmissão de tela ativa,
      catálogo Watch Together, popovers restantes — confirmar visualmente.
- [ ] Breakpoints estreitos (720px/600px) — a ferramenta de resize não
      funcionou nesta sessão; testar manualmente.
- [ ] WebView2 do app desktop (Windows) — nenhuma sessão testou isso ainda,
      só browser Chrome comum.
- [ ] Decidir se dá push/abre PR — **não faça isso sem o usuário pedir
      explicitamente**. Os commits ficam no branch local
      `worktree-ui-modernizacao-2026` até essa decisão.
