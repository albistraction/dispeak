# Checklist de acabamento (antes de publicar)

## Os 17

1. **Menos linhas de alinhamento.** Conte quantas bordas esquerdas diferentes
   existem na tela. Cada uma a menos deixa a tela mais calma. Elementos alinham
   a bordas compartilhadas, não cada um no seu lugar.
2. **Meta tags + imagem de prévia.**
   ```html
   <title>Produto: o que faz</title>
   <meta name="description" content="…">
   <meta property="og:title" content="…">
   <meta property="og:description" content="…">
   <meta property="og:image" content="https://…/og.png"> <!-- 1200×630 -->
   <meta name="twitter:card" content="summary_large_image">
   <meta name="theme-color" content="#…">
   <link rel="icon" href="/favicon.svg">
   ```
3. **24fps ou mais.** GIF, Lottie, vídeo e sprite sem engasgo. Animações só em
   `transform`/`opacity` para rodarem no compositor.
4. **Todos os tons do mesmo matiz.** Cinzas levemente tingidos com o matiz da
   marca; escalas geradas em OKLCH com o mesmo `h`:
   `oklch(97% 0.01 250)` … `oklch(20% 0.02 250)`. Nada de cinza puro misturado
   com cinza azulado.
5. **Botões numa linha.** `white-space: nowrap` no rótulo. Se não cabe, o
   texto está longo demais.
6. **Gradientes suavizados.** Gradiente de duas paradas faz faixa dura
   (especialmente scrim sobre imagem). Use várias paradas com easing ou
   interpolação em OKLCH:
   `linear-gradient(in oklch, …)`; scrim: `rgba(0,0,0,.6) 0%, .45 25%, .25 50%, .1 75%, 0 100%`.
7. **Zero cortado em código.** Em IDs, códigos, tokens e blocos de código:
   `font-variant-numeric: slashed-zero;` (diferencia 0 de O).
8. **Fade de sobreposições em grupo.** Elementos que se sobrepõem (avatares
   empilhados, ícones) fazem fade juntos: `opacity` no **pai**, não em cada
   filho, senão a sobreposição aparece translúcida.
9. **Marca-texto que sai do texto.** Destaque passa um pouco das letras:
   ```css
   mark { padding: 0 .2em; margin: 0 -.2em; border-radius: .2em;
          box-decoration-break: clone; -webkit-box-decoration-break: clone; }
   ```
10. **Use o meu design system.** Tokens e componentes do projeto, sempre.
11. **Mantenha o anel de foco.** Nunca `outline: none` sem substituto.
    `:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }`
12. **Nada rola de lado.** Teste em 320px. Causas comuns: `100vw` (inclui a
    barra de rolagem), texto longo sem `overflow-wrap: anywhere`, imagens sem
    `max-width: 100%`, margens negativas.
13. **Nada de texto fino e pequeno.** Peso < 400 só acima de ~24px. Texto de
    corpo ≥ 16px no celular (também evita zoom no input do iOS). Contraste AA.
14. **Urgência em palavras.** "Seu teste acaba em 2 dias" em vez de tudo
    vermelho, piscando ou com contador falso.
15. **Telas cheias em svh.** `min-height: 100svh` (Tailwind `min-h-svh`).
    `100vh` fica atrás da barra do navegador no celular.
16. **Sombra tingida sobre cor.** Sobre fundo colorido, a sombra é um tom
    mais escuro do mesmo matiz, não preto/cinza:
    `box-shadow: 0 4px 12px oklch(40% 0.12 var(--hue) / .25);`
17. **Pendurar as aspas.** Em citações, as aspas ficam fora da margem para o
    texto alinhar: `hanging-punctuation: first;` (Safari) + fallback
    `text-indent: -0.45em;` no parágrafo da citação.

## Extras que custam pouco

- Títulos com `text-wrap: balance`; parágrafos com `text-wrap: pretty`.
- Números que mudam ou se comparam em colunas: `font-variant-numeric: tabular-nums`.
- Imagens com `width`/`height` ou `aspect-ratio` (sem salto de layout).
- `-webkit-font-smoothing: antialiased` em tema escuro.
- `::selection` na cor da marca.
- `scrollbar-gutter: stable` em áreas que alternam entre ter e não ter rolagem.
- Cursor: `pointer` só em links/botões; nada clicável sem cara de clicável.
- Estados completos: hover, active, focus, disabled, loading, erro, vazio.
- Testado em claro **e** escuro, celular **e** desktop, teclado **e** mouse.
