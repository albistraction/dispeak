# Design system — Dispeak (Tailwind)

Desde 2026-09-10 o Dispeak usa **Tailwind CSS v4** como único mecanismo de
estilo (`CLAUDE.md`, seção "Não negociável"). O sistema retrô anterior
(papel bege, Georgia serif, classes semânticas em `frontend/app/globals.css`) foi
substituído por completo. Este documento descreve o sistema atual: tokens,
tipografia, espaçamento, tema claro/escuro e o catálogo de componentes em
`frontend/app/ui/`. **Não existe uma terceira opção de estilo** — nunca adicione CSS
solto fora de `frontend/app/globals.css` (que hoje só contém tokens, reset e um punhado
de utilitários que o Tailwind não cobre nativamente) nem reintroduza classes
semânticas old-school.

## Estrutura — layout de comunidade (decisão de 2026-10-26)

A antiga proibição do layout de comunidade (servidores, canais, chat e
membros lado a lado) foi revogada pelo dono do projeto. O shell do workspace segue a composição clássica:

- **Barra vertical de servidores** à esquerda (ícones redondos que viram
  "squircle" no hover/ativo, indicador em pílula na borda esquerda, botão de
  criar/entrar em servidor no fim).
- **Lista de canais** (cabeçalho com nome do servidor + menu, categorias
  recolhíveis, canais de texto/voz com participantes de voz aninhados,
  painel do usuário no rodapé com mic/fone/configurações).
- **Área principal** (cabeçalho do canal, mensagens agrupadas por autor,
  composer no rodapé).
- **Lista de membros** como coluna fixa à direita, agrupada por status,
  alternável pelo cabeçalho; vira gaveta em telas estreitas.

### Régua de geometria do shell (2026-10-26)

Só proporção, espaçamento e densidade vêm da referência medida (viewport
1440x900); cor, tipografia, ícones e tokens continuam do Dispeak. Valores
arbitrários (`w-[72px]`, `h-[49px]`, `pl-[70px]`) são deliberados aqui — a
escala do Tailwind não bate com essa régua, e as asserções em
`tests/rendered-html.test.mjs` travam os números.

