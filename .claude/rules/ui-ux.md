---
paths:
  - "frontend/app/**/*.tsx"
  - "frontend/app/**/*.css"
---

# UI/UX: regras de base

Detalhe e receitas na skill `ui-craft` (`.claude/skills/ui-craft/`); auditoria
antes de publicar na skill `ui-review`. **O design system do projeto vence**:
tokens, componentes, ícones e fonte do projeto têm precedência sobre qualquer
sugestão daqui. Se o projeto já proíbe algo (ex.: confete), não use.

## Faça

- Use os tokens e componentes existentes; não invente cor, raio, sombra ou espaçamento.
- Espaçamento em grade de 4px (4, 8, 12, 16, 24, 32, 48, 64).
- Hierarquia clara: um título grande, o resto em escala menor. **Um** botão principal por tela/seção.
- Diga o que o produto faz em palavras simples; urgência vai no texto ("expira em 2 dias"), não em vermelho piscando.
- Um único "momento brilhante" (cor de destaque, animação especial) por tela.
- Foco visível: `:focus-visible` com anel. Alvos de toque ≥ 44px.
- `min-height: 100svh` (não `100vh`) em telas cheias. Nada rola na horizontal em 320px.
- Rótulo de botão numa linha só (`white-space: nowrap`). Números que mudam com `tabular-nums`.
- Skeleton com a forma do conteúdo em vez de spinner; resposta visível em até 400ms.
- Estado vazio com um ponto de partida (ação ou exemplo), nunca só "Nada aqui".

## Movimento

- Entrar/sair: **ease-out**. Mover na tela: **ease-in-out**. Nunca ease-in em UI.
- Curvas próprias: `cubic-bezier(0.23, 1, 0.32, 1)` (saída), `cubic-bezier(0.645, 0.045, 0.355, 1)` (mover).
- UI abaixo de 300ms. Botão `:active` → `scale(0.97)`.
- Entradas partem de `scale(0.95)` + `opacity: 0`, nunca de `scale(0)`.
- Popover/menu cresce da origem do clique (`transform-origin` no gatilho).
- Anime só `transform`, `opacity` (e `filter`). Grupos em stagger (~70ms), não em bloco.
- Hover dentro de `@media (hover: hover) and (pointer: fine)`. Nada anima com setas do teclado.
- Animação interrompível: dá para desistir no meio. Respeite `prefers-reduced-motion`.

## Não faça (cara de IA)

- Gradiente roxo/azul, texto em gradiente, glow, neon sobre preto, blob brilhante, glassmorphism nos cards.
- Pílula acima do título, eyebrow em todo título, MINÚSCULO EM CAIXA ALTA, emoji na navegação ou em títulos.
- Tudo centralizado, tudo em pílula, ícone em quadradinho colorido em cada card, faixa colorida na borda do card.
- Palavras de hype ("revolucionário", "potencialize", "seamless"), faixa de estatísticas, depoimentos/logos inventados.
- Animação quicando em loop, ícone de brilho ✨ para "IA", tag "ao vivo" que não é ao vivo.
- Dashboard: rosca com total no meio, gráfico arco-íris, "Bem-vindo de volta", pílula verde com setinha sem contexto, filtro que não filtra, card de "insight" genérico.
- `outline: none` sem substituto, `transition: all`, texto fino (< 400) abaixo de 16px.
