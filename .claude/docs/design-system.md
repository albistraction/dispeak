# Design system — Concord "retrô 2000s"

O visual é intencional: interface de software desktop do início dos anos 2000 —
papel bege, molduras de janela com gradiente cinza, títulos em Georgia serif,
botões com relevo — mas **evoluindo para uma execução mais moderna e organizada**
(cantos arredondados, mais respiro, hierarquia mais clara, "sensação" de app
tipo Discord), sem trocar paleta, fontes ou identidade retrô. O tema não mudou;
o polimento sim.

## Segunda camada de tokens ("Concord interface system")

A partir de `app/globals.css` linha ~126 existe um **segundo `:root`** com o
conjunto de tokens realmente usado na maior parte da UI moderna (sobrepõe o
primeiro onde os nomes coincidem, ex.: `--danger`):

```css
--ink:#1d1f1b            /* fundo escuro (topbars, modais)   */
--ink-raised:#292b26
--mineral:#68806e        /* verde de ação, variação de --green */
--mineral-bright:#87a18c
--mineral-soft:#dbe3d9
--signal:#bb6256
--signal-soft:#ecd8d4
--warning:#9c7c3e
--danger:#95493f
--shadow-low / --shadow-high
--font-interface:"Segoe UI Variable Text",...
--font-display:Bahnschrift,...
```

Prefira estes tokens em UI nova. O catálogo de cores no topo deste arquivo
(`--green`, `--dark`, `--brown`...) ainda existe e ainda é usado em trechos
mais antigos do CSS — não precisa migrar tudo de uma vez, mas **não crie um
terceiro sistema de cor**: reuse um dos dois.

## Modernização visual (duas passadas, mesmo tema)

**Passada 1** — só cantos e um pouco de padding: `--form-radius` (definido em
`.app-form`) subiu de `4px` para `8px`; modais (`.retro-modal>section`) foram
para `border-radius:14px`; alguns componentes ganharam `border-radius:8px`.
Isso sozinho **não foi suficiente** — o app continuava parecendo "igual",
porque cantos arredondados sem profundidade/hierarquia não mudam a sensação.

**Passada 2** — o que realmente muda a percepção, sem trocar paleta/fonte:

- **Profundidade real**: `.channel-list`, `.chat-toolbar` e `.retro-chat-form`
  ganharam `box-shadow` de verdade (não só um filete de 1px) separando
  sidebar / topo / composer do conteúdo — é isso que dá sensação de camada.
  Modais e popovers (`.notification-panel`, `.own-profile-popover`,
  `.profile-card-popover`, `.message-reaction-picker`) foram unificados no
  mesmo `border-radius:10-14px` — antes cada um tinha um raio diferente e
  parecia UI de gerações distintas dentro do mesmo app.
- **Espaçamento revisado por área**, não só nos pontos tocados antes:
  `.channel-server-title`, `.channel-row>.channel-primary`,
  `.voice-tree-item>button`, `.voice-tree-members>div`,
  `.channel-list footer.voice-dock`, `.chat-log`, `.chat-composer` — todos com
  padding/gap maiores e mais consistentes entre si.
- **Hierarquia tipográfica no chat**: `.chat-message-author` ficou perto do
  tamanho do corpo da mensagem (13px, `font-weight:750`, já existia);
  `.chat-message-meta time` (o horário) ficou visivelmente menor e mais claro
  — antes nome e timestamp brigavam pelo mesmo peso visual.
- **Estados interativos**: toda ação de ícone solto (`.icon-action`,
  `.chat-toolbar-actions button`, `.direct-chat-actions button`) ganhou
  transição de 140ms e um `scale(.93)` sutil no `:active`; itens de lista e
  botões de ícone ganharam `:focus-visible` com contorno visível
  (`--mineral-bright`), não só o outline genérico do body.
- Ícones FontAwesome dentro de barras de ação (`.chat-toolbar-actions`,
  `.direct-chat-actions`, `.server-switcher-actions .icon-action`) foram
  padronizados em `13px` — antes variavam por herdar `1em` do contexto.
- Avatares **continuam círculo perfeito** (`.profile-avatar { border-radius:50% }`)
  — não mexer nisso.