| Elemento | Medida | Onde |
|---|---|---|
| Barra de servidores | 72 de largura, ícones 40x40 centralizados (x=16); separador abaixo de Amigos de 32x1, raio 1, 8 acima e 8 abaixo | `server-rail.tsx`, `ui/rail-button.tsx` |
| Coluna de canais | 317 por padrão (`CHANNEL_LIST_DEFAULT_WIDTH`), continua redimensionável 220–400 | `workspace-client.tsx` |
| Faixa reservada embaixo (rail + canais) | 50 com o painel em repouso; acompanha a altura real da dock quando a voz conecta (`ResizeObserver`, altura − 8) | `userDockInset` |
| Cabeçalhos (canais, canal, amigos, membros) | 49 (48 + borda) sempre; canais com padding 8 e gatilho de 32; canal com padding 8 8 8 16, ícone 20, gap 8, título `h1` 16/20 peso 500, sem rótulo de estado (P2P/supressão ficam no popover de estatísticas da conexão). Botões de ação (`headerActions`: reportar bug, notificações, tema e, colado à direita do tema, sair — `RiLogoutBoxRFill`, direto como o "Sair" do popover do perfil; membros, ligar etc.) = `IconButton size="sm"`: 32x32, raio 8, ícone 20, gap 8 | — |
| Banner do servidor | primeiro item da lista de canais, 130 de altura (largura da coluna, `cover`, mesmo redimensionada), começa em y=0 e rola com os canais; o primeiro item depois dele começa 15 abaixo (y=145); a linha de 49 do cabeçalho flutua sobre o topo dele com o nome em branco sobre gradiente escuro (legível nos dois temas) e ganha fundo e borda da coluna depois de 81 de rolagem (130 − 49) (`CHANNEL_BANNER_SCROLL_OFFSET`). Sem banner, nada muda | `channel-banner` |
| Alça de recolher a coluna | pílula na borda direita, invisível com a coluna aberta até hover/foco nela ou na área de resize de 6 (`peer-has-[[data-channel-resizer]:hover]`); com a coluna recolhida (`aria-pressed`) fica visível; continua alcançável por Tab | `sidebar-edge-toggle` |
| Item de canal | linha de 34 (`py-px` + 32), margem lateral 8, raio 8; link de 32 com padding 4 8, ícone 20 a 8 da esquerda, texto 16 peso 400 (ativo: texto forte, nunca cor de marca); ações do hover neutras de 24 (chat, convidar, remover — vermelho só no hover do próprio botão) | `channelRowClass`, `CHANNEL_LINK_CLASS`, `CHANNEL_ACTION_CLASS` |
| Conectados em voz | linhas de 32 a 36 da borda da coluna, avatar 24 sem anel nem opacidade; quem fala ganha só um anel de 3 px na cor de "disponível" (`ring-[3px] ring-brand-500 dark:ring-brand-400`, offset 1, `data-speaking`, transição de 0,2 s) — na sua chamada pela detecção local do áudio (`speakingUserIds`), nas outras salas pelo nível da presença; quem está tocando um som do soundboard ganha `ring-sky-400` no lugar (só para quem está na sua chamada) | `ml-7` sob o canal de voz |
| Cronômetro da chamada | à direita do nome da sala de voz ocupada (`ml-auto`), `font-mono text-xs tabular-nums` em `text-brand-600 dark:text-brand-300`; `m:ss`, `h:mm:ss` a partir de 1 hora; conta o tempo DA CHAMADA (igual para todos), nunca o de quem olha. Na ligação privada fica ao lado do nome na seção "Voz conectada". A linha do usuário mostra só "Em voz" com alto-falante de 12, sem cronômetro | `CallTimer` |
| Título de categoria | 40 (16 em cima + linha de 24 com padding 0 8 0 16); texto 14/18 peso 500 sem caixa alta nem tracking, seta 12 DEPOIS do texto (gap 4), gira −90 quando recolhida; "+" à direita | `ChannelCategory` |
| Painel do usuário | `section` flutuante a 8/8 do canto, largura 72 + canais − 16 (373 no padrão), raio 16 (`rounded-2xl`), borda real de 1, fundo neutro único (branco no claro; no escuro `stone-950`, o mesmo fundo do palco da chamada, para os botões ficarem idênticos aos da barra), padding 12. Mesmo painel dentro e fora de chamada (2026-12-18, conceito do dono): **só em chamada**, no topo, ponto de qualidade + "Conectado · N ms" (ou o estado, como "Reconectando…", na cor do estado; abre os detalhes da conexão), "Servidor / sala" (servidor atenuado, sala em semibold; leva até ela) e "Sair" (`Button danger sm`); **sempre**, o cartão da pessoa (avatar 32, nome 14, presença ou "Em voz · microfone mudo" em perigo) com configurações (`IconButton sm`) ao lado, e a fileira com os botões da barra da chamada a 40: um grupo escuro com microfone e fone divididos com a seta de opções, outro com câmera, tela e Mais (mudo só pinta o ícone; ligado enche de marca; fora de chamada câmera e tela ficam desativadas). O Mais traz sessão de filme e soundboard (só em chamada), supressão de ruído e detalhes da conexão. A altura é medida (`userDockRef`), e a faixa reservada nas colunas acompanha. |
| Grupo de mensagens | faixa de 72 (2 de borda de menção + 70), padding direito 24, 17 entre grupos, avatar 40 a 16 da borda; continuação mostra o horário na faixa no hover | `room-client.tsx` |
| Texto de mensagem / autor | 16/22 | — |
| Composer | `form` com padding 0 8 e margin-top −16 (sem sobreposição quando a barra de voz está acima); caixa de 56, raio 8; anexo 32x32 raio 8 a 12 da borda esquerda; texto 16/22 começando a 64 da borda da caixa; à direita GIFs/figurinhas e gravar voz em `IconButton size="sm"` (32, raio 8, ícone 20, gap 8), o último a 13 da borda direita. Nada flutua por cima: o "Reportar um bug" é um botão de 32 nos `headerActions` | — |
| Barra de chamada em tela cheia | só com `playerFullscreen && isConnectedToVoice`, dentro do `.player-shell`: centralizada embaixo sobre gradiente `from-black/85` (sempre por cima de vídeo, por isso não segue o tema claro), padding 64 0 16; botões 48, raio 8, ícone 24, gap 8; mic e fone divididos (48 + 1 + seta 20); webcam, tela, sessão, soundboard; separador de 1x32; desconectar 56 vermelho; sair da tela cheia 48 a 16/16 do canto. Ativo = `brand-500`, mutado = ícone `red-400`. Some com o auto-hide do player (2,8 s), nunca com foco de teclado ou popover aberto. Popovers do painel (menus de mic/fone, soundboard) entram por portal no `fullscreen-popover-host` da barra — portal para `document.body` fica por baixo da tela cheia. Tela e sessão saem da tela cheia antes de abrir o modal de escolha | `fullscreenCallBar` |
| Grade da chamada | painel de mídia (`bg-stone-950` nos dois temas, é superfície de vídeo) aberto sem nada ampliado: quadradinhos 16:9 iguais, `rounded-lg`, centralizados nos dois eixos; tamanho, espaço (12 → 4 conforme a quantidade) e margem (12/14, menor em áreas estreitas/baixas) saem de `fitCallGrid` (medido por `ResizeObserver`, ver arquitetura.md "Grade da chamada: Grade e Foco"), quadradinho nunca abaixo de 220 de largura — o resto vira a última vaga "+K" (`bg-stone-800 dark:bg-stone-900`, "+K" 24 semibold e "Ver todos" 12 `stone-400`), que abre o Foco; a faixa tem largura travada em colunas × quadradinho, então a última linha centraliza sozinha. Ordem: sessão sincronizada, telas, webcams sem dono na chamada, uma vaga por participante (a webcam de quem está na chamada ocupa o quadradinho da pessoa); "Priorizar quem está falando" e "Mostrar participantes sem vídeo" em Configurações → Voz e vídeo (interruptores 40×24 iguais aos do resto da tela). Sem ninguém com vídeo (e a opção desligada): frase centralizada 14 `stone-400` apontando a opção. Participante só com avatar: fundo sólido na cor de destaque escurecida 35% (`tileBackgroundColor`; quadradinhos de vídeo seguem `bg-stone-800 dark:bg-stone-900`), no hover um "⋯" redondo de 32 no canto superior direito abre o menu de volume por pessoa do workspace (`onOpenParticipantMenu`, não aparece no próprio quadradinho), avatar 80 (`lg`/`md` em quadradinhos menores), pílula de nome no canto inferior esquerdo (`bg-black/60`, texto branco 12, mic/fone em `red-400` quando mutado), quem fala ganha anel interno de 3 `brand-400` no quadradinho (`data-speaking`) e anel de 3 em volta do avatar, com transição de 0,2 s (detecção local do áudio, ver arquitetura.md "Anel de quem está falando"); quem toca um som do soundboard ganha anel interno de 3 `sky-400` pela duração do som (piso 1,2 s, teto 15 s, 2 s sem duração) — vence o de fala e entra no rótulo acessível ("tocando som"). Tela: vídeo `object-contain` em preto + selo "Ao vivo" `red-600` no canto superior esquerdo; webcam `object-cover`. Hover/foco: véu `black/40` com "Assistir" (participante sem webcam: `RiPushpinFill` "Destacar"; o destaque: `RiUnpinFill` "Soltar"). Foco: clicar fixa — fonte com vídeo no player de sempre (controles, tela cheia e sincronia intocados), participante sem webcam como quadradinho 16:9 centralizado no preto do player (`call-spotlight`, largura `min(100cqw, 100cqh·16/9)`); clicar de novo no destaque solta. Embaixo, a fileira de membros (`CallMembersRow`): quadradinhos na altura da fileira (padrão clamp(86, 13% do palco, 112)), rolagem horizontal; acima dela uma faixa de 16 com a alça do divisor (barra 48×4 `white/15`, `white/40` no hover, `brand-400` no foco, cursor `row-resize`) e, à direita, o botão de texto 12 "Esconder membros"/"Mostrar membros" (`stone-400`, hover `white/10`). "Modo foco" (`RiLayoutTop2Fill`) e "Ver em grade" no cabeçalho do painel; Esc volta à grade. Entrada pela grade: ícone de grade no cabeçalho do canal quando há voz e "Ver tudo em grade" no seletor "Ao vivo" | `room-client/call-grid.tsx`, `call-grid-layout.ts` |
| Player abrindo ("Assistir") | ao clicar em Assistir o painel abre na hora com o player em "Conectando à transmissão…" (ou "…à webcam"/"…à sessão sincronizada"): centralizado sobre o preto do vídeo, círculo de 56 `bg-white/10` com `RiLoader4Fill` girando em `brand-300`, título 16 semibold `stone-100`, linha 14 `stone-400`; `role="status"`. Depois de 2 tentativas de 12 s vira erro: círculo `red-500/15` com `RiErrorWarningFill` `red-400`, `role="alert"`, "Tentar de novo" (primário, `RiRefreshFill`) e "Fechar" | `room-client/live-watch.ts` |
| Depuração da transmissão (só admin) | `IconButton sm` com `RiPulseFill` no cabeçalho do painel, só para `user.role === "admin"` (papel vindo do servidor) e só com uma tela/webcam ampliada; `aria-pressed`, preferência em `localStorage["concord-screen-debug"]`. Painel `w-56` no canto superior direito do vídeo (`top-14 right-3`), `bg-black/75` com borda `white/10` e blur (superfície de vídeo, igual nos dois temas), `font-mono` 11/16 `tabular-nums`; título "Depuração · envio/recepção" em `brand-300`; atualiza a cada 1 s; na própria tela mostra também "Gargalo" e "Teto auto" (teto de bitrate da prioridade da voz / upload e o motivo) | `room-client/stream-debug-overlay.tsx`, `stream-stats.ts` |
| Popover "Conexão de voz" (2026-10-31) | ancorado na doca (`absolute bottom-full left-2`, `z-[600]`), 320 de largura (`w-80`, limitado pela viewport) e altura limitada com rolagem própria; mesma superfície do soundboard (raio 8, borda, `shadow-2xl`, `bg-white dark:bg-stone-900`). Gráfico de 5 min e o trio ping médio/último/perda em 14; frase de 12 dizendo se o ping alto é com uma pessoa ou com todo mundo, na cor de qualidade. Seções separadas por `border-t` com título 11 semibold caixa alta `stone-500`/`stone-400`: "Latência" (Voz (P2P), Transmissão (SFU), Servidor), "Por pessoa" (nome 14 + rota 12 atenuada à esquerda, ping 14 semibold na cor de qualidade + perda/jitter 12 à direita; pior primeiro), "Sua transmissão" (só transmitindo; aviso de saturação em caixa `amber-50`/`amber-950/30` com `RiAlertFill`), detalhes, e o "Testar conexão" (`Button sm` largura total com `RiSpeedUpFill`, barra de progresso de 4 `brand-500`/`brand-400` sobre `stone-200`/`stone-800`, resultado com a frase principal na cor do tom e dicas em lista). Cores de qualidade = `CONNECTION_QUALITY_TEXT` (brand/amber/red, sempre com par `dark:`) | `workspace-client/connection-stats-popover.tsx`, `room-client/network-diagnostics.ts` |
| Barra de controles da chamada | embaixo da grade/do player, fora da tela cheia: os mesmos controles da barra de tela cheia (`renderCallControls`), em pílulas de 56 (`CALL_BAR_GROUP_CLASS`, raio 12, padding 4) com botões de 48 raio 8 e desconectar vermelho redondo (`!rounded-full`, 56×48); tela cheia de 48 na ponta direita (some abaixo de `sm`): com fonte ampliada é a tela cheia do player, na grade o palco inteiro entra em tela cheia (`stageFullscreen`, a barra normal continua embaixo); some com o palco ocioso (ver "Palco da chamada"). Tem host de popover próprio (`call-bar-popover-host`, `h-0 w-0` em `left-1/2` acima da barra): menus de mic/fone e soundboard abertos POR ELA (origem `"call"`) entram nele por portal, centralizados (`left-1/2 -translate-x-1/2`); abertos pelo painel do usuário (origem `"dock"`, padrão) continuam ancorados na sidebar (`left-2`). Tela cheia vence sempre | `call-controls-bar`, `dockPopover`/`dockPopoverPlacement` |
| Soundboard | popover de 352 × 416 (`w-[22rem] h-[26rem]`, limitado pela viewport), mesma superfície do de estatísticas da conexão (raio 8, borda, `shadow-2xl`, `bg-white dark:bg-stone-900`); cabeçalho "Soundboard" 14 semibold + fechar 24; busca, abas "Em alta"/"Buscar" em pílula; grade de 4 colunas de botões "instantâneos": esfera de 56 com `bg-radial` na cor do som (paleta própria em `soundboard-tones.ts`, escolhida por hash estável do id — sem violeta/índigo), brilho no topo, `shadow-md` colorida e `inset-shadow`, afunda 2 px no clique e ganha anel `sky-400` com `animate-ping` enquanto toca; nome embaixo em 11, até 2 linhas. Rodapé: alto-falante (silenciar efeitos, vermelho quando mudo) + `range-slider` de volume + porcentagem, e a atribuição ao MyInstants. A esfera é um objeto colorido igual nos dois temas; o entorno segue o tema | `workspace-client/soundboard-popover.tsx` |
| Lista de membros (2026-10-30) | coluna de 240 (`lg:w-60`), cabeçalho 49. Grupos: cargos com "mostrar separadamente" na ordem de posição (cada pessoa disponível só no seu cargo separado mais alto), depois "Disponível", depois "Offline" (offline nunca é separado por cargo) — `groupMembersForList`. Título do grupo 12/16 semibold em caixa normal, padding 24 8 4 16, nome + contagem atenuada ("Disponível 4"). Linha de 42, margem lateral 8, raio 4, fundo no hover; avatar 32 com o ponto de status de 14 sobre o canto inferior direito e anel de 3 na cor da coluna (`stone-100`/`stone-900`, acompanha o hover); nome 16 peso 500 na cor do cargo mais alto que tem cor (`memberRoleColor`, senão `stone-700`/`stone-300`), truncado, coroa `amber` para o dono; embaixo, 12 atenuado, a atividade (sala de voz deste servidor / "Transmitindo em …") quando houver. Offline a 35% e sem ponto. Clique abre o cartão de perfil como antes | `workspace-client/member-list.tsx`, `server-roles.ts` |
| Cargos no cartão de perfil | seção "Cargos" (rótulo 12/16) no fim do cartão, só no contexto do servidor e se a pessoa tem cargo ou quem olha gerencia: pílulas de 24, raio 4, `stone-100`/`white/7`, ponto de 12 na cor do cargo (sem cor = `stone-400`); para dono/admin o ponto vira o × no hover e há um "+" de 24 que abre, dentro do cartão, a busca dos cargos que faltam (lista de 32 por linha). O cartão rola por dentro (`max-h` da tela) | `workspace-client/member-roles.tsx` |
| Configurações → Cargos | item "Cargos" na barra das configurações do servidor (dono ou admin). Topo: texto de ajuda + "Criar cargo" primário. Editor em cartão `stone-50`/`stone-900`: nome (até 32), cor com "Sem cor", cor livre (`input type=color` num bloco de 66×50) + paleta própria de 12 (`ROLE_COLOR_PRESETS`, sem o blurple) e campo hex; interruptor "Mostrar separadamente na lista de membros" (`role="switch"`, 40×24). Lista: linhas de ≥ 48, raio 8, borda; alça de arrastar, ponto, nome na cor, quantos membros, subir/descer, editar e excluir — excluir confirma na própria linha. Cada ação já salva (a barra de alterações não salvas é só do perfil) | `workspace-client/server-roles-settings.tsx` |
| Configurações → Voz e vídeo / menu do microfone (2026-10-30) | depois de microfone/saída/volume da chamada: "Volume de entrada" (`range-slider` 0–200%), "Modo de processamento" (Voz/Estúdio/Personalizado em `grid-cols-3`, chips de 32 raio 8, escolhido `brand-500` com texto branco, descrição 14 atenuada), "Supressão de ruído" (mesmos chips, só os supressores que o navegador roda; desabilitados no Estúdio), eco/AGC em checkbox (eco travado fora do Personalizado, ambos fora no Estúdio, com `title` explicando), interruptor "Determinar sensibilidade automaticamente" (`role="switch"` 40×24, igual ao dos cargos) e, desligado, o controle "Sensibilidade de entrada" 0–100 com o medidor ao vivo embaixo (trilho de 8, `stone-200`/`stone-700`, barra `brand-500`/`brand-400` acima do limiar e `amber-500`/`amber-400` abaixo, marcador de 2 `stone-900`/`stone-50` na posição do controle, `role="meter"`). Menu rápido do microfone: os supressores em grade de 3 colunas de chips de 11 px, raio 6 (`rounded-md`), rótulo curto ("Navegador") | `workspace-client.tsx` |
| Tela de Amigos (2026-10-30) | barra de 49: ícone + "Amigos", divisor vertical de 1×24, abas de 32 (raio 4, gap 16, ativa `stone-200`/`white/10`) "Disponível", "Todos", "Pendente" (com `Badge` de pedidos), "Bloqueado" e a aba-botão de marca "Adicionar amigo" (`brand-500`; selecionada vira texto `brand`). Lista: busca a 30 das bordas, título "Disponíveis 4" 12 em caixa normal (contagem atenuada), linhas de 62 com divisor em cima (some no hover dela e da de baixo), avatar 32 com ponto, nome 16 semibold + @usuário só no hover, status/atividade 14 embaixo; ações redondas de 36 (mensagem; "⋯" com "Iniciar chamada de voz" e "Remover amizade") que clareiam no hover da linha; pendentes recebidos com aceitar/recusar. "Adicionar amigo": título em caixa alta, ajuda e campo de 52 com o botão "Enviar pedido de amizade" dentro (um passo: busca o @nome e já envia); borda vermelha no erro, verde no sucesso. "Bloqueado" é só estado vazio (não há bloqueio no backend). Coluna "Ativo agora" de 360 só a partir de 1200 de largura: cartões raio 8 com o amigo e a sala (botão "Entrar"/"Abrir") ou a ligação; vazio = "Está tranquilo por enquanto…" | `workspace-client.tsx` (`FRIENDS_TAB_CLASS`, `FRIEND_ROW_CLASS`, `FRIEND_ACTION_CLASS`) |
| Palco da chamada (2026-10-30) | o painel de mídia (`broadcast-panel call-stage`, `bg-stone-950` nos dois temas) esconde o cabeçalho branco do canal e ganha um cabeçalho de 48 sobreposto (gradiente `black/75` → transparente): ícone 20 + nome 16 semibold, divisor e resumo ("N pessoas na chamada", transmissão vista); à direita botões de 32 claros (`STAGE_HEADER_BUTTON_CLASS`): depuração (admin), ver em grade, convidar para a sala, membros, chat (abre o chat como painel lateral de 360, `aria-pressed`), fechar e as ações globais (`headerActions`, recoloridas para o escuro). Conteúdo começa a 56 do topo. Com transmissão/webcam na tela, cabeçalho e barra somem depois de 3 s sem mexer o mouse (`CALL_STAGE_IDLE_MS`), nunca com foco de teclado ou menu aberto no host da barra. Sozinho na chamada: o próprio quadradinho + um quadradinho tracejado "Convide amigos" (com "Convidar") | `room-client.tsx`, `call-grid-layout.ts` |

