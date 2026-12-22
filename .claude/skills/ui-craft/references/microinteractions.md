# Catálogo de microinterações

Transições de acabamento que a IA não faz se você não pedir. É um **cardápio**,
não uma lista para aplicar tudo. Critério: frequência de uso (raro e importante
→ mais capricho), regra do projeto (se proíbe algo, não use) e
`prefers-reduced-motion` (sempre com versão reduzida).

Técnica sugerida entre colchetes. "Motion" = biblioteca motion/framer-motion.

## Feedback de ação

| Nome | O que acontece | Como |
|---|---|---|
| Toggle achatado | O knob estica enquanto desliza e chega redondo | Largura do knob aumenta no meio do trajeto (keyframes `scaleX 1→1.3→1`), ou `:active` alonga o knob antes de soltar |
| Segurar para confirmar | Segura e enche; soltar antes esvazia de volta. Para apagar com segurança | Pressão inicia transição de `clip-path`/`scaleX` de 0→1 em ~1s; `pointerup` reverte a partir do valor atual; dispara ao completar |
| Botão magnético | Inclina em direção ao cursor; o rótulo inclina mais | `pointermove` → `translate` do botão em ~0.3× a distância, do rótulo em ~0.5×; mola na volta. Só desktop |
| Botão vira progresso | O botão se transforma na barra/spinner e depois volta | `layout` do Motion (anima por `transform`, não por `width`), ou uma barra interna com `scaleX` 0→1 e `transform-origin: left`; texto troca com crossfade |
| Coração líquido / curtir | Enche como um copo, balança e assenta | Máscara do coração + `clip-path`/`translateY` do preenchimento com mola de `bounce` baixo; leve `scale 1→1.2→1` (exagero) |
| Confete | Rajada curta no sucesso grande | Partículas com `transform` em arco e gravidade; ≤ 1s; só no pico (primeira compra, meta batida) |
| Plus gooey | O "+" se abre em opções com efeito líquido | Filtro SVG goo (`feGaussianBlur` + `feColorMatrix`) no grupo; itens saem em arco com stagger |
| Troca de ícone | Ícone A sai, B entra (copiar → check) | Crossfade com `scale 0.8↔1` + `blur(2px)`; `AnimatePresence mode="popLayout"` |
| Check de sucesso / check desenhado | O círculo fecha e o traço do check se desenha | SVG com `stroke-dasharray`/`stroke-dashoffset` animados; círculo primeiro, check depois (~120ms de diferença) |
| Checkbox marcando | Caixa preenche e o check se desenha | Mesmo truque de `stroke-dashoffset`; caixa com `scale 0.95→1` |
| Erro com tremida | Campo inválido treme na horizontal | `translateX` 0→-6→6→-4→4→0 em ~300ms; mais a mensagem de erro em texto (nunca só a tremida) |
| Limpar input com dissolução | O texto se desfaz ao limpar | Texto vira partículas/letras com `opacity`+`blur`+deslocamento em stagger; ou fade+blur simples |

## Estado e carregamento

| Nome | O que acontece | Como |
|---|---|---|
| Skeleton → conteúdo | O próprio brilho revela o conteúdo, sem troca seca | Skeleton com a forma real; ao carregar, conteúdo faz fade-in por cima com `mask` acompanhando o brilho, ou crossfade com blur de 2px |
| Texto brilhando (shimmer) | Faixa de luz passa no texto ("Pensando…") | `background-clip: text` + gradiente animado em `background-position`. **Exceção consciente** à regra de só animar `transform`/`opacity`/`filter`: só em texto curto e só enquanto espera; em área grande, prefira uma camada de brilho por cima com `translateX` |
| Shimmer orgânico | Brilho irregular, menos mecânico | Duas camadas de brilho com `translateX` em velocidades diferentes (ou ruído); duração variável. Mesma exceção do shimmer se usar `background-position` |
| Troca de estado do texto | "Salvar" → "Salvando…" → "Salvo" | Cada palavra entra de baixo com `y` + `blur` + fade; largura do botão anima com `layout` |
| Toast abre/fecha | Entra de baixo/canto e sai deslizando | ease-out na entrada; saída por swipe com fling |
| Pilha de toasts | Notificações se empilham comprimidas e expandem no hover | Itens de trás com `scale(1 - i*0.05)` e `translateY(-i*8px)`; hover expande com stagger |

