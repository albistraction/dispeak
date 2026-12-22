# Movimento

## Valores padrão

```css
:root {
  --ease-out: cubic-bezier(0.23, 1, 0.32, 1);          /* entrar / sair */
  --ease-in-out: cubic-bezier(0.645, 0.045, 0.355, 1); /* mover na tela */
  --ease-drawer: cubic-bezier(0.32, 0.72, 0, 1);       /* gaveta / sheet */

  --dur-instant: 100ms;  /* press, toggle de cor */
  --dur-fast: 160ms;     /* hover, tooltip, select */
  --dur-base: 220ms;     /* popover, dropdown, toast */
  --dur-slow: 300ms;     /* modal, troca de layout. Teto da UI comum */
}
```

Mola (Motion/Framer): `{ type: "spring", duration: 0.3, bounce: 0 }` para UI
comum; `bounce: 0.2–0.35` só para feedback expressivo (curtir, sucesso, toggle).

| Situação | Easing | Duração |
|---|---|---|
| Algo entra ou sai | ease-out | 150–250ms |
| Algo se move/redimensiona na tela | ease-in-out | 200–300ms |
| Hover / cor | ease | 120–160ms |
| Arrastar e soltar | mola | — |
| Transição de página/elemento compartilhado | ease-in-out ou mola | 300–450ms |

**Nunca ease-in** em entrada ou saída de UI: começa lento e parece travado.
Um select de 180ms parece mais rápido que um de 400ms, mesmo fazendo o mesmo.

## Regras práticas

- **Botões:** `:active { transform: scale(0.97) }` com ~100ms.
- **Entradas:** de `scale(0.95); opacity: 0` para `scale(1); opacity: 1`.
  Nunca de `scale(0)`: nada no mundo real surge do nada.
- **Tooltips:** o primeiro tem atraso (~400ms); com um aberto, o próximo abre
  sem atraso e sem animação.
- **Popovers/menus:** `transform-origin` no gatilho. Radix:
  `var(--radix-popover-content-transform-origin)` (e equivalentes de dropdown,
  tooltip, select); Base UI: `var(--transform-origin)`.
- **Teclado:** nada que as setas movem é animado (lista, foco, slider).
- **Coisas usadas o dia todo:** sem animação de hover. Rapidez > charme.
- **Hover que pisca:** anime um filho, não o próprio elemento com hover (se ele
  se move para fora do cursor, o hover liga e desliga).
- **Alvo de toque:** ≥ 44px. Ícone pequeno ganha área com `::before`:
  ```css
  .icon-btn { position: relative; }
  .icon-btn::before { content: ""; position: absolute; inset: -10px; }
  ```
- **Toque:** hover só em `@media (hover: hover) and (pointer: fine) { … }`.
  Tailwind 4 já faz isso no `hover:`; no 3, configure `future.hoverOnlyWhenSupported`.
- **Crossfade que ainda parece estranho:** some `filter: blur(2px)` no elemento
  que sai/entra durante a troca.
- **Grupos:** stagger (`stagger(0.07)` no Motion, ou `animation-delay: calc(var(--i) * 70ms)`),
  com teto (~6–8 itens; o resto entra junto).
- **Trocar um elemento por outro:** `<AnimatePresence mode="popLayout">`, para o
  novo ocupar o lugar na hora em vez de esperar o antigo sair.
- **Coisas que viajam** (item para o carrinho, card para outra coluna): em arco,
  não em linha reta. No pico do arco, `scale(1.3)` e sombra maior.
- **Números:** rolar os dígitos (odômetro), não trocar seco. `tabular-nums`.
- **Animação tremida:** `will-change: transform` no elemento enquanto anima
  (remova depois; não espalhe em tudo).
- **Propriedades:** só `transform`, `opacity`, `filter`, `clip-path`. Nada de
  animar `width/height/top/left/margin`. Nunca `transition: all`.
  Única exceção aceita: `background-position` no shimmer de texto curto
  enquanto algo carrega (ver catálogo).
- **Taxa de quadros:** nada abaixo de 24fps (GIF, Lottie, sprite, vídeo). Se a
  animação engasga em celular médio, simplifique.

## Movimento reduzido

```css
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
}
```
No Motion: `useReducedMotion()` ou `<MotionConfig reducedMotion="user">`.
Troque deslocamento/escala por fade curto; não remova o feedback de estado.

## Os princípios (por que e como)

1. **Exagero.** Feedback de um momento importante pode ser maior que a vida:
   o coração cresce 1.3× antes de assentar. Só em momentos-pico.
2. **Origem do toque.** O que abre cresce de onde foi clicado/tocado, não do
   centro da tela.
3. **Escalonamento (stagger).** Itens entram em sequência curta; o olho lê a
   ordem.
4. **Achatar e esticar.** Achata no impacto, estica em movimento (knob do
   toggle alonga ao deslizar e chega redondo).
5. **Efeito elástico (rubber banding).** Puxou além do fim, resiste e volta.
6. **Resposta rápida (Doherty).** Algo visível em até 400ms; senão, skeleton ou
   progresso.
7. **Antecipação.** Um pequeno recuo/carga antes da ação (botão de segurar para
   confirmar enche antes de disparar).
8. **Lei de Fitts.** Alvos frequentes maiores e mais perto.
9. **Entrada e saída suaves.** Aceleração e desaceleração; nada linear em UI.
10. **Lei de Hick.** Menos opções = decisão mais rápida. Esconda o raro.
11. **Continuidade (elemento compartilhado).** O mesmo elemento viaja para a
    próxima tela (miniatura vira cabeçalho) em vez de sumir e reaparecer.
    View Transitions API (`view-transition-name`) ou `layoutId` no Motion.
12. **Movimento em curva.** Trajetórias em arco são naturais; linha reta parece
    robótica.
13. **Destaque do diferente (Von Restorff).** O que deve ser notado é o único
    diferente.
14. **Tempo certo.** Pequeno = rápido; grande ou distante = um pouco mais longo.
15. **Animação interrompível.** Pode mudar de ideia no meio (soltar o
    "segure para apagar" esvazia de volta). Use molas/transições que partem do
    estado atual, não keyframes que precisam terminar.
16. **Ação secundária.** Um detalhe acompanha o principal (o rótulo do botão
    magnético se inclina mais que o botão).
17. **Profundidade.** Escala, desfoque e sombra dizem o que está na frente
    (card levantado: sombra cresce; carrossel: laterais menores e desfocadas).
18. **Frequência de uso.** Quanto mais usado, menos animado.
19. **Regra do pico e do fim.** Capriche no sucesso e na conclusão.
20. **Ilusão de trabalho.** Mostre o que está sendo feito enquanto espera
    ("Lendo 3 arquivos… Gerando resumo…").
21. **Cegueira à mudança.** Mudança quieta num canto passa batido: faça o item
    voar até o carrinho, pulse o contador.
22. **Fling.** Um peteleco rápido fecha a gaveta mesmo que tenha andado pouco:
    decida pela velocidade, não só pela distância.
23. **Scroll snap.** Carrossel arremessado sempre para num card inteiro
    (`scroll-snap-type: x mandatory`).
24. **Morph.** O próprio botão vira o spinner/barra de progresso e volta.