### Régua de geometria dos modais (2026-10-26)

Mesma regra: medida da referência, cor do Dispeak (`bg-white dark:bg-stone-900`,
borda `stone-200`/`stone-800`, backdrop `stone-950/55` com blur leve).

| Elemento | Medida | Onde |
|---|---|---|
| Camada externa | padding 56 24 (`px-6 py-14`); o cartão nunca encosta na borda e rola o corpo quando passa da altura | `Dialog` |
| Cartão | raio 12, borda 1, `shadow-2xl`; `size` `sm` 444 (padrão), `md` 576, `lg` 680; `className` com largura própria ainda vence | `DIALOG_WIDTHS` |
| Cabeçalho | padding 24 16 0, sem borda inferior; título `h1` 24/32 bold centralizado; `description` 16/20 peso 400 atenuada logo abaixo | `Dialog` |
| Fechar | 32x32, ícone 24, absoluto a 12 do topo e 16 da direita, raio 4 | `Dialog` |
| Voltar (modal em passos) | `headerStart`: `IconButton` `sm` (32) espelhando o fechar, absoluto a 12 do topo e 16 da esquerda; ícone `RiArrowLeftFill` 20 | `Dialog` |
| Compartilhar tela | `size="lg"`, dois passos no app desktop: (1) "Compartilhar tela" — abas sublinhadas Aplicativos/Telas (`role=tablist`, ativa com borda inferior 2 `brand-500`) + atualizar (`IconButton` `sm`), grade 3 colunas (2 no estreito) de miniaturas 16:9 raio 8 com ícone 16 + nome truncado, anel 2 `brand-500` na escolhida/foco; clicar escolhe e avança; "Usar captura do navegador" como link discreto à esquerda do rodapé; (2) "Configurações da transmissão" com voltar — cartão Transmitindo (miniatura 256 + nome + Alterar), linha read-only de Canal de voz, chips de Resolução e Taxa de quadros (h 36, raio 8, `aria-pressed`, escolhido = `brand-500` com texto branco); rodapé Cancelar + "Ao vivo" (ou "Parar transmissão" em vermelho durante a captura). No navegador só existe o passo 2 (o seletor nativo é o passo 1), com chips de Perfil (Nitidez/Jogo) e FPS | `room-client/screen-share-dialog.tsx` |
| Criar servidor | 880 de largura (`className="max-w-[880px]"`), título "Criar servidor" + descrição; corpo em duas colunas a partir de `md` — os MESMOS campos das configurações do servidor (`ServerProfileFields`: Nome, Ícone, Banner, Cor do servidor, Descrição) à esquerda e a mesma prévia de 300 (`ServerProfilePreview`, `md:sticky`) à direita; uma coluna abaixo de `md`. Só o nome é obrigatório; ícone/banner pelo mesmo recorte (`ImageCropDialog` por cima, Esc fecha só ele). Rodapé Cancelar + "Criar servidor" ("Criando…"), desabilitado sem nome ou com envio de imagem em andamento | `workspace-client/create-server-dialog.tsx`, `server-profile-form.tsx` |
| Corpo | `body="list"` 8 8 8 24 (espaço para a barra de rolagem), `body="form"` 16 24 (padrão), `body="flush"` sem padding lateral (configurações com nav própria) | `DIALOG_BODIES` |
| Rodapé | `footer`: padding 16 24, ações à direita com gap 8; ação única principal pode ocupar a largura toda (`className="w-full"`); submit fora do `<form>` usa o atributo `form="id"` | `Dialog` |
| Item de lista clicável | 54 de altura, raio 8, borda 1, ícone 20 a 17 da esquerda, texto 16/20 a 53, seta 20 à direita | `DIALOG_OPTION_CLASS` |
| Botão | `md` 40 de altura, raio 8, texto 16/20 peso 500, padding 0 16; `sm` 32, raio 8, texto 14 (barras e popovers) | `ui/button.tsx` |
| Camadas de configurações (pessoais e do servidor) | não são `Dialog`: a mesma casca `SettingsShell` — cartão de 1360x820 a 40 de cada borda (`sm:inset-10` + máximos, centralizado), raio 12, borda 1, backdrop igual ao do modal; tela cheia abaixo de `sm`, com a barra lateral virando a lista inicial e um voltar no título | `SettingsShell` em `workspace-client/settings-layer.tsx` |
| Barra lateral das configurações | 253, padding 16 0 0 12; cabeçalho com avatar 48, nome 16/20 peso 600 e "Editar perfil" 14 com lápis; busca de 38, raio 8, que filtra por rótulo e palavras-chave; títulos de grupo 14/18 peso 500 com divisor de 1; itens de 36, raio 8, ícone 20, texto 16/20; item de ação (`action`) não vira seção e `danger` pinta de vermelho. Sem item "Perfil" (o "Editar perfil" do cabeçalho já abre o editor) | `SETTINGS_GROUPS` |
| Configurações do servidor | mesma casca; cabeçalho com ícone 48 + nome 16/20 peso 600 + "Configurações do servidor" 14 atenuado; grupo com o nome do servidor e "Perfil do servidor"; para o dono, depois de um divisor, "Excluir servidor" em vermelho (abre a confirmação de exclusão). Conteúdo em duas colunas a partir de `lg` (campos + prévia de 300 `sticky`), empilha abaixo; prévia com banner de 120 `cover` (cor do servidor como fallback), ícone 64 com anel de 6 na cor do cartão. Sem botões de rodapé: `UnsavedChangesBar contained` presa à coluna de conteúdo; salvar mantém a camada aberta; fechar com rascunho só faz a barra tremer. O recorte de imagem abre por cima (mesmo `z-[1000]`, renderizado depois) e pausa o foco e o Esc da camada | `workspace-client/server-settings-layer.tsx` |
| Conteúdo das configurações | título 16/20 peso 500 a 24 do topo e 16 da barra; fechar 32x32 raio 8 a 16/16; corpo de até 700 centralizado com rolagem própria; rótulos de campo 16/20 peso 500 (`SETTINGS_FIELD_LABEL`) | — |
| Editor de perfil | camada própria de 1202x800, raio 16; coluna de controles de 242 (recolhível, botão 32) com seções `h3` 14/18 peso 500 a 24 uma da outra e padding lateral 16; blocos de avatar/banner 100x100, raio 8, gap 8, "+" de 32; campo de cor 208x40, raio 8; prévia com padding 48 32 0 48; fundo da área central/direita no tom do painel (stone-50 / stone-800, nunca quase preto), com o cartão destacado por anel e sombra; coluna "como os outros veem" só a partir de `xl`; empilha tudo abaixo de `lg` | `workspace-client/profile-editor.tsx` |
| Card de perfil | um só componente (medido isolando só a imagem do banner) para o popover (300, raio 8, banner 300x105 com raio 8 em cima, avatar 80 com anel de 6 e canto em 16,61, ponto de status 18) e a prévia (400, banner 400x140 com raio 16 em cima, avatar 120 com anel de 9 e canto em 32,80, ponto 26, nome 24/32 peso 600, @usuário 14/18); anel na cor do cartão, conteúdo 16 abaixo do avatar com padding lateral 16; o contorno do cartão é `ring-1` (não `border`) para a largura medida ser a do banner; seções com rótulo 12/16 peso 500 e valor 14/18 | `workspace-client/profile-card.tsx` |
| Barra de alterações não salvas | flutua a 16 do rodapé da camada, até 700, raio 8, borda, `shadow-2xl`, padding 10 16; "Redefinir" texto + "Salvar alterações" `Button sm` primário; tentar fechar com rascunho remonta a barra com `animate-unsaved-shake` e tom vermelho em vez de descartar | `UnsavedChangesBar` |