## Navegação e contexto

| Nome | O que acontece | Como |
|---|---|---|
| Menu ciente da origem / morph do dropdown | Cresce do botão clicado, não do nada | `transform-origin` no gatilho (var do Radix/Base UI); `scale 0.95→1` + fade, ease-out ~200ms |
| Pílula de abas deslizando | A borda da frente se move primeiro, a de trás alcança | `layoutId` com mola (Motion anima por `transform`). Sem Motion: indicador de largura fixa com `translateX` + `scaleX` em durações diferentes (a ponta da frente chega ~60ms antes); nunca anime `left`/`right`/`width` |
| Busca que expande | O ícone se desenrola no campo e desliza para o lado | Largura via `clip-path`/`scaleX` a partir do ícone; ícone `translateX` para a borda |
| Tema escuro em mancha | O novo tema se espalha a partir do toggle como tinta | View Transitions API + `clip-path: circle()` partindo das coordenadas do clique |
| Carrossel com profundidade | Laterais encolhem e desfocam; o do centro fica nítido | Escala/blur por distância do centro (scroll-driven animation ou IntersectionObserver) + `scroll-snap` |
| "Saiba mais" no hover | A seta avança, o sublinhado cresce | Filho anima (`translateX` da seta), não o link; sublinhado com `scaleX` origem à esquerda |
| Elemento compartilhado | Miniatura vira cabeçalho da próxima tela | `view-transition-name` / `layoutId` |

## Listas e manipulação

| Nome | O que acontece | Como |
|---|---|---|
| Levantar ao arrastar | O card sobe, a sombra cresce, a lista abre espaço | `scale(1.03)` + sombra maior ao pegar; vizinhos com `layout` (dnd-kit + Motion) |
| Inclinação por velocidade | O balão/card balança conforme a velocidade do arraste | `rotate` proporcional à velocidade X (`useVelocity` → `useTransform`), mola na volta |
| Ações de swipe | A linha desliza e as ações se esticam atrás | Ações atrás com largura proporcional ao deslocamento; fling decide abrir/fechar |
| Apagar recolhendo | A linha dobra e a lista fecha o buraco | Fade + `scaleY`/altura via `layout`; vizinhos sobem com `AnimatePresence` |
| Avatares abrindo em leque | Rostos empilhados se afastam no hover | Margem negativa vira positiva via `translateX` por índice, com stagger |
| Pilha de cards no hover | Cards empilhados se separam | `translateY`/`rotate` por índice no hover do grupo |
| Inclinação 3D | O card inclina seguindo o cursor | `perspective` + `rotateX/Y` máx. ~8° a partir da posição do ponteiro; reflexo opcional. Só desktop, só em vitrine |

## Texto e números

| Nome | O que acontece | Como |
|---|---|---|
| Odômetro | Cada dígito rola até o lugar | Coluna 0–9 por dígito com `translateY`; só os dígitos que mudam rolam; `tabular-nums` |
| Número surgindo | Número entra com leve pulo | `scale 0.8→1` + `blur` + fade; pode contar até o valor em ≤ 600ms |
| Decodificar texto | Letras embaralham e resolvem no título | Troca caracteres aleatórios por posição até fixar, da esquerda para a direita, ~600ms. Só em título de destaque |
| Revelar texto | Palavras/linhas entram em sequência | Split por palavra; `y` + `blur` + fade com stagger de 30–50ms |

## Combinações de alto impacto por tipo de produto

- **SaaS/dashboard:** skeleton → conteúdo, odômetro nos KPIs, menu ciente da
  origem, troca de ícone ao copiar, pilha de toasts. Nada de 3D.
- **App de consumo:** curtir líquido, segurar para confirmar, swipe, levantar ao
  arrastar, check desenhado no sucesso.
- **Landing page:** revelar texto no título, carrossel com profundidade, tema em
  mancha, "saiba mais" no hover. Um efeito de destaque só.