**Passada 3** — o usuário considerou as passadas 1-2 insuficientes ("muito
brega" / "quero melhor, não igual") e pediu explicitamente para abandonar a
regra de "raio 4-8px, sombra fina" onde ela ainda deixasse a UI com cara de
caixa plana. Nova escala de profundidade em `:root` (perto da "Concord
interface system"): `--r-xs/sm/md/lg/full` (8/12/16/22/999px, substitui os
`border-radius` literais de 3-8px espalhados pelo arquivo) e `--e-1/2/3/4`
(sombras em camadas, não mais um `box-shadow` de 1 linha), `--ease`
(`cubic-bezier(.2,.8,.2,1)`) para toda transição nova, `--mineral-grad`/
`--mineral-grad-hover` (gradiente diagonal, não mais fill sólido) para botões
primários. `.account-primary`, os botões de `.app-form` e a família
`.plain-button`/`.chat-toolbar-actions button`/`.share-source button` ganharam
esse gradiente + sombra em camadas + `translateY(-1px)` no hover e
`scale(.98)` no `:active` — não é só canto arredondado, é elevação real que
reage ao toque. `.retro-modal` ganhou animação de entrada (`modal-veil-in` +
`modal-pop-in`, respeitando `prefers-reduced-motion`) e blur de fundo maior.

O modal de transmissão (`.screen-share-dialog`) foi reconstruído para seguir o
padrão "seletor de captura" que apps de chamada de vídeo usam (abas e
qualidade/fps como **controle segmentado real** — trilha arredondada com pill
sólida no item ativo, não mais quadrados com borda de 1px) em vez do padrão
antigo de abas sublinhadas + botões retangulares. Ver `.capture-tabs`,
`.capture-pill-group`, `.capture-preview`, `.capture-source-card` em
`app/globals.css`. Continue nessa linha (controle segmentado, cartão com
sombra em camadas, gradiente diagonal no accent) ao tocar qualquer modal ou
grupo de opções novo — não volte para borda fina + fundo plano.

**Modernização 2026 (em andamento, por etapas)** — briefing do usuário pedindo
redesign integral do app (login, sidebar, chat, voz, transmissões, catálogo,
modais, formulários, tema claro/escuro, responsividade), preservando paleta
verde-mineral/bege/grafite e a identidade retrô-evoluída, sem copiar
Discord/Teams/Slack. Lista real de etapas (substitui a referência antiga a
"13 etapas no histórico de commits" — essa lista nunca existiu por escrito em
lugar nenhum; esta é a lista canônica a partir de agora):

- **Etapa 1 — inventário.** Concluída.
- **Etapa 2 — tokens.** Concluída. Acrescentou ao `:root` de ~linha 131 os
  nomes de token pedidos no briefing (`--surface-*`,
  `--text-primary/secondary/muted`, `--accent-primary/hover`, `--success`,
  `--focus-ring`, `--shadow-medium`, `--radius-small/medium`,
  `--control-height(-small)`, `--sidebar-width`, `--topbar-height`) **todos
  como alias de tokens já existentes** (ex.: `--surface-base: var(--paper)`) —
  só `--surface-hover`, `--text-muted`, `--success` e `--focus-ring` são
  valores novos de verdade, e mesmo esses vieram de cores já em uso na UI, não
  inventadas. Prefira esses nomes em CSS novo a partir de agora; os nomes
  antigos (`--paper`, `--mineral`, `--muted`...) continuam válidos e não serão
  removidos — são a mesma coisa, dois vocabulários sobre o mesmo valor.
- **Etapa 3 — login/aprovação de conta e casca global.** Concluída. O app já
  tinha passado por Passadas 1-3 (ver acima), mas cada uma delas *acrescentou*
  uma segunda declaração para o mesmo seletor em vez de editar a regra
  original — resultado: `.account-page`, `.account-card`, `.account-card>header`,
  `.account-body`, `.account-form`, `.account-switch`, `.form-error`,
  `.admin-panel`, `.approval-row`, `.community-account` e `.window-title`
  dependiam de duas regras não-adjacentes (uma "base" perto do topo do
  arquivo, outra "moderna" centenas de linhas depois) para funcionar —
  exatamente o padrão que a Governança visual permanente pede para não
  repetir. Esta etapa consolidou cada uma dessas classes em uma única regra
  canônica, dobrando para dentro dela as propriedades estruturais que antes só
  funcionavam por dependerem silenciosamente do bloco legado
  (`display:flex`/`display:grid`, `width:100%`, cor de texto base). Também:
  removida a classe morta `.account-bar` (zero uso em JSX, confirmado por
  grep); `.admin-panel`/`.approval-row` trocaram cor amarela fixa por
  `color-mix(in srgb, var(--warning) …)` e ganharam transição de hover no
  botão "Aprovar conta", com tema escuro próprio em vez de herdar a lista
  genérica de botões neutros; `.form-error` virou uma única regra (antes duas
  cópias quase idênticas, cada uma com `!important` no tema escuro) usada
  tanto em `.account-page` quanto em `.community-shell`; removido o
  `!important` de `.theme-icon-toggle`/`.icon-only-action` (não fazia falta —
  a regra já vencia por ordem no arquivo); `.server-switcher` e
  `.server-switcher-actions` receberam o mesmo tratamento. **Não tocado nesta
  etapa** (fica para a Etapa 4): o restante de `.channel-list`, `.channel-row`,
  `.channel-server-title`, `.voice-tree-*` — a sidebar de canais em si.
- **Etapa 4 — sidebar/navegação.** Concluída. Achou exatamente o mesmo padrão
  da Etapa 3 nas classes que ela deixou de fora — `.channel-list`,
  `.channel-server-title`, `.channel-row`/`.channel-primary`,
  `.voice-tree-item`, `.voice-tree-members`, `.online-dot` e o corpo de
  `.channel-list footer.voice-dock` tinham uma regra "legada" (de antes da
  `.channel-row`/`.voice-tree-item` existirem como wrapper, começo do arquivo)
  e uma regra "moderna" centenas de linhas depois, a segunda dependendo
  silenciosamente de propriedades estruturais da primeira (`display:flex`,
  `align-items:center`, `background:transparent`, `text-align:left`,
  `margin-left:auto` no badge "conectado", `display:grid` em
  `.voice-tree-members>div`, `text-transform:uppercase` no título do servidor
  e nos cabeçalhos de seção). Consolidado: cada seletor agora tem uma única
  regra canônica com essas propriedades dobradas para dentro; as regras legadas
  que sobravam sem nenhuma propriedade viva foram removidas. Achados extras do
  mesmo padrão, fora da lista original mas na mesma vizinhança: `.voice-tree-item>button`
  (seletor morto desde que o delete button passou a viver dentro de
  `.channel-row` — não bate com o DOM atual há tempos; removido de todo lugar
  onde ainda aparecia hoje, incluindo o teste de regex correspondente) e
  `.channel-list section>button` (também morto para canais, mas por acidente
  ainda vencia em especificidade sobre `.add-friend-button`/`.friend-request-alert`
  e forçava `display:flex` onde o componente pedia `display:grid` — removido).
  `.voice-dock-controls .join-quick-controls` tinha o mesmo problema em uma
  geração mais recente do arquivo (redesenho em grade de 4 colunas por cima de
  uma versão flex antiga, inclusive dois valores de cor ligeiramente diferentes
  para `.media-active` no tema escuro — drift de duplicação, não intencional);
  consolidado do mesmo jeito, sem mudar a aparência final (a versão que já
  vencia por especificidade continua vencendo, só que sozinha agora), e o
  estado `:disabled` (que só existia na regra morta) foi restaurado na regra
  viva. `.server-switcher-actions button:hover` também pegava o botão
  `.danger-link` ("Remover…") sem querer e trocava a cor vermelha por azul no
  hover — o tema escuro já excluía isso com `:not(.danger-link)`, o claro não;
  agora os dois tratam igual. `.no-server` (estado vazio "você ainda não tem um
  servidor") não tinha nenhuma duplicação, mas também nunca foi modernizado:
  virou um bloco centralizado com os tokens de texto secundário, e o botão
  "Criar o primeiro" passou a usar `className="account-primary"` (reaproveita
  o botão primário já existente em vez de criar uma variação nova só pra essa
  tela).
- **Etapa 5 — chat/composer.** Concluída. Achou o mesmo padrão das Etapas 3-4
  em escala maior aqui: `.chat-terminal`/`.primary-chat.chat-terminal`,
  `.chat-log`/`.empty-chat`/`.chat-log article header`, `.chat-toolbar`,
  `.chat-first-content` e `.retro-chat-form` (rótulo, input, botão) tinham uma
  regra "legada" (de antes de existirem `.primary-chat`/`.chat-composer` como
  wrapper) e uma regra "moderna" centenas de linhas depois, a segunda
  dependendo silenciosamente de propriedades estruturais da primeira
  (`position`, `flex`, `display:flex`/`flex-direction:column`,
  `font-weight:700` do nome do autor, `display:block` do rótulo do composer).
  Consolidado: cada seletor agora tem uma única regra canônica com essas
  propriedades dobradas para dentro; as regras legadas sem nada vivo foram
  removidas.
  **Achado mais sério** (não só duplicação inofensiva): a regra legada
  `.retro-chat-form>div { display:grid; grid-template-columns:14px 1fr auto;
  align-items:center; }` — escrita quando o composer só tinha uma linha de
  input+botão — continuava valendo por especificidade sobre `.mention-suggestions`,
  `.typing-indicator` e `.voice-recording` (todos `<div>` filhos diretos do
  form, cada um com sua própria classe de uma palavra só, então perdiam para o
  seletor composto `.retro-chat-form>div`). Isso forçava esses três avisos do
  composer (sugestão de menção, indicador de digitação, gravação de voz) para
  layout de grid de 3 colunas em vez do `display:flex` que cada um já tinha
  declarado — um bug de layout real e ativo, não só CSS morto. Removido; os
  três voltam a usar o próprio `display:flex` sem disputa de especificidade.
  Um segundo bug de contraste veio do mesmo tipo de sobreposição: em
  `.media-picker>.media-picker-tabs>button:hover` uma geração antiga do seletor
  (mais específica, antes de `.media-picker` existir como wrapper do
  `.chat-tools`) fixava `color:#fff!important` no hover, enquanto a geração
  atual só reescrevia o fundo para um tom claro — texto branco sobre fundo
  claro no hover das abas GIF/Figurinhas/Emoji. Corrigido ao consolidar (o
  hover agora define fundo e cor juntos). O seletor de mídia do chat também
  tinha uma **terceira geração completa**: uma versão pré-Giphy (`.tenor-search`/
  `.tenor-results`/`.emoji-picker-grid`, referências à extinta abordagem
  Tenor/emoji cru) sobrevivia inteira no arquivo sem nenhum consumidor em JSX
  — removida (~30 declarações mortas), junto com `.emoji-strip`/`.sticker-strip`/
  `.file-upload`/`.sticker-file` (mesma história, zero uso confirmado por
  grep). O botão "Salvar figurinha" tinha `min-height:31px` vindo de uma regra
  morta de 3 classes que vencia por especificidade sobre o `.form-primary`
  atual (`min-height:38px`) — corrigido, agora alinha com os outros controles
  do formulário de figurinha. `.chat-composer>.media-picker` (o popover de
  mídia) e `.media-picker>.media-picker-tabs>button` tinham duas gerações completas
  (uma com comentário "Definitive media picker — isolated from the legacy form
  cascade" que só empilhou uma terceira camada por cima em vez de substituir a
  anterior) — consolidadas em uma regra cada, com as propriedades estruturais
  (position, overflow, display:flex, gap) da primeira geração dobradas para
  dentro da segunda (visual/tokens). Dois pares de regras de tema escuro
  divergiam silenciosamente com valores de cor diferentes para o mesmo
  seletor (`.empty-chat`, `.chat-log time`, `.chat-day-separator`,
  `.chat-composer>.composer-label`, `.chat-terminal>footer` — uma declaração
  perto do bloco de chat e outra, com cor ligeiramente diferente, centenas de
  linhas depois perto de `.voice-dock-status`) — consolidadas com o valor que
  já vencia. Não tocado: `.chat-media`, `.sticker-picker-pane`/`.gif-picker-pane`
  (single-source, sem duplicação) e a paleta de cores em si.
- **Etapa 6 — voz.** Concluída. O mesmo padrão base+moderna das etapas
  anteriores apareceu aqui em escala maior, porque o dock de voz já tinha
  passado por várias rodadas de "Ajustes na dock" que empilharam correções em
  vez de editar a regra existente: `.voice-tree-members`/`.voice-tree-members>div`
  tinham **quatro gerações** da mesma regra (uma perto do `:root` de tokens,
  outra junto do anel de fala, outra na passada de raios `--r-*`, outra na
  passada de espaçamento) só ajustando os mesmos números (`min-height`,
  `padding`, `gap`, `grid-template-columns`, `border-radius`) de leve a cada
  vez; `.channel-list footer.voice-dock` e `.voice-dock-status` tinham o mesmo
  problema, também em quatro gerações cada. Consolidado: cada seletor agora
  tem uma única regra canônica com o valor final que já estava vencendo por
  ordem no arquivo; as gerações intermediárias, sem nada vivo, foram
  removidas. **Achado mais sério**: ao remover a regra "legada" de
  `.channel-list footer.voice-dock` (de antes de existir uma segunda geração
  para o mesmo seletor), `display:grid`/`grid-template-columns:1fr` e
  `align-content:center` — que nenhuma das gerações "modernas" jamais
  redeclarou, todas dependiam silenciosamente da legada — quase saíram do
  arquivo junto; entrariam se essa consolidação não os tivesse dobrado de
  volta para dentro da regra canônica (mesmo problema para `display:grid` e
  `align-items:center` de `.voice-dock-status`). Um bug de especificidade
  ativo, do mesmo tipo do `.retro-chat-form>div` da Etapa 5: a regra genérica
  `.voice-dock label` (de antes de o menu rápido de áudio existir, quando o
  dock ainda tinha um `<select>` de microfone cru com `<label>`) continuava
  valendo por especificidade sobre `.voice-quick-row`/`.voice-quick-device` —
  o rótulo "Dispositivo de entrada" do menu de microfone herdava
  `text-transform:uppercase` e uma cor cinza mais apagada sem nenhum motivo
  visível no JSX. `.voice-noise-panel>label` já tinha um reset defensivo
  (`text-transform:none`) para esse mesmo vazamento — evidência de que o
  problema já era conhecido informalmente, só não corrigido na origem.
  Removida a regra `.voice-dock label` (zero uso legítimo restante,
  confirmado por grep). `.own-profile-popover`/`.own-profile-banner`/
  `.own-profile-identity` (o cartão de perfil que abre no rodapé do dock)
  tinham **três gerações completas**, a última com o comentário "Layered
  self-profile card" — consolidadas em uma só, preservando também as
  propriedades de tema escuro (`color`) que só existiam na primeira geração e
  teriam sumido junto se removidas sem cuidado. Encontrado e removido código
  morto sem nenhum consumidor em JSX, confirmado por grep: `.peer-list`/
  `.peer-mic-meter`/`.voice-members-title`/`.no-voice-members` (lista de
  membros de voz pré-`.voice-tree-members`), `.voice-presence-ring` (anel de
  presença anterior ao `.voice-member-avatar` com pulso de fala atual, em
  duas gerações + tema escuro + `forced-colors`), `.mic-meter` (medidor
  antigo, hoje é `.voice-mic-test-meter`), `.presence-selector`/
  `.edit-own-profile` (seletor de status anterior ao `.presence-menu` atual)
  e `.voice-quick-profile` (linha de status on/off que não chegou a ser
  usada em nenhum JSX). Catálogo "Voz" deste arquivo atualizado para
  refletir as classes realmente em uso hoje.
- **Etapa 7 — transmissão e catálogo (Watch Together).** Concluída. Mesmo
  padrão base+moderna das etapas anteriores, aqui em **três gerações**: o
  player (`.retro-player`, `.player-controlbar` + `button`/`:hover`/`.active`/
  `svg`/`input[range]`, `.player-watermark`, `.stream-statusbar`, `.stream-spec`)
  tinha uma regra "legada" (antes do redesenho em tokens `--ink`), uma "moderna"
  de ~500 linhas depois e uma **terceira** ("`/* Compact modern player */`")
  mais ~1400 linhas depois, cada uma só reajustando os mesmos números
  (tamanho de botão, cor, blur, posição no fullscreen) sem que nenhuma
  substituísse a anterior. `.broadcast-grid`/`.broadcast-tile` tinham duas
  gerações mais uma terceira reduzida a uma única propriedade redundante
  (`border-radius`, já idêntica à da segunda geração). Consolidado: cada
  seletor agora tem uma única regra canônica com o valor que já vencia por
  ordem no arquivo; as gerações intermediárias foram removidas, preservando
  pixel a pixel a aparência atual. **Achado mais sério**: `.broadcast-title-actions
  button:hover { background:#fffaf0; }` — escrito quando o botão "Abrir/Ocultar
  chat" ainda usava a paleta clara — nunca foi atualizado quando o botão em
  repouso passou a ser escuro (`#35372f`/`#e4e0d7`); o resultado era um flash
  de fundo quase branco ao passar o mouse sobre um botão dentro do player
  escuro. Corrigido para um hover coerente com a paleta escura
  (`border-color:#74776c;background:#44463e;color:#fff`), no mesmo padrão já
  usado por `.chat-toolbar-actions button:hover`. Um segundo bug, de paridade
  de tema: `.share-modal-body .share-options` zera borda/fundo do grid de
  opções do modal de transmissão (pra ficar "sem caixa" dentro do modal), mas
  a regra de tema escuro `.community-shell[data-theme="dark"] .share-options
  {border-color;background}` tinha especificidade maior (3 classes/atributo
  contra 2) e vencia mesmo assim — só no tema escuro, o grid de "Qualidade e
  áudio" reaparecia com uma caixa marrom por trás, quebrando a paridade
  clara/escura. Corrigido com um reset específico
  `[data-theme="dark"] .share-modal-body .share-options`. Também encontrado e
  removido, confirmado por grep sem nenhum consumidor em JSX: `.share-source`
  (cartão "compartilhando X" de antes do `.screen-share-dialog` atual, em três
  lugares — regra base, tema escuro e a lista de botões com hover/active em
  lote) e `.stop-button` (botão "Parar" antigo, hoje substituído por
  `.share-cancel`/`.share-start`; usava `!important` em toda propriedade,
  removido junto). `.old-camera` (ícone de "sem sinal"/"player indisponível")
  modernizado de quadrado cinza com anel duro pra círculo com o mesmo
  gradiente e tom mineral já usado em `.catalog-image-placeholder`, consistente
  com o resto da UI em vez de um cinza isolado. Adicionado `:focus-visible`
  (que não existia em nenhuma geração anterior) a `.player-controlbar button`,
  `.broadcast-tile`, `.broadcast-title-actions button` e aos itens principais
  do modal de catálogo (`.sync-source-tabs>button`, `.youtube-search-tile`,
  `.catalog-episode-main`, `.catalog-backup`, `.catalog-back-button`,
  `.catalog-primary-play`), no mesmo `--mineral-bright` usado em todo o app.
  `.retro-video`/`.youtube-sync-player` ganharam uma transição de opacidade
  (140-180ms) na troca entre vídeo local/remoto/YouTube, que antes era um
  corte seco. **Não tocado** (já estava consolidado, sem duplicação, numa
  única geração): o próprio modal `.sync-player-dialog`/catálogo FilmesJr/
  busca do YouTube — só ganhou os `:focus-visible` citados acima — e o modal
  de captura de tela (`.screen-share-dialog`/`.capture-*`), que já tinha
  passado pela Passada 3.
- **Etapa 8 — unificação de modais, popovers e toasts.** Concluída. Auditoria
  cruzada de todo `.retro-modal`/popover/toast do app, incluindo os que
  nenhuma etapa anterior tinha tocado de propósito (criar servidor/canal,
  configurações pessoais/de servidor, exclusão, convite de servidor, ligação
  recebida). **Achado mais sério, maior que o das etapas 3-7**: o próprio
  `.retro-modal` — a estrutura usada por 100% dos modais do app — dependia
  silenciosamente de uma regra "legada" com quase 80 linhas de sobrevida
  (`app/globals.css`, começo do arquivo, de antes da existência da "Concord
  interface system"), nunca visitada pelas etapas anteriores porque cada uma
  delas só seguiu a própria classe-alvo até a primeira ocorrência. Essa regra
  fornecia, sem que a versão "moderna" (centenas de linhas depois) soubesse:
  `position:fixed`/`inset:0`/`display:grid`/`place-items:center` do próprio
  `.retro-modal`; `width:min(390px,100%)` de `.retro-modal>section` (o
  tamanho padrão de todo modal sem classe de largura própria — votação,
  criar servidor/sala, exclusão, convite); `border:0`/`background:none` dos
  botões do `.window-title`; `text-align:center` de `.modal-body`;
  `display:grid` de `.classic-dialog` (sem isso, o formulário de
  criar servidor/sala/URL do Watch Together perderia o empilhamento vertical
  inteiro); `max-height`/`display:grid`/`overflow:auto` de `.settings-dialog`
  e `display:grid`/`grid-template-columns:1fr 1fr` do próprio `<fieldset>`
  (sem isso as configurações pessoais e de servidor perderiam o scroll e a
  grade de duas colunas); `display:grid`/`place-items:center` de
  `.delete-symbol` e `display:flex`/`justify-content:center` de
  `.delete-actions`; e a modal de ligação recebida inteira — `.incoming-call`
  (`padding`/`display:grid`/`place-items:center`/`text-align:center`),
  `.incoming-avatar` (tamanho, centralização, cor) e `.incoming-call button`
  (tamanho, borda, cor, peso da fonte) dependiam quase 100% dessa regra
  legada. Todas essas propriedades foram dobradas para dentro da regra
  canônica correspondente; a regra legada foi removida (preservando o que já
  era single-source, como `.pause-symbol`/`.vote-meter`/`.invite-preview-*`/
  `.voice-invite-*`, que já estavam corretos e não tinham segunda geração).
  **Dois bugs visuais ativos** do mesmo tipo do `.pause-symbol` batido por
  engano numa passada de raio genérica: `.incoming-avatar` (avatar de
  iniciais da ligação recebida) e `.pause-symbol` (símbolo Ⅱ da votação)
  tinham `border-radius:50%` explícito na própria regra — pensados como
  círculo, como todo avatar do app — mas uma passada posterior de
  unificação de raio (`.delete-symbol, .share-modal-icon, .incoming-avatar {
  border-radius: var(--r-sm) }` / `.pause-symbol { border-radius: var(--r-sm)
  }`) os arrastou por engano para um quadrado arredondado de 12px junto com
  ícones que nunca foram círculo. Corrigido: os dois voltam a ser círculo
  perfeito, coerente com `.profile-avatar`. Consolidado também o mesmo padrão
  "padding/gap acrescentado 2-3 vezes sem nunca substituir o anterior" em
  `.classic-dialog`, `.settings-dialog`, `.social-dialog`, `.settings-checks`,
  `.settings-help`, `.media-isolation-note` e `.retro-toast` (cada um tinha
  de 2 a 3 declarações não-adjacentes para o mesmo seletor). `.danger-button`
  usava `!important` em toda propriedade sem nenhuma regra concorrente que
  justificasse — removido, confirmado que a cor vermelha continua vencendo
  normalmente por especificidade. **Mapa de camadas** (`--layer-*`): achados e
  removidos 5 `z-index` mágicos soltos que não vinham do mapa e que já
  estavam mortos (uma regra posterior no mesmo arquivo já reescrevia o
  z-index a partir de `--layer-*`, tornando o número solto só ruído/risco de
  confusão futura) — `.retro-toast` (`z-index:70`), `.notification-panel`
  (`z-index:95`), `.mention-suggestions` (`z-index:35`), `.incoming-call-modal`
  (`z-index:90`) e `.community-content .retro-header` dentro do breakpoint de
  720px (`z-index:10`); e um `z-index` duplicado sem token
  (`.presence-menu` tinha `z-index:3` numa regra e `z-index:1` na regra
  canônica do mapa de camadas, a segunda sempre vencendo — a primeira virou
  morta e foi removida). Fora isso, o mapa já estava correto e é a única
  fonte de verdade: nenhum outro `z-index` solto encontrado fora dele.
  **Popovers** (`.notification-panel`, `.own-profile-popover`,
  `.profile-card-popover`, `.message-reaction-picker`, `.member-context-menu`,
  `.friend-more-menu`, `.voice-quick-menu`, `.connection-stats-popover`) já
  compartilhavam raio/sombra/comportamento de fechar-ao-clicar-fora desde as
  etapas 3-6 — confirmado, sem regressão. **Fechamento por Esc, que não
  existia em nenhum modal nem popover do app** (só clique no × e no
  backdrop), foi adicionado: `app/overlay-utils.ts` ganhou o hook
  `useEscapeClose(active, onClose)`, aplicado a todo modal não-destrutivo
  (criar servidor/sala, configurações pessoais/de servidor, adicionar amigo,
  membros, convite de servidor, votação, transmissão, Watch Together) — e
  **deliberadamente não** à confirmação de exclusão (`deleteTarget`) nem à
  ligação recebida (`privateCall` tocando), porque fechar essa segunda
  equivale a recusar a ligação, uma ação com efeito real, não um cancelamento
  neutro. Os efeitos que já fechavam popover ao clicar fora
  (`workspace-client.tsx` e `room-client.tsx`) ganharam o mesmo Esc dentro do
  mesmo `useEffect`, fechando todos os popovers abertos de uma vez — mesmo
  padrão de "um efeito, várias condições" já usado no clique fora, sem
  introduzir um segundo mecanismo paralelo.
- **Etapa 9 — responsividade, tema final e revisão geral.** Concluída (com
  ressalva de inspeção visual — ver "Modernização 2026 concluída" no fim
  desta seção). Segunda revisão fim a fim de `app/globals.css`, feita por
  leitura completa do arquivo (3419 linhas) e análise de cascata, não
  incremental. Achados:
  - **Breakpoint 1050px morto para a sidebar de canais**: `@media(max-width:1050px){.community-layout{grid-template-columns:205px minmax(0,1fr)}}`
    (regra antiga, de antes da passada "Unified form language") nunca mais
    tinha efeito nenhum, porque uma regra posterior no arquivo,
    `@media(max-width:1120px){.community-layout{grid-template-columns:236px minmax(0,1fr)}}`,
    também cobre toda largura ≤1050px e vence por ordem de declaração (mesma
    especificidade, mesmo seletor, mesma propriedade). Ou seja, o breakpoint
    "1050px" documentado neste arquivo para encolher a sidebar nunca foi o que
    realmente rodava — quem sempre venceu foi o de 1120px. Removida a regra de
    1050px (100% morta, confirmado propriedade a propriedade); a seção
    "Responsivo" abaixo foi corrigida para citar 1120px. `1050px` continua
    vivo só para `.friends-hub` (tela "Amigos"), que é um breakpoint
    independente e correto.
  - **Mesmo padrão dentro do breakpoint de 720px**: a passada "Viewport-safe
    chat, media dock and theme" (mais recente) redeclarou `.community-shell`,
    `.community-layout`, `.channel-list` e `.community-content` dentro de um
    **novo** bloco `@media(max-width:720px)`, sem remover as declarações
    equivalentes do bloco `@media(max-width:720px)` mais antigo (do início do
    arquivo, anterior à existência da "Concord interface system") — o mesmo
    padrão "legada + moderna" das Etapas 3-8, só que desta vez dentro de
    `@media`, por isso não apareceu nas buscas por classe das etapas
    anteriores. Resultado prático: `.community-shell{height:auto;overflow:visible;display:block}`
    e `.community-layout{display:block}` do bloco antigo estavam
    completamente mortos (as 4 propriedades e a única propriedade,
    respectivamente, já vinham sempre do bloco novo — `height:100dvh`,
    `overflow:hidden`, `display:flex`/`grid`); `.channel-list{min-height:245px}`
    e `.community-content{overflow:visible}` também mortos pela mesma razão;
    `.community-account{min-height:38px}` morto por uma terceira geração,
    o breakpoint de 760px (`min-height:56px`), que também vence por ordem.
    Removidas todas essas declarações mortas; o que sobrou de cada regra
    (propriedades que ninguém mais redeclara, como `padding-bottom:0` do
    `.channel-list` ou `height:auto`/`gap`/`flex-wrap` do `.community-account`)
    foi mantido. Zero mudança de aparência — cada remoção foi verificada
    propriedade a propriedade contra a regra que já vencia.
  - **Mesmo padrão fora de `@media`, no composer**: `.chat-composer>.composer-row`
    tinha **três gerações** de `grid-template-columns` (3 colunas, de quando
    o composer só tinha input+botão; 4 colunas, do comentário "Definitive
    media picker"; 5 colunas, da adição do botão de gravação de voz) — só a
    de 5 colunas bate com os 5 filhos reais do `<div className="composer-row">`
    hoje (anexo, alternar picker, gravar voz, input, enviar), confirmado em
    `room-client.tsx`. As duas gerações antigas nunca tiveram efeito e foram
    removidas (junto com o equivalente em `@media(max-width:680px)`, que
    também tinha 3 gerações da mesma coisa — 3, 4 e 5 colunas — pelo mesmo
    motivo).
  - **Paridade de tema**: `.composer-reply>svg` (o ícone da barra "Respondendo
    a…" no composer) usava `color:#68806e` fixo — o valor **literal** de
    `--mineral` no tema claro — em vez de `var(--mineral)`, e não tinha
    nenhuma declaração de tema escuro correspondente em lugar nenhum do
    arquivo (confirmado por grep). Era o único elemento verde do composer sem
    paridade de tema: a borda do mesmo card já trocava para `#78927e` no
    escuro via override explícito, só o ícone ficava preso na cor clara.
    Corrigido para `var(--mineral)`, que já resolve sozinho nos dois temas
    sem precisar de uma regra `[data-theme="dark"]` nova.
  - **Catálogo desatualizado**: `.retro-grid`, listado na tabela "Estrutura"
    deste arquivo, não existe em `app/globals.css` nem em nenhum `.tsx` — não
    é código morto recente, é uma linha de documentação que já estava errada
    antes desta etapa (o grid de conteúdo+chat durante transmissão hoje é
    `.chat-first-content.has-broadcast.broadcast-chat-open`). Removida a
    linha da tabela.
  - **Sanidade geral**: chaves balanceadas (1782 pares após a limpeza, contra
    1789 antes — as 7 regras removidas acima), zero seletor vazio, nenhum
    comentário órfão encontrado (o comentário "Definitive media picker —
    isolated from the legacy form cascade" continua correto: ele descreve o
    bloco de regras que vem logo depois dele, que segue vivo — só a regra de
    `grid-template-columns` que ficou colada embaixo dele é que estava morta
    e foi removida sem tirar o comentário).
  - **Não encontrado** (verificado e descartado como falso positivo): cores
    hard-coded que deveriam ser `var(--mineral-grad)`/`var(--mineral-grad-hover)`
    em botões primários (`.account-primary`, `.friends-hub-add`,
    `.share-start`, `.capture-pill.active`...) — são intencionalmente iguais
    nos dois temas (cor de marca/ação primária, não de superfície), padrão já
    estabelecido em várias etapas anteriores, não um esquecimento; `.retro-toast`
    e `.online-dot`/`.green-dot` sem variante de tema escuro — também
    intencionais (toast é um "OSD" sempre escuro, como `.sync-player-dialog`;
    os indicadores de status já são saturados o bastante para ler nos dois
    fundos); `.profile-avatar`/`.channel-server-title` com `#68806e` fixo como
    *fallback* de `--profile-accent`/`--server-accent` — é a cor de identidade
    default de quem não escolheu uma própria, não uma superfície de tema,
    correto ficar fixa.
  - **Não verificado nesta etapa** (nenhum agente desta rodada teve navegador
    disponível): inspeção visual real em claro/escuro, WebView2, e os estados
    listados no checklist de cada etapa anterior. Ver "Modernização 2026
    concluída" no fim desta seção.
- **Etapa 10 — a responsividade da Etapa 9 não funcionava de verdade em
  celular real.** A Etapa 9 só leu/comparou `@media`, sem simular o resultado
  em cascata das propriedades — por isso não pegou dois bugs sérios que
  quebravam o app inteiro em qualquer viewport ≤760px (ou seja, todo celular
  em retrato):
  - **`.community-layout` virava `display:block` a ≤760px**, mas nada dava a
    `.channel-list` e a `.community-content` uma altura compartilhada — cada
    uma calculava `height:100%` contra o pai inteiro, então `.community-content`
    (chat + composer + dock de voz) se estendia além da viewport e ficava
    cortada pelo `overflow:hidden` do `.community-shell`. Na prática, em
    qualquer celular, dava pra ver o topo do chat mas o composer e boa parte
    das mensagens ficavam inacessíveis, sem nenhum scroll que alcançasse eles
    — violação direta da regra de governança "o composer nunca pode exigir
    scroll da página". Existia inclusive uma segunda tentativa de correção já
    escrita (`@media(max-width:720px){.community-layout{display:grid;
    grid-template-rows:minmax(190px,38%) minmax(0,1fr)}...}`, seção "Viewport-
    safe chat, media dock and theme"), mas faltava justamente
    `grid-template-columns:1fr` — sem isso o grid de 2 colunas herdado
    (`var(--channel-list-width)`) continuava valendo, os dois itens ficavam
    lado a lado numa única linha de 38% da altura e a segunda linha do grid
    sobrava vazia. Corrigido consolidando as duas tentativas: o breakpoint
    passou a ser 760px (fechando a faixa 721-760px que não batia com nenhum
    dos dois blocos antigos) e ganhou o `grid-template-columns:1fr` que faltava.
    A "Responsivo" abaixo já cita 760px como o breakpoint que empilha
    sidebar/chat — a lista de breakpoints principais em si não mudou, só a
    implementação por trás dela passou a funcionar.
  - **`.chat-first-content{min-height:660px}`** (760px) e
    **`.private-workspace{height:auto;min-height:700px}`** (720px, chat de DM)
    eram sobras de uma versão anterior, mais antiga, do layout mobile
    (empilhar tudo e deixar a página inteira rolar) — incompatíveis com o
    shell atual de altura fixa (`100dvh`+`overflow:hidden`). Removidas.
  - **`.retro-modal>section`** (a estrutura-base de todo modal simples —
    votação, criar sala/servidor, exclusão, convite) não tinha `max-height`
    nem scroll interno. Em paisagem de celular pequeno ou com teclado virtual
    aberto, um formulário maior que a tela ficava cortado sem scroll.
    Corrigido na regra canônica (`max-height:100%;overflow:hidden auto`).
  - **`.settings-modal`** (configurações pessoais/de servidor) não tinha
    nenhum tratamento mobile: o rail de navegação fixo de 176px, dentro de um
    modal de `min(85vw,1280px)`, sobrava sozinho em telas de celular (85vw de
    360px = 306px, deixando ~100px pro conteúdo). Ganhou um bloco
    `@media(max-width:700px)` que vira o rail numa aba horizontal rolável no
    topo, com o formulário abaixo ocupando a largura toda.
  - **Campos de formulário disparavam zoom automático no Safari iOS** — o app
    usa 11-14px nos campos (correto no desktop, mesma densidade do resto da
    UI), mas o iOS aplica zoom em qualquer campo focado com
    `font-size` computado menor que 16px. Um único bloco em
    `@media(max-width:600px)` sobe `input`/`select`/`textarea` para 16px sem
    tocar a densidade em telas maiores.
  - Bônus pequeno: `.modal-close` (o × de fechar modal) foi de 30px para 36px
    só a ≤600px — ainda dentro da governança de alvos de toque, sem mudar o
    tamanho em desktop.
  - **Inspeção visual real feita nesta etapa** (extensão Claude no Chrome, via
    harness estático servindo o `globals.css` real dentro de `<iframe>`s de
    largura fixa — 320/360/375/390/414px — o que simula o `@media` corretamente
    sem depender de redimensionar a janela do SO, que não afetava o viewport de
    renderização neste ambiente): confirmado visualmente que sidebar, chat e
    composer dividem a altura corretamente e o composer fica sempre alcançável
    sem scroll de página nas larguras testadas. Achado um **terceiro bug do
    mesmo tipo "legada antes da moderna"**, este só visível em navegador: o
    override `@media(max-width:560px){.settings-dialog fieldset{grid-template-
    columns:1fr}.settings-checks{grid-column:1}}`, perto do topo do arquivo,
    nunca teve efeito algum, porque as versões incondicionais dessas duas
    regras (`.settings-dialog fieldset{grid-template-columns:1fr 1fr}` e
    `.settings-checks{grid-column:1/-1}`) vêm **depois** no arquivo com a mesma
    especificidade — e em empate de especificidade quem vence é a ordem de
    declaração, não a presença de `@media`. Resultado real: o formulário de
    configurações em celular continuava em grade de 2 colunas dentro do modal
    já estreitado pela correção do rail (linha acima), cortando campos como
    "Usuário" e "Cor de destaque" para fora da tela sem nenhum scroll
    horizontal utilizável — confirmado por captura de tela em 375px antes da
    correção. Movidos os dois overrides para depois das regras que precisavam
    sobrepor; confirmado corrigido pela mesma captura de tela. **Ainda não
    verificado**: tema escuro lado a lado (a correção é estrutural, não toca
    cor, mas não foi comparada pixel a pixel no escuro), paisagem de celular,
    teclado virtual real e WebView2 — só o navegador desktop Chrome foi usado.

- **Etapa 11 — workspace móvel de painel único (≤760px).** Concluída no código
  e inspecionada no navegador em 390×844, nos temas claro e escuro, sem alterar
  o workspace desktop (>760px):
  - **Hambúrguer que abre `.channel-list` como drawer.** Antes desta etapa, o
    breakpoint de 760px (Etapa 10) dava à sidebar de canais uma fatia fixa
    (`minmax(190px,38%)`) sempre visível, sobrando `62%` pro chat. Agora, só a
    ≤760px, `.community-layout` volta a ter uma única linha de grid
    (`grid-template-rows:minmax(0,1fr)`) e `.channel-list{display:none}` por
    padrão — o chat nasce em altura cheia. Um botão novo,
    `.channel-drawer-toggle` alterna `faBars`/`faXmark` e tem nome acessível.
    Logo, menu e ações da conta ocupam a primeira linha; Servidores/Amigos
    preservam a faixa larga de 42px logo abaixo, em vez de serem comprimidos
    entre os ícones. Ao tocar, `.channel-list` ganha `.drawer-open` e desliza da esquerda
    com largura `min(86vw,328px)`; o restante fica sob
    `.mobile-workspace-scrim`, que fecha o painel ao toque. A sidebar fica no
    DOM para animar, mas fechada usa `visibility:hidden` e
    `translateX(-104%)`, sem disputar largura ou altura com o chat.
    Fecha ao selecionar sala de texto/voz ou conversa (`selectText`,
    `selectVoiceChat`, `enterVoice`, clique numa linha de DM), ao tocar o
    hambúrguer de novo, ao clicar fora e por Esc — as duas últimas via o mesmo
    `useEffect` "um efeito, várias condições" que já fecha
    `serverMenuOpen`/`notificationsOpen`/etc. desde a Etapa 8, só com
    `channelDrawerOpen` somado à lista de condições e ao `target.closest(...)`;
    nenhum mecanismo paralelo novo. Estado (`channelDrawerOpen`) vive em
    `workspace-client.tsx`, não em `room-client.tsx` — é puramente de layout de
    sidebar, sem relação com WebRTC/malha.
  - **Membros como drawer direito.** O rail de membros deixa de reduzir o chat
    no celular: abre sobre ele pela direita (`min(88vw,350px)`), usando o mesmo
    scrim e mantendo botão de fechar e rolagem próprios.
  - **Acabamento móvel específico.** A faixa Servidores/Amigos continua larga,
    mas sem o bloco elevado do estado ativo: usa fundo contínuo e sublinhado
    curto central. A primeira linha agrupa menu, marca Concord e ações com
    botões planos. Mensagens deixam de parecer balões empilhados e viram linhas
    contínuas (menção ainda preserva faixa de destaque); anexo, campo, mídia e
    gravação passam a compartilhar uma única cápsula de composição. Esses
    overrides existem só dentro de `max-width:760px` e têm equivalentes claros
    e escuros.
  - **Paridade visual do chat entre desktop e mobile.** O acabamento aprovado
    no celular também é o padrão do desktop: mensagens são linhas contínuas,
    sem cartões coloridos por remetente, enquanto menções e mensagens em foco
    preservam seus destaques semânticos. Anexo, texto, mídia e gravação vivem
    numa única dock arredondada; os ícones ficam transparentes em repouso e só
    recebem realce mineral discreto em hover/estado aberto. Os breakpoints
    alteram apenas dimensões e densidade, não recriam outra linguagem visual.
  - **Barra compacta de status de voz grudada acima do composer.** Como a
    sidebar (e o dock de voz dentro dela) agora fica escondida por padrão no
    mobile, quem está numa chamada perdia o único indicador de "voz conectada"
    que existia. Em vez de duplicar o dock inteiro (mic/câmera/tela/filme) dentro
    do chat, a barra reaproveita literalmente as classes do dock —
    `.voice-status-bar`/`.voice-status-icon`/`.voice-status-copy`/`.voice-status-hangup`
    — só que renderizada como um novo elemento dentro de `room-client.tsx`,
    logo antes de `<form className="retro-chat-form chat-composer">` (mesmo
    pai flex-column `.primary-chat`, então ela ocupa a própria linha do flex
    sem exigir position tricks; `.primary-chat>.mobile-voice-status` foi somada
    à lista `flex:none` que já cobria `.chat-composer`/`.window-title`/`footer`
    pelo mesmo motivo que eles). Uma classe modificadora,
    `.mobile-voice-status` (`display:none` fora de ≤760px), controla a
    visibilidade; `.voice-status-icon` ganhou o seletor
    `.mobile-voice-status .voice-status-icon` ao lado do `.voice-dock
    .voice-status-icon` já existente (extensão de seletor, não duplicação de
    declaração — mesmo padrão pedido pela governança). `RoomClient` ganhou três
    props novas e opcionais (`mobileVoiceLabel`, `mobileVoiceHangupTitle`,
    `onMobileVoiceHangup`) — a visibilidade em si já vem de graça da prop
    `activeVoiceChannelId` que já existia e já é escopada por instância (a
    instância de servidor zera quando a chamada ativa é privada; a instância de
    chamada privada zera quando não é), então não foi preciso nenhuma prop
    booleana nova. `workspace-client.tsx` resolve o rótulo final antes de
    passar (`${activeVoiceServerName} / ${activeVoiceLabel}` para a instância
    de servidor, só `activeVoiceLabel` para a de chamada privada) e passa
    `leaveVoice`/`endPrivateCall` como `onMobileVoiceHangup` — prop drilling
    comum, sem Context, no mesmo padrão de `voiceSettings`/`memberVolumes` que
    já cruzam esse limite de componente.
  - **Não tocado de propósito**: comportamento em desktop (>760px) — o
    hambúrguer é `display:none` fora do breakpoint, `.channel-list` continua
    sempre visível como grid item normal (a regra `display:none` só existe
    dentro do `@media(max-width:760px)`), e `.voice-status-bar` original dentro
    de `.channel-list footer.voice-dock` continua exatamente igual.
  - **Verificado**: build de produção, viewport 390×844 em claro/escuro, drawer
    esquerdo, scrim, drawer de membros, Amigos, formulário em bottom sheet e
    ausência de overflow horizontal; o desktop também foi conferido em
    1440×900. O teste estrutural cobre o cabeçalho compacto, ambos os drawers,
    fechamento por seleção/scrim e a barra móvel de voz.

- **Etapa 12 — escala tátil e player realmente móvel.** O breakpoint canônico
  de 760px deixou de apenas reorganizar painéis e passou a controlar a densidade
  de uso: ações recorrentes têm alvos de 40–48px; o topo usa ações de 46px,
  ícones de 16–17px e uma faixa Servidores/Amigos de 54px com texto de 14px.
  Mensagens usam corpo de 15px,
  campos do compositor permanecem em 16px e canais, participantes, amigos e
  status de voz receberam altura e tipografia legíveis em telefone físico. O
  player não comprime mais a barra horizontal do desktop: transporte/timeline e
  volume/PiP/tela cheia ocupam duas linhas, com sliders flexíveis, controles de
  42px e voto de pausa em linha própria quando presente. O painel de episódios
  ocupa a largura completa no celular, a marca d'água sai da região dos
  controles e toasts de mídia ficam acima da barra. O modal do catálogo segue a
  mesma escala (abas, busca, metadados, temporadas e episódios), sem alterar o
  desktop. Verificado no app real em 390×844, incluindo chat, drawer, catálogo e
  player sincronizado.

**Modernização 2026 concluída.** As etapas listadas acima estão concluídas
no código (`app/globals.css`, componentes React e CSP). **A inspeção visual
do workspace móvel foi feita em Chrome, claro e escuro; a revisão integral de
todos os estados e o WebView2 do app desktop ainda não foi feita por
nenhuma sessão desta rodada** — todo o trabalho foi validado por leitura de
código, grep cruzado, análise de cascata CSS e `npm run lint`/`npm test`,
nunca por renderização real, porque nenhum agente teve acesso a navegador.
Isso não é opcional: a "Governança visual permanente" logo abaixo exige
explicitamente inspeção visual antes de considerar uma mudança de UI
concluída. Antes de declarar a Modernização 2026 pronta para uso, um humano
(ou uma sessão com navegador real, ex.: extensão Claude no Chrome) precisa
percorrer o checklist de estados de cada etapa acima em pelo menos: login/
cadastro, sidebar de canais e voz, chat com composer aberto, transmissão de
tela com chat aberto ao lado, catálogo Watch Together, tela "Amigos", todos
os modais/popovers/toasts, nos temas claro e escuro, nos breakpoints 1120/
900/720/600px, e no WebView2 do Windows.

**O que ainda não foi feito** (fora do escopo de uma passada de CSS): avatar
por mensagem no chat (hoje só mostra nome + horário; adicionar avatar exige
o backend passar `avatarUrl`/`accentColor` junto de cada mensagem, que hoje
não trafega — é mudança de contrato de API, não só de CSS). Se for pedido,
avaliar como tarefa própria, tocando `Models.cs`/`Database.Communities.cs`/
`Database.Direct.cs` e os dois lados do frontend.

## Regra número 1

**Tailwind está instalado mas praticamente não é usado.** O JSX usa **classes
semânticas** definidas em [`app/globals.css`](../../app/globals.css).

- ❌ `<div className="flex items-center gap-2 rounded-lg bg-white p-4 shadow">`
- ✅ `<div className="control-step">` (e a regra correspondente no CSS)

Antes de criar classe nova, procure uma existente que sirva. Se precisar criar,
adicione ao `globals.css` **no mesmo estilo compacto** (várias declarações por
linha, agrupadas por componente) e **na seção do componente correspondente**.

## Tokens

```css
--page:#cbc7bc   /* fundo da página        */
--paper:#f4f1e8  /* papel do shell         */
--box:#fffdf7    /* caixa clara            */
--border:#999489
--dark:#45423d
--brown:#584b3c
--green:#3f6546  /* ação primária          */
--link:#365b7a   /* links e botões de texto*/
--muted:#726e66
--danger:#8a302b
```

Tipografia: corpo `13px Arial/Helvetica` (áreas modernas usam `--font-interface`/
`--font-display`); títulos e marca em `Georgia, serif`; campos técnicos (SDP,
tokens) em `"Courier New", monospace`.
Existe um alternador de tema claro/escuro (`data-theme` em `.community-shell`,
persistido em `localStorage concord-theme`). **Não é dark mode do sistema
operacional, é uma escolha do usuário dentro do app** — regras `.community-shell[data-theme="dark"] ...`
espalhadas pelo `globals.css` cobrem essa variação. Continue tratando as duas
variantes (claro e escuro) como a mesma identidade, sem inventar paleta nova
para nenhuma delas.

## Catálogo de componentes

### Estrutura
| Classe | Uso |
|---|---|
| `.retro-shell` | Casca de 1060 px centralizada com bordas laterais e sombra |
| `.retro-header` / `.chat-toolbar` | Barra superior escura de 66 px com `.retro-brand` e `.protocol-line` |
| `.community-shell` / `.community-layout` | Casca da comunidade, grid `230px / 1fr` |
| `.community-account` | Faixa de conta de 58 px no topo |
| `.window-title` | **Barra de título de janela** — o motivo visual mais reutilizado |

### Navegação
`.channel-list`, `.channel-server-title`, `.server-switcher`, `.channel-heading`,
`.voice-tree-item`, `.voice-tree-members`, `.voice-dock`, `.online-dot`, `.no-server`.

O seletor global de servidores usa `.server-inbox-trigger` na topbar e o
popover `.server-inbox-panel`, com linhas `.server-inbox-item`: avatar quadrado,
nome, atividade recente e badge de pendência. Ele fecha ao selecionar, clicar
fora ou pressionar Escape; não recrie uma segunda lista permanente na sidebar.

Sala ativa recebe `.active`; sala de voz em que você está recebe também `.joined`.

Só ≤760px: `.channel-drawer-toggle` (hambúrguer no cabeçalho, abre/fecha
`.channel-list` como overlay) e `.channel-list.drawer-open` (a própria sidebar
virando drawer — ver Etapa 11 abaixo). Sem efeito nenhum em desktop.

### Transmissão
`.broadcast-panel`, `.retro-player`, `.retro-video` (+`.active`), `.stream-spec`,
`.ascii-empty`, `.old-camera`, `.share-options`, `.player-controlbar` (+
`.auto-hide`), `.broadcast-grid`/`.broadcast-tile`, `.broadcast-title-actions`.
`.share-source` e `.stop-button` existiam no catálogo mas não tinham nenhum
consumidor em JSX — removidos do CSS (ver Etapa 7 abaixo), não recrie sem uso real.

### Watch Together / catálogo
Modal `.retro-modal>.sync-player-dialog` (herda `.share-dialog`): `.sync-source-tabs`,
`.filmesjr-search`, `.catalog-search-box`/`.catalog-search-results`/`.catalog-search-tile`,
`.catalog-title-details` (+ `.catalog-detail-hero`, `.catalog-episode-row`,
`.catalog-primary-play`), `.youtube-search-box`/`.youtube-search-tile`,
`.sync-source-pane`/`.sync-url-form`, `.sync-follower-reload`. Essa superfície é
deliberadamente sempre escura (como o player), igual `.retro-header`/`.chat-toolbar`
já são — não precisa variante clara.

### Chat
`.chat-terminal` / `.primary-chat`, `.chat-log`, `.empty-chat`, `.retro-chat-form`.
Mensagem própria = `<article className="mine">`, alheia = `"theirs"`.

### Voz
`.voice-tree-members`, `.voice-member-avatar` (anel de fala pulsante via
`@keyframes voice-talking-pulse` quando `.talking`), `.deafened-indicator`,
`.voice-dock` / `.voice-status-bar` / `.voice-dock-controls` (+
`.join-quick-controls`) / `.voice-dock-identity` / `.voice-dock-shortcuts`,
`.voice-quick-menu` (+ `.voice-quick-row`, `.voice-noise-panel`,
`.voice-mic-test` com `.voice-mic-test-meter` como medidor de microfone),
`.connection-stats-popover` com `.connection-quality`
(+ `.waiting|.connecting|.connected|.failed|.offline`).
`.mobile-voice-status` — variante de `.voice-status-bar` só ≤760px, dentro de
`room-client.tsx`/`.primary-chat`, logo acima do composer (ver Etapa 11).

### Conta
`.account-page`, `.account-card`, `.account-body`, `.account-form`,
`.account-primary`, `.account-switch`, `.account-bar`, `.form-error`,
`.admin-panel`, `.approval-row`.

### Sobreposições
`.retro-modal` (grid centralizado sobre fundo escurecido com blur, cantos
`14px`), `.classic-dialog`, `.settings-dialog`, `.social-dialog`,
`.share-dialog`, `.pairing-dialog`, `.modal-body`, `.pause-symbol`,
`.vote-meter`, `.retro-toast`.

## Padrões de composição

**Modal** — sempre esta forma, com o **× no canto para fechar** (nunca texto
"Fechar" — todo `.window-title` de modal usa `.modal-close` + `faXmark`):
```jsx
<div className="retro-modal">
  <section>
    <div className="window-title"><span>Título</span><button type="button" className="modal-close" onClick={close} aria-label="Fechar" title="Fechar"><FontAwesomeIcon icon={faXmark} /></button></div>
    <div className="modal-body">…</div>   {/* ou <form className="classic-dialog"> */}
  </section>
</div>
```

**Botões** — três níveis:
- primário/confirmação: `className="account-primary"` (verde, relevo)
- secundário: `.plain-button` ou botão dentro de `.chat-toolbar-actions` (cinza)
- destrutivo/parar: `className="stop-button"` (vermelho)
- link: botão sem borda com `color:var(--link)` e sublinhado

**Aviso efêmero** — `{notice && <div className="retro-toast">{notice}</div>}`, com o
`useEffect` de 4200 ms que já existe.

## Responsivo

Breakpoints em uso: **1120px** (encolhe a sidebar de canais para 236px — ver
nota da Etapa 9 abaixo, corrige a referência antiga a "1050px" para esse
efeito), **900px** (remove casca, chat vira bloco), **760px** (`.community-layout`
vira grid de 1 linha só, com `.channel-list` escondida por padrão e o chat em
altura cheia — ver Etapa 10 para a base do shell em altura fixa no celular e
Etapa 11 para o drawer: `.channel-drawer-toggle` no cabeçalho abre a sidebar
como overlay por cima do chat, sem dividir a altura permanentemente como antes;
o rail de membros vira drawer direito e Servidores/Amigos permanecem numa faixa
própria abaixo das ações da conta;
**720px** continua vivo por baixo dele para refinamentos secundários de player
e transmissão), **600px** (compacta header e player,
sobe `input`/`select`/`textarea` para 16px contra zoom automático do iOS).
`1050px` continua existindo como breakpoint próprio da tela "Amigos"
(`.friends-hub`, esconde a coluna "Ativo agora"), só não é mais o breakpoint
que encolhe a sidebar de canais. Além desses, o app tem breakpoints pontuais
de componente (560/680/700/760px) para modais, composer e settings — não
duplique o efeito de um breakpoint principal num desses sem necessidade.
Há um bloco `prefers-reduced-motion: reduce` que zera transições — respeite-o.

## Checklist para UI nova

- [ ] Reusei classes existentes antes de criar novas?
- [ ] Se criei classe, ela entrou no `globals.css` na seção certa e no estilo compacto?
- [ ] Nenhuma classe utilitária Tailwind vazou para o JSX?
- [ ] Textos em pt-BR?
- [ ] Funciona a 720px e a 600px?
- [ ] `<label htmlFor>` em todo campo, `aria-label` em mídia, `title` em botão desabilitado?
- [ ] Nenhuma cor hard-coded que deveria ser token?

## Governança visual permanente

### Catálogo e player de mídia

O catálogo é a única superfície deliberadamente cinematográfica do Concord:
usa grafite quase preto, arte em proporção de pôster/backdrop, degradês apenas
para legibilidade e verde mineral no foco. Cards exibem título e metadados no
rodapé, com ação de reprodução revelada no hover/foco. O detalhe usa backdrop
16:7, conteúdo sobreposto ao degradê e episódios em uma lista contínua com
divisores, não em cartões independentes.

O player preserva o vídeo como foco. Título e contexto ficam no degradê
superior; os controles ficam em uma única barra inferior translúcida, de
contraste alto, e somem para espectadores inativos. Ações de reprodução usam
botões circulares sem caixas decorativas. Controles do condutor que alteram a
sessão e controles locais do espectador continuam visual e semanticamente
separados.

Este é o briefing permanente para qualquer agente que altere a interface do
Concord:

> Refatore e evolua a interface do Concord como um único produto, não como um
> conjunto de telas independentes. Preserve sua identidade própria —
> verde-mineral, bege, grafite, densidade de aplicativo desktop e referências
> sutis a software dos anos 2000 — enquanto melhora clareza, hierarquia,
> ergonomia e acabamento contemporâneo. O resultado não deve parecer um clone
> de Discord, Teams ou Slack, nem um SaaS genérico produzido por IA: não use
> roxo/azul neon, gradientes gratuitos, glassmorphism indiscriminado, cartões
> para tudo, fontes da moda ou ícones genéricos fora do vocabulário atual.
>
> Antes de editar, faça um inventário da superfície afetada e procure o padrão
> equivalente já existente. Reutilize tokens, classes semânticas, componentes e
> composições do Concord. Se dois elementos têm a mesma função, devem compartilhar
> aparência, dimensões e comportamento. Só crie uma nova variação quando houver
> diferença funcional real e documente essa variação neste design system.
>
> Trate `app/globals.css` como uma folha de estilos governada: encontre a regra
> canônica do componente, consolide seletores duplicados e remova regras obsoletas
> somente depois de verificar todos os usos. Não empilhe correções no final do
> arquivo, não use `!important` como atalho e não adicione uma terceira paleta,
> escala de espaçamento, tipografia, raio, sombra ou z-index. Cores, superfícies,
> textos, foco, elevação, raios, alturas de controle e animações devem vir dos
> tokens existentes. JSX usa classes semânticas; utilitários Tailwind continuam
> proibidos.
>
> Padronize sistematicamente: tipografia e hierarquia; ritmo de espaçamento;
> alinhamento em grid; tamanhos e áreas clicáveis de ícones Font Awesome; campos,
> botões e controles segmentados; avatares; tooltips; menus; popovers; toasts;
> estados vazios, de erro e carregamento. Todo componente interativo precisa de
> estados coerentes de repouso, hover, active, focus-visible, disabled e loading.
> Não dependa apenas de cor para comunicar estado.
>
> Todos os modais usam a mesma estrutura, elevação, backdrop, título, botão de
> fechar e animação. Devem ficar acima de player, transmissão e chat; fechar pelo
> botão, clique no backdrop e Escape quando a ação não for destrutiva; impedir
> scroll indevido do fundo; manter foco acessível; respeitar
> `prefers-reduced-motion`; e nunca ficar cortados ou encobertos. Popovers ancoram
> ao acionador, permanecem dentro da viewport e fecham ao clicar fora. Use o mapa
> de camadas já definido por `--layer-*`.
>
> Valide sempre os temas claro e escuro, conteúdo curto e longo, estados com e
> sem mídia, chat aberto durante transmissão, sidebar cheia, telas estreitas e
> desktop. A área de composição do chat e os controles de voz nunca podem exigir
> scroll da página para serem alcançados. Evite overflow acidental, saltos de
> layout, elementos sobrepostos, texto com pouco contraste e ações invisíveis.
> A solução deve ser reproduzível no aplicativo Windows/WebView2: prefira CSS
> estável e performático, áreas de toque adequadas e comportamentos que também
> funcionem sem hover.
>
> Antes de finalizar qualquer tarefa visual, execute uma revisão da tela inteira
> afetada — não apenas do componente editado. Compare os elementos equivalentes,
> teste os principais estados e viewports, corrija inconsistências adjacentes e
> valide build, lint e testes proporcionais à mudança. Não declare a tarefa
> concluída com base apenas na leitura do código; quando a tela puder ser
> executada, faça inspeção visual real.

### Checklist obrigatório de entrega visual

- [ ] Li este design system e localizei o padrão equivalente antes de editar.
- [ ] Reutilizei tokens/classes/componentes; toda variação nova tem motivo funcional.
- [ ] Consolidei a regra canônica em vez de acrescentar override paliativo.
- [ ] Validei claro e escuro, hover/foco/disabled/loading/erro/vazio.
- [ ] Validei modal/popover sobre chat, player e transmissão, inclusive fechamento.
- [ ] Validei sidebar, composer e controles de voz sem scroll ou sobreposição.
- [ ] Validei viewport desktop, estreita e comportamento compatível com WebView2.
- [ ] Revisei contraste, alinhamento, espaçamento, ícones, texto longo e overflow.
- [ ] Fiz inspeção visual da tela completa e rodei as verificações cabíveis.