Limite de propriedade intelectual (inegociável): nada de código, CSS, ícones,
logo, sons, fonte ou cor de marca de outro produto (UI-08). Use os tokens do
Dispeak (`brand-*`, `stone-*`), `@remixicon/react` e tema claro/escuro reais.

## Tokens (`frontend/app/globals.css`) — sistema de 2026-12-18

Redesenho de 2026-12-18 (regras de `.claude/rules/ui-ux.md` e skill `ui-craft`, com este documento vencendo
onde houver conflito). Cinco cores com nome, todas no matiz da marca:

| Nome | Claro | Escuro | Papel |
|---|---|---|---|
| Sálvia | `#68806e` (`brand-500`) | `#87a97d` (`brand-400`) | O único destaque: anel de quem fala, seleção, foco, marca. Fundo de botão com texto branco usa `brand-600` (5,9:1); o 500 com branco não passa AA |
| Tinta | `#151a16` (`stone-900`) | `#f4f4f4` (`stone-50`) | Texto |
| Sala | `#f8fbf9` (`stone-50`) | `#0f0f0f` (`stone-900`) | Fundo da página e do app (também `theme-color`) |
| Parede | `#e2e8e4` (`stone-200`) | `#262626` (`stone-700`) | Bordas e superfícies elevadas |
| Tela | `#0b0e0c` / `#070707` (`stone-950`) | igual | Superfície de vídeo, escura nos dois temas |

