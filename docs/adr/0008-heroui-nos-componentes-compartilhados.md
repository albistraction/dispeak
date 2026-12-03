# 0008 — HeroUI v3 como base dos componentes compartilhados

- Status: aceita e implementada (2026-12-02), F1 e F2
- Data: 2026-12-02
- Regras afetadas: UI-01, UI-02, UI-04, UI-07, UI-08, CLAUDE.md ("sem dependência supérflua")

## Contexto

Os componentes compartilhados do frontend (`frontend/app/ui/`, 796 linhas em
14 arquivos, importados por 26 arquivos `.tsx`) são feitos à mão com Tailwind.
Foco, teclado, leitor de tela, posicionamento de tooltip e armadilha de foco do
diálogo são mantidos por nós (`tooltip-provider.tsx` tem 142 linhas só para isso).

O dono pediu para refazer o frontend com HeroUI v3 (`@heroui/react` 3.2.8),
biblioteca construída sobre React Aria e Tailwind CSS 4 — a mesma versão de
Tailwind que já usamos (4.2.1). A HeroUI publica um servidor MCP
(`@heroui/react-mcp`) que entrega documentação, código-fonte, CSS e variáveis de
tema da v3 ao agente.

Dependências que entram (diretas ou pares obrigatórios): `@heroui/react`,
`@heroui/styles`, `react-aria`, `react-aria-components`, `@react-aria/ssr`,
`@react-aria/utils`, `@internationalized/date`, `tailwind-variants`,
`input-otp`, `@radix-ui/react-avatar`. Nenhuma faz chamada de rede; nenhuma
origem nova entra na CSP.

## Alternativas

1. **Não mudar** — zero dependência nova; continuamos mantendo foco, teclado e
   posicionamento à mão, e cada componente novo (menu, popover, select
   acessível, tabs) é escrito do zero.
2. **HeroUI v3 só em `frontend/app/ui/`, mantendo a API pública** (escolhida
   para a fase 1) — os componentes de `ui/` passam a ser finos invólucros sobre a
   HeroUI, com as mesmas props e exports de `frontend/app/ui/index.ts`; as telas não mudam.
   Ganha acessibilidade do React Aria e componentes prontos; custa ~10 pacotes e
   tamanho de bundle; o tema da HeroUI precisa ser remapeado para os tokens do
   Dispeak para não ficar com cara de template.
3. **HeroUI direto nas telas, sem a camada `ui/`** — migração mais rápida, mas
   espalha a dependência pelo app inteiro, quebra UI-02 e torna a reversão cara.
4. **Só React Aria Components, sem a HeroUI** — mesma acessibilidade, menos
   pacotes, mas todo o estilo continua sendo nosso (pouco ganho visual).

## Decisão

Alternativa 2, em fases:

- **F1**: ADR; servidor MCP `heroui-react` no `.mcp.json` do projeto; instalar
  `@heroui/react` e os pares; importar `@heroui/styles` em `globals.css` e mapear
  as variáveis de tema da HeroUI para os tokens do Dispeak (claro e escuro);
  reconstruir os componentes de `frontend/app/ui/` sobre a HeroUI mantendo a API.
  O dono revisa visualmente.
- **F2** (só após aprovação da F1): telas passam a usar componentes da HeroUI
  que hoje não existem em `ui/` (menu, popover, tabs, select), sempre
  reexportados por `ui/`.

A HeroUI entra só por `frontend/app/ui/` (UI-02 continua: tela não importa
`@heroui/react` direto). Ícones seguem Remix Icon (UI-03).

**Revisão de 2026-12-02 (pedido do dono):** o remapeamento para os tokens do
Dispeak foi retirado. Os componentes de `ui/` usam a aparência da própria HeroUI
(cores, acento azul, raios, sombras, tamanhos e espaçamentos), que segue o mesmo
`data-theme` claro/escuro do app. O restante das telas continua nos tokens do Dispeak.

## Consequências

- `frontend/package.json` ganha as dependências acima; `npm run setup` passa a
  baixá-las. Bundle do cliente cresce (medir antes/depois no `npm run build`).
- `globals.css` ganha `@import "@heroui/styles"` e o mapeamento de variáveis;
  UI-01 continua valendo (sem CSS solto fora de `globals.css`).
- UI-02 ganha a cláusula "`@heroui/react` só é importado dentro de
  `frontend/app/ui/`", com checagem automática em `tools/check-governance.mjs`.
- Desktop (WebView2 e Chromium do Linux): mesma engine, sem impacto esperado;
  conferir nos dois temas.
- Privacidade, backend, mídia, CSP: sem mudança.
- **Implementado em 2026-12-02 (F1 e F2).** F1: botão, diálogo, campos (Select incluso), avatar,
  badge, toast. F2: interruptor (`Switch`), caixa de seleção (`Checkbox`), carregamento (`Spinner`),
  abas (`Tabs`), menus de ação (`Menu`, Dropdown da HeroUI — menu do palco, do servidor e do amigo) e o
  balão de dica global (Tooltip da HeroUI ancorado pelo `TooltipProvider`). Os popovers (notificações,
  perfil, dock de voz, soundboard, estatísticas, reações, mídia, cartão de perfil, menu de volume)
  passaram a ser o `Surface` da HeroUI (`PopoverSurface`), mas **mantêm o próprio posicionamento e
  fechamento**: eles se ancoram no ponteiro, na dock e no host da janela destacada da transmissão,
  e o Popover da HeroUI sempre renderiza no corpo da página principal. Os dois menus desenhados sobre
  o vídeo (áudio da transmissão, menu do bloco da chamada) ficam fixos no escuro de propósito e não
  usam o Surface (que seguiria o tema claro).
- **Tamanho medido** (`npm run build`, pasta `client`, f169cd1 → depois): JS 1.777 → 2.164 KB
  (431 → 549 KB com gzip, +118 KB); CSS 146 → 611 KB (21 → 60 KB com gzip, +39 KB). O CSS cresce porque
  `@heroui/styles` entra inteiro; importar só os componentes usados é a próxima otimização.
- Reversão: como as telas só conhecem `ui/`, voltar é restaurar os arquivos de
  `ui/` do commit anterior e remover as dependências.
