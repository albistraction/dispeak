---
name: ui-review
description: Audita uma interface (diff, arquivos ou página) contra os princípios de UI/UX, movimento, acessibilidade e os sinais de "feito por IA", e aponta correções com arquivo e linha. Use antes de publicar ou abrir PR de mudança visual, e quando pedirem "revisa a UI", "polir antes de publicar", "isso parece feito por IA?", "checklist de design".
---

# Revisão de UI

Base: skill `ui-craft` e suas referências (`.claude/skills/ui-craft/references/`).
O design system do projeto vence qualquer item daqui.

## Procedimento

1. **Escopo.** `git diff --stat` e `git diff` dos arquivos de UI (ou os arquivos
   que a pessoa indicou). Leia o diff; abra contexto só onde precisar.
2. **Varredura automática** (Grep nos arquivos do escopo). Cada acerto é
   suspeito, não condenado; confirme lendo o trecho:

   | Padrão | Problema |
   |---|---|
   | `outline:\s*none\|outline-none` | Foco removido? Tem `:focus-visible`/`focus-visible:` substituto? |
   | `transition:\s*all\|transition-all` | Anima propriedades demais |
   | `ease-in[^-]\|ease-in"` | Ease-in em entrada/saída |
   | `scale\(0\)\|scale-0` | Entrada surgindo do nada |
   | `100vh\|h-screen\|min-h-screen` | Use `svh` |
   | `100vw\|w-screen` | Rolagem horizontal |
   | `from-purple\|to-indigo\|from-violet\|bg-clip-text` | Gradiente roxo / texto em gradiente |
   | `animate-bounce\|animate-pulse` | Quicar/pulsar decorativo |
   | `backdrop-blur` | Vidro em card |
   | `font-(thin\|extralight\|light)` com `text-(xs\|sm)` | Texto fino e pequeno |
   | `Inter` | Fonte padrão de template (ok se for a do design system) |
   | `rounded-full` em card/input/container | Tudo em pílula |
   | `uppercase` com `text-xs\|tracking-widest` | Rótulo minúsculo em caixa alta |
   | `border-l-4\|border-l-\[` | Faixa colorida na borda |
   | `#[0-9a-fA-F]{3,6}\|rgb\(` fora dos tokens | Cor solta fora do design system |
   | emoji em `<nav>`, títulos, rótulos | Emoji decorativo |
   | `width\|height\|top\|left\|margin` em `transition`/keyframes | Anime `transform` |

3. **Leitura de critério.** Passe pelo checklist abaixo no que o diff toca.
4. **Verificação visual** (se houver como rodar o app ou um navegador): telas em
   320px e desktop, claro e escuro, navegação só por teclado, `prefers-reduced-motion`.
5. **Relatório** (formato abaixo). Se a pessoa pediu para corrigir, corrija e
   rode lint/testes do projeto.

## Checklist

**Estrutura e hierarquia**
- [ ] Um título dominante; um botão principal por tela/seção
- [ ] Grade de 4px; poucas linhas de alinhamento; texto alinhado à esquerda
- [ ] Estados: vazio (com ponto de partida), carregando (skeleton), erro, sucesso
- [ ] Texto diz o que faz, sem hype; botões dizem o resultado

**Acabamento** (`.claude/skills/ui-craft/references/polish-checklist.md`)
- [ ] Tokens do projeto; tons do mesmo matiz; sombras tingidas sobre cor
- [ ] Rótulo de botão numa linha; nada rola de lado em 320px
- [ ] `svh` em telas cheias; `tabular-nums` em números; zero cortado em código
- [ ] Meta tags e imagem OG (páginas públicas)

**Movimento** (`.claude/skills/ui-craft/references/motion.md`)
- [ ] ease-out para entrar/sair, ease-in-out para mover; nenhum ease-in
- [ ] ≤ 300ms na UI comum; entradas de `scale(.95)`; origem no gatilho
- [ ] Só `transform`/`opacity`/`filter`; interrompível; stagger em grupos
- [ ] Hover só em `(hover: hover) and (pointer: fine)`; nada animado nas setas
- [ ] `prefers-reduced-motion` respeitado

**Acessibilidade**
- [ ] Foco visível; alvos ≥ 44px; contraste AA; nada só por cor
- [ ] Sem texto fino e pequeno; corpo ≥ 16px no celular

**Anti "feito por IA"** (`.claude/skills/ui-craft/references/anti-slop.md`)
- [ ] Nenhum dos 20 sinais de site / 20 de dashboard sem motivo explícito
- [ ] Um só momento brilhante

## Formato do relatório

```
## Revisão de UI — <escopo>

### Corrigir antes de publicar
- `caminho/arquivo.tsx:42` — <problema>. <correção concreta>.

### Melhorias de acabamento
- `caminho/arquivo.css:10` — <problema>. <correção>.

### Oportunidades (opcional)
- <microinteração do catálogo que agregaria aqui e por quê>

### Ok
- <o que já está bom, em uma linha>
```

"Corrigir antes de publicar" = acessibilidade quebrada, rolagem horizontal,
foco removido, texto ilegível, estado faltando, violação do design system.
Seja específico; não liste item do checklist que o diff não toca.