```css
@theme {
  --font-sans: "Atkinson Hyperlegible Next", ui-sans-serif, system-ui, …;
  --font-display: var(--font-sans);           /* uma família só */
  --font-mono: ui-monospace, …;               /* só código de verdade */
  --radius-md: .375rem; --radius-lg: .5rem; --radius-xl: .75rem; --radius-2xl: 1rem;
  --ease-out: cubic-bezier(0.23, 1, 0.32, 1);            /* entrar / sair */
  --ease-in-out: cubic-bezier(0.645, 0.045, 0.355, 1);   /* mover */
  --ease-drawer: cubic-bezier(0.32, 0.72, 0, 1);         /* gaveta */
  --color-brand-50 … 950;                     /* sálvia, ancorada em #68806e */
  --color-danger-* / --color-warn-* / --color-sound-*;   /* semânticas em OKLCH */
}
:root { --dur-instant: 100ms; --dur-fast: 160ms; --dur-base: 220ms; --dur-slow: 300ms; }
@custom-variant hover (&:hover { @media (hover: hover) and (pointer: fine) { @slot; } });
```

- **Marca**: sálvia (`brand-500 = #68806e`), a mesma cor usada como
  `accentColor` padrão de usuários/servidores no backend e no frontend. O azul
  cobalto de 2026-12-02 foi desfeito em 2026-12-03 a pedido do dono. Sálvia é
  destaque, nunca fundo de página inteira (landing rejeitada em 2026-11-18).
