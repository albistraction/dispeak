---
name: ui-craft
description: Princípios de UI/UX, movimento e microinterações para construir interface com acabamento de produto caro e sem cara de "feito por IA". Use ao criar ou alterar tela, componente, landing page, dashboard, animação, transição, estado de carregamento, estado vazio ou estilo; quando pedirem "deixa mais bonito", "polir", "animar", "microinteração", "parece feito por IA" ou "melhora a UX".
---

# UI craft

Objetivo: interface que parece desenhada por alguém com critério. Cada escolha
tem motivo; nada entra porque "fica moderno".

## Precedência

1. Regras e design system do projeto (tokens, componentes, fonte, ícones, tema).
2. Esta skill.
3. Gosto pessoal / padrão do framework.

Antes de escrever estilo, ache o design system do projeto (tokens CSS,
`tailwind.config`, `globals.css`, pasta `ui/` ou `components/ui/`, doc de design).
Use o que existe. Se faltar um token, proponha adicioná-lo ao sistema em vez de
cravar um valor solto.

## Fluxo

1. **Propósito da tela.** Qual é a única ação principal? O que a pessoa precisa
   ver primeiro? Isso define o botão principal e o maior texto.
2. **Estrutura.** Grade de 4px, poucas linhas de alinhamento, hierarquia por
   tamanho e peso. Estados: vazio, carregando, erro, sucesso, muito conteúdo.
3. **Texto.** Diga o que faz em linguagem simples. Sem hype. Títulos que
   afirmam algo ("Vendas caíram 12% em março"), não rótulos genéricos.
4. **Movimento.** Só onde informa (de onde veio, para onde foi, o que mudou) ou
   recompensa um momento-pico. Regras em `.claude/skills/ui-craft/references/motion.md`.
5. **Microinterações.** Escolha do catálogo `.claude/skills/ui-craft/references/microinteractions.md`
   pelo critério de frequência de uso: ação rara e importante merece mais
   capricho; ação usada o dia todo merece rapidez e quase nenhuma animação.
6. **Revisão.** Antes de entregar, rode a skill `ui-review` (ou o checklist de
   `.claude/skills/ui-craft/references/polish-checklist.md` e `.claude/skills/ui-craft/references/anti-slop.md`).

## Princípios centrais

- **Hierarquia.** Quando tudo tem o mesmo tamanho, ninguém sabe por onde
  começar. Um elemento dominante por região.
- **Um momento brilhante.** Uma cor de destaque, um efeito especial, um lugar.
  O resto é calmo. (Efeito Von Restorff: o diferente só se destaca se for raro.)
- **Um botão principal.** Ações secundárias em estilo secundário/ghost.
- **Movimento com física.** Coisas saem de onde foram tocadas, se movem em
  arco, aceleram e desaceleram, podem ser interrompidas.
- **Rapidez percebida.** Resposta em até 400ms (limiar de Doherty). Skeleton,
  UI otimista, mostrar o trabalho em andamento (ilusão de trabalho).
- **Final memorável.** Regra do pico e do fim: caprichar no sucesso e na
  conclusão vale mais que caprichar em tudo.
- **Acessível por padrão.** Foco visível, alvos de 44px, contraste AA, nada só
  por cor, `prefers-reduced-motion` respeitado.

## Movimento expressivo × "quicando"

Achatar-e-esticar, exagero e mola são bons **em resposta direta a uma ação**
(toggle, curtir, soltar um card). Quicar em loop, flutuar sem motivo e entrar
com bounce em tudo é cara de template. Regra: a animação responde à pessoa, não
chama atenção sozinha.

## Referências (leia só a que a tarefa pede)

| Preciso de… | Arquivo |
|---|---|
| Duração, easing, mola, stagger, regras de animação | `.claude/skills/ui-craft/references/motion.md` |
| Receita de uma microinteração/transição específica | `.claude/skills/ui-craft/references/microinteractions.md` |
| O que evita a cara de "site/dashboard feito por IA" | `.claude/skills/ui-craft/references/anti-slop.md` |
| Checklist de acabamento antes de publicar | `.claude/skills/ui-craft/references/polish-checklist.md` |
| Leis de UX e psicologia aplicadas | `.claude/skills/ui-craft/references/ux-laws.md` |