- **Neutros**: a escala `stone` é redefinida em `globals.css` nos dois temas,
  no claro tingida com o matiz da sálvia (OKLCH h 152,7, croma ≤ 0,013), lendo
  como cinza; no escuro, preto e cinza puros, sem matiz nenhum (croma 0; `stone-900 = #0f0f0f`), por decisão do dono em 2026-12-18. Exceção deliberada à regra do neutro tingido: não tinja o escuro.
  Não introduza `gray`/`zinc`/`slate`.
- **Volume** (2026-12-18): botão primário/perigo com preenchimento sólido
  (`brand-600`/`danger-600`), brilho de 1 px no topo e sombra curta tingida
  com o próprio matiz (`color-mix`), sem gradiente; secundário como superfície
  elevada com borda fina; campos com sombra interna e halo de foco. Nada de
  placa chapada, nada de glow.
- **Semânticas**: tokens próprios em OKLCH com croma contido — `danger`
  (erro/mutado/perigo), `warn` (aviso/ausente/instável), `sound` (alguém
  tocando um som do soundboard). Conectado/sucesso/voz ativa é a própria
  `brand`. Não use `red`/`amber`/`sky`/`emerald` stock. A única paleta
  decorativa é a dos botões do soundboard (`SOUNDBOARD_TONES`).
- **Tipografia**: Atkinson Hyperlegible Next (OFL 1.1, variável 200–800),
  servida de `frontend/public/fonts/` (subconjunto latino, cobre todo o pt-BR;
  licença ao lado; pré-carregada no `layout.tsx`; sem CDN). Uma família: título
  grande ganha peso 700–800 e tracking negativo, não outra fonte. O zero da
  fonte é cortado de propósito (legibilidade). Mono só em código de verdade
  (hex de cor, comando de instalação, depuração, `mensagem.txt`); cronômetro e
  tempo de mídia usam a sans com `tabular-nums`. Escala: `text-xs` (12) é o
  mínimo, `text-sm` corpo de controles, `text-base` texto de mensagem,
  `text-lg`+ títulos. Nada abaixo de 12 px (exceto iniciais no avatar de 24).
- **Rótulos**: sempre em caixa normal, sem tracking aberto. Título de grupo com
  contagem: nome + número atenuado em `tabular-nums` ("Disponível 4"), nunca
  "NOME — N". Plural escrito por extenso ("1 cadastro", "3 cadastros"), nunca
  "pedido(s)".
- **Espaçamento**: siga a escala padrão do Tailwind (`gap-1.5`, `gap-2`,
  `gap-2.5`, `p-3`, `p-3.5`, `p-4`, `p-5`) — os valores mais usados no app já
  convergem para esses múltiplos; não invente valores arbitrários como
  `p-[13px]` sem necessidade real.
- **Raio por hierarquia** (2026-12-18, coincide com a escala padrão do Tailwind, então o palco da chamada não tem mais escala própria): `rounded-md` 6 (chips, tags, abas pequenas), `rounded-lg` 8 (botões, campos, linhas de lista, itens de menu), `rounded-xl` 12 (popovers, menus, cartões), `rounded-2xl` 16 (modais e camadas). `rounded-full` só em avatar, ponto de status, contador e o desligar da chamada; chip/filtro em pílula só quando for de fato um chip. Nada de `rounded-[Npx]` solto. No shell, a área de conteúdo (`community-content`) tem o canto superior esquerdo `md:rounded-tl-2xl` sobre o fundo da lista de canais.
- **Movimento** (2026-12-18): anime só `transform`/`scale`/`translate`, `opacity` e `filter` (exceção: `stroke-dashoffset` do check desenhado). Entrar/sair com `--ease-out`, mover com `--ease-in-out`, nunca ease-in; 100/160/220/300 ms. Botões `active:scale-[0.97]` em 100 ms. Menus e popovers: `animate-menu-in` (95% → 100%, 220 ms) com `origin-*` apontando para o gatilho (`origin-bottom-left` na doca, `origin-top-right` no cabeçalho); as entradas animam a propriedade `scale`, não `transform`, para não brigar com o posicionamento. Interruptores movem o knob com `translate-x-4`, barras de progresso e medidores com `scaleX` + `origin-left`, o indicador da barra de servidores com `scale-y`, o miniplayer com `translate`. Hover só com ponteiro fino (variante `hover` redefinida). Tudo some com `prefers-reduced-motion` e com "Reduzir movimento". Frequência de uso decide o capricho: o dia a dia só tem press e troca de cor; o raro e importante (pausa votada na demonstração, bug achatado) ganha mais.
- **Cabeçalho do palco da chamada**: só o que se usa o tempo todo fica solto (ativar áudio quando bloqueado, ver em grade/modo foco, chat, fechar); o resto mora no menu "Mais opções" (`room-client/stage-menu.tsx`): convidar, membros, depuração, reportar bug, notificações, tema e sair.
- **Elevação**: `shadow-sm` (controles), `shadow-md`/`shadow-lg` (popovers
  ancorados), `shadow-2xl` (modais e painéis flutuantes). Sombra custom só
  tingida com o matiz (`color-mix(in oklab, var(--color-stone-900) N%, transparent)`),
  nunca preto puro sobre cor.

## Tema claro/escuro

O tema **não** segue `prefers-color-scheme` sozinho — é controlado por um
`data-theme="light"|"dark"` escrito pelo próprio app (`toggleTheme()` em
`workspace-client.tsx`, mesma leitura em `frontend/app/page.tsx` e
`complete-emoji-picker.tsx`) e persistido em `localStorage["dispeak-theme"]`
(chave antiga, não renomear). O `@custom-variant dark` em `globals.css`
prende o variant `dark:` do Tailwind a esse atributo, não ao padrão nativo:

```css
@custom-variant dark (&:where([data-theme="dark"], [data-theme="dark"] *));
```

Isso significa que **todo componente novo deve ter um par `dark:` explícito**
para cada cor de superfície/texto — nunca hardcode uma cor que só funciona num
tema. Padrão observado em todo o app: `bg-white dark:bg-stone-900`,
`text-stone-900 dark:text-stone-100`, `border-stone-200 dark:border-stone-800`.
Tema claro e escuro precisam permanecer **visualmente equivalentes em
hierarquia e legibilidade** — valide os dois antes de fechar qualquer tarefa
visual, inclusive no WebView2 do app desktop (que herda o mesmo bundle).

## Componentes compartilhados — `frontend/app/ui/`

Antes de escrever markup novo, procure aqui. Não crie um botão/input/modal
"local" quando um destes já resolve:

| Arquivo | Exporta | Uso |
|---|---|---|
| `button.tsx` | `Button`, `IconButton` | `Button` para ações com rótulo (`variant`: `primary`/`secondary`/`ghost`/`danger`, `size`: `sm`/`md`). `IconButton` para ações só-ícone compactas com cantos discretos (usa `active` para estado pressionado/selecionado, não uma classe custom). |
| `avatar.tsx` | `Avatar`, `PresenceAvatar` | Avatar circular com fallback de iniciais e `accent` (cor de fundo). `PresenceAvatar` acrescenta o indicador de presença (bolinha) — mas `room-client.tsx`/`workspace-client.tsx` ainda têm sua própria `ProfileAvatar`/`PresenceRing` locais por compatibilidade com o `profileMediaUrl()` de cada arquivo; mantenha a mesma aparência se criar uma nova instância. |
| `badge.tsx` | `Badge` | Contador circular/pílula (`tone`: `brand`/`danger`/`neutral`) — menções, pendências, participantes. |
| `dialog.tsx` | `Dialog`, `DIALOG_OPTION_CLASS` | Modal centralizado padrão: backdrop com blur, cartão de raio 12 com borda, cabeçalho centralizado (`title` + `description`), corpo (`body`), rodapé de ações (`footer`), fechar no canto, fecha ao clicar fora (`dismissOnBackdrop`) — ver "Régua de geometria dos modais". Combine com `useEscapeClose` (em `frontend/app/overlay-utils.ts`) no componente pai para Esc — `Dialog` não decide sozinho quando Esc é seguro (confirmações destrutivas e ligações recebidas não fecham por Esc, ver `convencoes.md`). |
| `field.tsx` | `Field`, `TextInput`, `TextArea`, `Select`, `FormError`, `InlineLabel` | Controles de formulário com borda/foco consistentes. `TextInput` encaminha `ref` (necessário para o input de mensagem e de edição). `FormError` já decide não renderizar nada quando vazio. |
| `toast.tsx` + `notice.ts` | `Toast`, `useNotice` | **O único aviso do app** (2026-10-29; substituiu a pílula branca do rodapé). `const [notice, setNotice, dismissNotice] = useNotice()` + `<Toast notice={notice} onDismiss={dismissNotice} />`. `setNotice("…")` continua aceitando só o texto (o tipo sai do texto: reticências no fim = carregando, "Não foi possível…"/"falhou" = erro, "caiu"/"bloqueou"/"indisponível" = aviso, "copiado"/"enviado"/"salvo" = sucesso, senão informação; texto com mais de uma frase vira título + descrição sem mudar palavra) ou `{ kind, title, description, action }` — erro de `catch` passa `kind: "error"` explícito. Ver "Aviso (toast)" abaixo. |

`jsx-a11y` não enxerga automaticamente que `TextInput`/`TextArea`/`Select`
envolvem controles nativos — o mapeamento vive em
`frontend/eslint.config.mjs` → `settings["jsx-a11y"].components`. Se criar um novo
primitivo de campo, adicione-o lá também.

## Aviso (toast) — padrão único (2026-10-29)

Todo aviso efêmero (informação, carregando, sucesso, aviso, erro) passa pelo
mesmo `<Toast>` de `frontend/app/ui/toast.tsx`; nenhuma tela monta barra própria.

- **Posição**: topo, centralizado (`fixed inset-x-0 top-3`), `z-[1200]`
  (acima de modal e popover), largura `min(28rem, 100vw − 2rem)`. No topo
  ele não briga com o composer, o painel do usuário nem a barra da chamada.
- **Cartão**: `rounded-xl`, borda 1, `shadow-2xl`, `bg-white
  dark:bg-stone-900` (texto `stone-900`/`stone-50`) — os dois temas com a
  mesma hierarquia. Sem faixa colorida na borda (2026-12-18).
- **Ícone por tipo** (Remix preenchido, 20, sem círculo tingido; só o ícone
  carrega a cor): informação `RiInformationFill` em `stone`; carregando
  `RiLoader4Fill` girando (só com `motion-safe`) e sucesso
  `RiCheckboxCircleFill` em `brand`; aviso `RiAlertFill` em `warn`; erro
  `RiErrorWarningFill` em `danger`.
- **Texto**: título 14/20 semibold; descrição opcional 14/20 atenuada.
- **Ações**: botão opcional (`Button sm secondary`, fecha o aviso depois de
  agir) e fechar (`IconButton sm`, "Fechar aviso").
- **Duração** (`NOTICE_DURATION_MS`): informação e sucesso 4,2 s, aviso 6 s,
  erro 7 s; carregando fica até ser trocado ou fechado (teto de 20 s só para
  não ficar preso).
- **Acessibilidade**: a região é sempre montada com `role="status"`,
  `aria-live` `polite` (`assertive` para erro) e `aria-atomic`.
- **Entrada**: `animate-toast-in` (desce 8 px e aparece em 220 ms, `--ease-out`;
  nada com `prefers-reduced-motion`).

Estado de carregamento de uma superfície (ex.: player abrindo uma
transmissão) não é toast: fica na própria superfície — ver o "Conectando à
transmissão…" do player (`room-client/live-watch.ts`), centralizado sobre o
vídeo com o mesmo ícone de carregamento e, no erro, "Tentar de novo"/"Fechar".

## Ícones — Remix Icon (preenchido)

FontAwesome, `lucide-react`, `@phosphor-icons/react` e `iconoir-react` (este
último citado em revisões antigas deste documento, nunca chegou a ficar —
não está em `frontend/package.json` e nenhum arquivo importa dele) foram todos
removidos/descartados. A interface inteira usa **`@remixicon/react`**, no
estilo preenchido: sempre o nome termina em `Fill` (`RiMicFill`,
`RiBugFill`, `RiCloseFill`), nunca a variante `Line` (traço fino) como
padrão — dimensionado por classe Tailwind (`h-4 w-4` etc.).

A variante `Line` (ex.: `RiMicLine`) é a única exceção tolerada a "tudo
preenchido", usada só quando o estado é "neutro/desligado" e precisa
contrastar visualmente do estado "ativo/preenchido" do mesmo ícone (raro —
confirme no código existente antes de usar). Antes de escolher um ícone
novo, confira o nome exato em `node_modules/@remixicon/react/dist/*.d.ts`
ou no catálogo em remixicon.com — os nomes do Remix Icon raramente
coincidem com os de lucide/phosphor/iconoir (ex.: `ChevronDown` →
`RiArrowDownSFill`, `X` → `RiCloseFill`, `Mic` → `RiMicFill`/`RiMicOffFill`).
Nunca desenhe SVG manualmente.

## Catálogo de superfícies

- **Landing** (`frontend/app/landing/`, 2026-12-18): fundo `stone-50`/`stone-900`
  (nunca sálvia de fundo), tudo alinhado à esquerda numa moldura `max-w-6xl`.
  Título que diz o que o Dispeak faz ("Assista junto com seus amigos,
  conversando por voz."), um parágrafo e **um** botão principal
  (`LandingDownload`: "Baixar para Windows/Linux" quando há versão publicada,
  com "ou abrir no navegador" como link; senão "Abrir no navegador"). O único
  momento com cor e movimento é `PauseDemo`, rotulada "Demonstração com dados
  fictícios": pedir pausa, votos em sequência e "Pausado para todos em
  0:42:17" com o check desenhado. Depois, duas seções de texto com título à
  esquerda (o que passa pelo servidor; onde usar). Sem grade de recursos com
  ícone, sem faixa de números, sem depoimento, sem pílula acima do título.
  Prévia de compartilhamento: `public/og.png` (1200×630, captura real).
- **Portão de conta** (`frontend/app/account-gate.tsx`, 2026-12-18): mesmo
  fundo e cabeçalho com logo da landing; cartão único de 420, título à
  esquerda que diz a ação ("Entrar no Dispeak", "Pedir uma conta"), botão
  que nomeia o resultado e troca o rótulo durante a espera ("Entrando…",
  "Enviando pedido…"); links de texto sublinhados com alvo de 44. Sem desenho
  de fundo. Usa `Button`, `TextInput`, `FormError`.
- **Casca do workspace** (`workspace-client.tsx`): cabeçalho fixo de 56px
  (`h-14`) com logo, trocador de servidores/amigos, notificações, tema e
  sair; corpo em `flex` (lista de canais + conteúdo); dock de voz no rodapé
  da lista de canais com popovers ancorados (`absolute bottom-full`) para
  microfone/áudio/estatísticas de conexão. Quando a voz está conectada, as
  quatro ações de mídia (webcam, tela, sessão sincronizada, soundboard)
  formam uma fileira `grid grid-cols-4 gap-2` de botões de 32; supressão de
  ruído e desconectar ficam na linha de status (ver a régua acima).
- **Núcleo da sala** (`room-client.tsx`): cabeçalho de sala (texto ou voz),
  painel de transmissão/sessão sincronizada (`bg-stone-950`, controles
  translúcidos com auto-hide), chat com balões sem moldura de "bolha"
  clássica (mensagens agrupadas por dia, ações reveladas no hover), composer
  fixo no rodapé com picker de mídia como painel flutuante acima dele.
- **Controlador de transmissão** (`room-client/media-controller.tsx`, 2026-11-09):
  um por transmissão (player ampliado, quadradinho da grade, janela separada,
  miniplayer), sobre a superfície de vídeo — escuro nos dois temas, como o palco;
  botões `IconButton` claros (`MEDIA_BUTTON_CLASS`), slider de volume vertical num
  popover `fixed` `z-[600]` (nenhum ancestral do controlador pode ter transform ou
  filtro). Some com o mouse parado só por opacidade.
- **Miniplayer** (`room-client/miniplayer.tsx`): painel flutuante `z-[550]` (abaixo
  dos popovers), superfície de vídeo escura com borda `border-stone-300
  dark:border-white/10` para não sumir no tema claro, `shadow-2xl`, raio de cartão.
- **Modais**: sempre via `Dialog` — votação, criar servidor/sala,
  adicionar amigo, convite pendente,
  confirmação de remoção, ligação recebida, compartilhar tela, sessão
  sincronizada (este último é o próprio `Dialog` dentro de um `createPortal`
  para escapar do overflow do player).
- **Popovers ancorados** (não são `Dialog`): menu de servidores, notificações,
  perfil próprio/alheio, menu de volume por participante, menus rápidos de
  áudio — `absolute`/`fixed` posicionados relativo ao acionador ou a
  coordenadas calculadas em JS (`profileAnchor`, `memberVolumeMenu`), com
  `z-[600]` (popover) a `z-[1000]` (modal) a `z-[1200]` (toast) — siga essa
  ordem de camadas para qualquer painel novo.

## Checklist para UI nova

- [ ] Usei um componente de `frontend/app/ui/` em vez de recriar botão/input/modal.
- [ ] Toda cor de superfície/texto/borda tem par `dark:` equivalente.
- [ ] Ícone vem de `@remixicon/react`, variante `Fill` (ou `Line` só quando
      é o estado "neutro" ao lado da mesma variante preenchida "ativo"),
      dimensionado por classe (`h-4 w-4` etc.).
- [ ] Nenhuma classe CSS solta foi adicionada fora de `frontend/app/globals.css`.
- [ ] A superfície não empilha servidor+canais+chat+membros sempre visíveis
      ao mesmo tempo (ver "Identidade visual" acima).
- [ ] Aviso efêmero usa `setNotice`/`<Toast>` (`useNotice`), nunca uma barra própria.
- [ ] Modal usa `Dialog`; popover ancorado segue a ordem de `z-index`
      (`600` popover / `1000` modal / `1200` toast).
- [ ] Validei tema claro e escuro, com e sem conteúdo, foco/hover/disabled.
- [ ] Validei viewport estreita (o composer e os controles de voz nunca
      exigem scroll da página para serem alcançados) e o comportamento sem
      hover (o app roda também no WebView2 do Dispeak Desktop).
- [ ] Nada de caixa alta com tracking, eyebrow, gradiente decorativo, glow, ícone em quadradinho colorido nem faixa colorida na borda.
- [ ] Animei só transform/scale/opacity/filter, com os tokens de easing e duração; menu com `origin-*` no gatilho.
- [ ] Alvos de toque ≥ 44 px (ícone-botão já expande a área com `::before`); texto ≥ 12 px; números que mudam com `tabular-nums`.
- [ ] Estado vazio dá um ponto de partida; carregamento com esqueleto na forma do conteúdo.
- [ ] Rodei `npm run lint` e, quando a mudança justificar, `npm test`.

## Débito conhecido (não introduzido por esta migração)

- Resolvido: `tests/rendered-html.test.mjs` tinha, por causa da migração para
  Tailwind, 36 testes com asserções por regex sobre as classes CSS literais
  do sistema retrô antigo (ex.: `.channel-list-resizer`, `--layer-picker:400`,
  `.chat-composer>.media-picker`). Todos os 48 testes do arquivo foram
  atualizados para verificar a estrutura/comportamento real de hoje (classes
  Tailwind, componentes de `frontend/app/ui/`). Nenhuma garantia original foi perdida
  silenciosamente: onde o comportamento mudou de fato (ex.: o hack de forçar
  cor do campo de busca do emoji picker com `!important`, o cabeçalho mobile
  de duas linhas, a descrição textual do hold time de 70ms do gate de ruído
  forte), o teste documenta a mudança em comentário em vez de inventar uma
  asserção falsa. `docs/arquitetura.md`/este arquivo descrevem o estado atual;
  não há mais débito pendente deste tipo nesse arquivo.
