# Frontend — `frontend/app/`

`[MODULE:CHAT]` `[MODULE:FRIENDS]` `[MODULE:DIRECT]` `[MODULE:NOTIFICATIONS]`
`[MODULE:REACTIONS]` `[MODULE:SERVERS]` `[MODULE:VOICE]` `[MODULE:SCREEN_SHARE]`
`[MODULE:PLAYBACK_SYNC]`

## Responsabilidade

Todo o frontend roda em [`frontend/app/`](../../frontend/app) como React 19 client components
(exceto `layout.tsx`), servido por vinext/Vite e publicado como Cloudflare
Worker ([`frontend/worker/index.ts`](../../frontend/worker/index.ts)). Não há
Redux/Context/Zustand/React Query — comunicação pai↔filho é imperativa via
`forwardRef`+`useImperativeHandle`, dados chegam por polling HTTP através de
`api<T>()`.

## Diretórios e arquivos

Ver árvore comentada em [repository-map.md](repository-map.md). Os quatro
arquivos centrais:

### `[SYMBOL:api]` — [`frontend/app/api-client.ts`](../../frontend/app/api-client.ts) (26 linhas)

Único ponto de `fetch` do app. `API_URL` = `NEXT_PUBLIC_API_URL` (bake-time,
não runtime). `api<T>(path, init)`: sempre `credentials:"include"`;
`Content-Type: application/json` a menos que o body seja `FormData`; erro
`401` numa mutação (fora de `/api/auth/login|register|logout`) dispara
`onSessionExpired(handler)` (singleton em nível de módulo); `204` vira
`undefined`; qualquer erro lança `ApiError(message, status)` com a mensagem
pt-BR do backend ou um fallback.

### [`frontend/app/page.tsx`](../../frontend/app/page.tsx) e [`account-gate.tsx`](../../frontend/app/account-gate.tsx) — `[MODULE:AUTH]`

`page.tsx` é server component: `shouldShowLanding` (`frontend/app/landing/landing-route.ts`) decide entre a landing pública (`landing/landing.tsx`, com a captura do app em `room-scene.tsx`, as abas em `showcase.tsx`, os botões de baixar em `landing-download.tsx` e `landing-mount.tsx`) e o portão de conta. Landing só no `/` puro, sem cookie `circulo_session` nem marcador `dispeak-session` (gravado por `account-gate.tsx` ao confirmar sessão), sem `DispeakDesktop` no user agent (o desktop acrescenta em `WebViewHostService.cs`) e sem parâmetros; o botão Entrar leva a `/?entrar=1`. Fragmentos (`#invite=`, `#reset-password=`) e `window.chrome.webview` são tratados por `LANDING_GATE_SCRIPT` antes da primeira pintura. O restante desta seção descreve o portão (`account-gate.tsx`, ex-`page.tsx`).

Portão de conta. Componente local `AdminPanel()` (não exportado, linhas
7-40): lista pendentes (`GET /api/admin/pending`) e aprova
(`POST /api/admin/approve`). `Page()`: um único `<form>` alterna
login/registro; ao montar, tenta `GET /api/auth/me` e registra o handler de
sessão expirada (`onSessionExpired`). Decide entre a tela de gate e
`<WorkspaceClient>`. Fluxo completo em [workflows.md](workflows.md) e
[authentication.md](authentication.md).

### [`frontend/app/layout.tsx`](../../frontend/app/layout.tsx) (26 linhas)

Único server component. `generateMetadata()` monta OG/title a partir de
`x-forwarded-host`/`x-forwarded-proto` (headers da requisição). Sem lógica
de negócio.

### [`frontend/app/workspace-client.tsx`](../../frontend/app/workspace-client.tsx) (907 linhas) — casca da comunidade

Orquestra tudo que não é a sala em si: lista de servidores/salas
(`[MODULE:SERVERS]`), amizades (`[MODULE:FRIENDS]`), **metadados** de
conversas diretas (`[MODULE:DIRECT]` — o *conteúdo* do chat de DM é
renderizado por `RoomClient` com `messageScope="direct"`, não aqui), ligação
privada (chamada de voz 1:1 sobre uma DM), notificações/menções
(`[MODULE:NOTIFICATIONS]`), presença de voz (mescla eventos vindos do WS de
voz via `RoomClient`, para a sala ativa, com o hub de workspace pra presença
global fora dela — ver "Tempo real desta camada" abaixo), dock de microfone, perfil/avatar/banner
(upload R2), tema claro/escuro, e recebe `AdminPanel` como prop de
`page.tsx`. Guarda `RoomClientHandle` via `roomRef` e o dirige
imperativamente: `prepareMicrophone`, `setMuted`, `setOutputMuted`,
`toggleScreenShare`, `toggleCamera`, `toggleSyncSession`, `leaveVoice`,
`updatePresence`, `applyVoiceSettings`, `changeMicrophone`, `watchLive`.

Avatar, ícone de servidor e capas não são enviados imediatamente após a
seleção. `ImageCropDialog` abre um editor local em canvas com arraste, zoom e
posição horizontal/vertical; ele exporta o recorte final quadrado, 3:1 ou 4:1
e só então `uploadProfileAsset` envia o arquivo ao R2. Nenhuma coordenada de
recorte ou imagem original sai do navegador.

O selo **Ao vivo** ao lado de um participante abre o popover ancorado
`live-activity-popover`, com prévia de identidade e uma ação **Assistir**
separada para tela ou sessão sincronizada. A ação navega para a sala, entra
na voz quando necessário e só então chama `RoomClientHandle.watchLive`.
Entrar numa sala de voz por si só não seleciona nem abre mídia remota.
Quando a track de tela já foi negociada na sala atual, o popover obtém uma
prévia muda por `RoomClientHandle.getLivePreview`; fora da sala, mantém uma
prévia visual de identidade sem conectar, tocar áudio ou abrir o player.
Depois de conectado, o botão `live-source-trigger` da barra da conversa abre
`live-source-picker`, com prévia real das faixas WebRTC disponíveis (tela e
webcam) e da sessão sincronizada. Cada fonte continua exigindo seu próprio
clique em **Assistir**, inclusive em ligações privadas.

O botão **Servidores** da barra superior abre o popover `server-inbox-panel`:
ele lista apenas os servidores retornados pela API (logo, somente aqueles dos
quais a conta é membro), usa o ícone/avatar de cada servidor e agrega como
pendências as menções de canal ainda não lidas. A troca de servidor ocorre ao
selecionar uma linha do popover; o seletor `<select>` antigo da sidebar não é
mais renderizado.
Ao voltar da área **Amigos**, o primeiro clique em **Servidores** restaura
diretamente o último servidor e canal usados. Com a área de servidores já ativa,
o mesmo botão abre ou fecha o popover para trocar de espaço.

O acesso à lista de membros fica na extremidade direita da `chat-toolbar`, ao
lado do contexto da sala. A parte superior da `voice-dock` (estado da conexão e
atalhos de webcam/tela/sessão) só é renderizada enquanto há uma sala de voz
ativa; fora da chamada, a identidade e os controles prévios de entrada ocupam a
mesma faixa inferior do compositor de mensagens.

**Workspace móvel (≤760px)**: `channelDrawerOpen` faz a `channel-list` virar um
drawer à esquerda, aberto pelo botão `.channel-drawer-toggle` da barra superior.
O chat permanece como único painel de conteúdo e recebe uma
`.mobile-voice-status` compacta acima do compositor durante chamadas. O painel
de membros vira drawer à direita; ambos compartilham
`.mobile-workspace-scrim` e fecham por toque externo/Escape. Selecionar servidor,
sala ou DM também fecha o drawer de canais. Em desktop os mesmos elementos
continuam nas colunas normais e o toggle móvel fica oculto.
O breakpoint também estabelece a escala de uso em celular: controles principais
ficam entre 40 e 48px, o cabeçalho usa ações de 46px e a navegação
Servidores/Amigos ocupa uma faixa de 54px com texto de 14px. Campos usam 16px para evitar zoom do Safari, mensagens
usam corpo de 15px e a barra do player é reorganizada em duas linhas. Timeline,
volume e lista de episódios passam a usar a largura disponível sem comprimir
ícones nem cobrir avisos do player.

**Tempo real desta camada (desde 2026-09-14)**: servidores/amigos/DMs no
`load()` inicial; chamada privada, amizades/DMs, membros do servidor (painel
aberto), menções e presença de voz global (fora da sala ativa) não são mais
`setInterval` — chegam por push do hub de sessão de usuário
(`backend/Realtime/WorkspaceRealtime.cs`, `POST /api/workspace/signal-ticket` +
`GET /ws/workspace`, ver `.claude/docs/arquitetura.md#hub-de-tempo-real-de-workspace-sessão-de-usuário`
e [realtime.md](realtime.md#hub-de-workspace-sessão-de-usuário)). Cada evento
dispara o mesmo GET que antes rodava em loop (`refreshCall`/`refreshSocial`/
`refreshMembers`/`refreshMentions`), exceto `voice_roster_changed`, que já
carrega o membro e é aplicado incrementalmente via
`upsertRealtimePresence`/`removeRealtimePresence`. Heartbeat da presença
geral por página continua REST, a cada 20000ms (fora do escopo dessa
migração). A presença "quente" de microfone dentro da sala ativa também não
depende de polling: o medidor do `RoomClient` publica `presence_update`
diretamente pelo WebSocket de voz a cada 80ms (o antigo watchdog redundante
de 5s em `WorkspaceClient` e o heartbeat REST de 1500ms para
`voice_presence` foram removidos).

**`localStorage`** (prefixo `dispeak-`): `dispeak-theme`,
`dispeak-join-output-muted`, `dispeak-join-mic-muted`,
`dispeak-microphone-device`, `dispeak-voice-settings`, `dispeak-stream-volumes`
(volume por transmissão), `dispeak-miniplayer-corner` (canto do miniplayer) e
`dispeak-app-preferences` (JSON das configurações de Aparência, Acessibilidade,
Mensagens e mídia, Notificações, Privacidade, Atalhos e Avançado, normalizado em
`workspace-client/app-preferences.ts` e lido por `useAppPreferences`; a escolha
"Sistema" do tema apaga `dispeak-theme`), entre outras. Até
2026-11-09 o prefixo era `concord-`: `frontend/app/legacy-storage.ts` (inline no
`<head>`) migra essas chaves antes de qualquer leitura. Renomear chave só com
migração (FE-06).

**Presença geral**: a página gera um `sessionId`, registra interações locais e
envia `lastActivityAt` para `/api/presence/heartbeat`. O backend agrega abas e
dispositivos; após 5 minutos sem interação mostra `away`, e após 90 segundos
sem nenhum heartbeat mostra `invisible`/offline. Amigos e o painel aberto de
membros refletem essas transições ao receber `members_changed`/`social_changed`
do hub de workspace (ver acima), não mais por poll a cada 4 segundos.
`pagehide` e o cleanup do efeito removem apenas a sessão daquela página.

**Mecanismo de presença de voz** (o trecho mais frágil do arquivo): mescla a
leitura REST (`voice_presence` no Postgres) com dois `Map` locais —
`realtimePresenceRef` (atualizado por eventos WS repassados por
`RoomClient`) e `departedPresenceRef` (marca "saiu agora" por 12s para não
ressuscitar uma linha de banco desatualizada). Condição de corrida detalhada
em [realtime.md](realtime.md).

### [`frontend/app/room-client.tsx`](../../frontend/app/room-client.tsx) (2855 linhas) — o núcleo

`[MODULE:VOICE]` `[MODULE:SCREEN_SHARE]` `[MODULE:CHAT]` `[MODULE:REACTIONS]`
`[MODULE:PLAYBACK_SYNC]`

Arquivo mais sensível do projeto. Exporta `RoomClient`
(`forwardRef<RoomClientHandle, RoomClientProps>`) e o tipo
`[SYMBOL:RoomClientHandle]`:

```text
{ prepareMicrophone, changeMicrophone, applyVoiceSettings, setMuted,
  setOutputMuted, updatePresence, toggleScreenShare, toggleCamera,
  toggleSyncSession, watchLive, getConnectionStats, leaveVoice,
  closeCallView, minimizeCallView, restoreCallView, … }
```

`minimizeCallView`/`restoreCallView` (2026-11-09): sair/voltar da sala de voz
assistindo algo leva a fonte ao miniplayer e de volta; a prop `onReturnToCall`
é o "Voltar para a chamada" dele (ver media-and-webrtc.md, "Assistir várias
transmissões, outra janela e miniplayer").

É instanciado por `workspace-client.tsx`, que passa
`messageScope: "channel"|"direct"` para decidir se o chat renderizado é de
uma sala de servidor ou de uma conversa direta. **Confirmado por leitura
direta**: os endpoints de mensagens, reações, digitação e menções (tanto de
canal quanto diretos) são todos chamados **daqui**, não de
`workspace-client.tsx` — `typingEndpoint`/`mentionEndpoint` são montados
condicionalmente por `messageScope` (linha ~339-340).

Contém, no mesmo arquivo: conexão WebSocket de sinalização, malha WebRTC
(microfone/webcam), SFU de tela com fallback mesh, pipeline de processamento de voz (RNNoise + EQ +
compressor + bitrate), votação de pausa, sessão de player sincronizado
(vídeo direto, catálogo privado FilmesJr com temporadas, fila deduplicada,
painel lateral de episódios no player, duração tardia/fallback e avanço
automático, além do YouTube), e todo o chat (mensagens, edição, reply, reações,
menções, indicador de digitação, upload/import de mídia, busca de GIF/vídeo
do YouTube, gravação de nota de voz). Detalhe de cada sub-área:

O dock de voz consulta `getConnectionStats()` sob demanda ao abrir o indicador
de rede. O método agrega `RTCPeerConnection.getStats()` dos pares ativos para
mostrar quantidade de pares, latência, jitter, perda de pacotes, protocolo e
se a rota selecionada é P2P direta, TURN ou mista; a leitura não sai do cliente.

- Voz/tela/webcam/mesh/STUN-TURN/sincronia de player → [media-and-webrtc.md](media-and-webrtc.md)
- WebSocket/datachannel/eventos/reconexão → [realtime.md](realtime.md)
- Endpoints de chat consumidos → [api.md](api.md)

## Módulos de apoio (`frontend/app/*.ts`, sem JSX)

| Módulo | Responsabilidade | Usado por |
|---|---|---|
| [`voice-settings.ts`](../../frontend/app/voice-settings.ts) | perfis de supressão de ruído do mic (highpass, corte de proximidade, realce de presença, bitrate) | `room-client.tsx`, `workspace-client.tsx` |
| [`screen-capture.ts`](../../frontend/app/screen-capture.ts) | políticas de áudio da captura de tela | `room-client.tsx` |
| [`screen-quality.ts`](../../frontend/app/screen-quality.ts) | orçamento de upload de tela compartilhada por participante | `room-client.tsx` |
| [`playback-sync.ts`](../../frontend/app/playback-sync.ts) | aritmética pura de correção de deriva (vídeo direto e YouTube) | `room-client.tsx` |
| [`ui-sounds.ts`](../../frontend/app/ui-sounds.ts) | sons sintetizados via Web Audio (10 eventos, sem assets) | `room-client.tsx`, `workspace-client.tsx` |
| [`media-url.ts`](../../frontend/app/media-url.ts) | resolve URL exibível (CDN R2 direto, remapeamento de URL antiga, ou proxy autenticado) | `room-client.tsx`, `workspace-client.tsx` |
| [`overlay-utils.ts`](../../frontend/app/overlay-utils.ts) | `dismissOnBackdrop()` — fecha modal só ao clicar fora do conteúdo | `room-client.tsx`, `workspace-client.tsx` |
| [`chat-voice-note.tsx`](../../frontend/app/chat-voice-note.tsx) | componente que toca nota de voz (busca autenticada se a URL for `/api/media/proxy`) | `room-client.tsx` |
| [`complete-emoji-picker.tsx`](../../frontend/app/complete-emoji-picker.tsx) | seletor de emojis próprio (busca pt-BR, categorias, tons de pele, recentes em `dispeak-emoji-recent`, teclado), gráficos Twemoji via `@twemoji/api`, `lazy()` (code-split) | `room-client.tsx` |
| [`room-client/emoji-picker-logic.ts`](../../frontend/app/room-client/emoji-picker-logic.ts) | lógica pura do seletor: categorias, busca sem acento, tons, recentes, movimento das setas | `complete-emoji-picker.tsx` |

## Dependências externas (frontend)

`react` 19, `lucide-react` (ícones — substituiu FontAwesome/Phosphor em
2026-09-10), `emojibase-data` (nomes e palavras-chave pt-BR dos emojis), `@twemoji/api` (gráficos Twemoji pelo jsDelivr, já coberto pelo `img-src https:` da CSP), `@sapphi-red/web-noise-suppressor` (RNNoise
WASM, import dinâmico dentro de `createVoiceSuppressor`).

## Estilo — Tailwind CSS (`frontend/app/ui/`)

Desde 2026-09-10 o frontend usa Tailwind CSS no JSX (ver
`.claude/docs/design-system.md` para tokens, tema claro/escuro e catálogo
completo). Primitivos compartilhados vivem em `frontend/app/ui/` (`button.tsx`,
`avatar.tsx`, `badge.tsx`, `dialog.tsx`, `field.tsx`, `switch.tsx`, `checkbox.tsx`,
`spinner.tsx`, `tabs.tsx`, `image-crop-dialog.tsx`, `tooltip-provider.tsx`, `toast.tsx`,
`skeleton.tsx`, barrel em `index.ts`; desde 2026-12-02 construídos sobre a HeroUI v3,
[ADR 0008](../adr/0008-heroui-nos-componentes-compartilhados.md)) e devem ser
reutilizados em vez de recriados. `frontend/app/page.tsx`
delega o painel de administração para `frontend/app/features/account/admin-panel.tsx`
— primeiro uso do padrão `frontend/app/features/<área>/` sugerido para extrações
futuras de `room-client.tsx`/`workspace-client.tsx` (esses dois continuam,
por ora, como arquivos únicos por decisão de risco: sua lógica de
WebRTC/áudio/presença é sensível demais para fatiar sem uma bateria de testes
comportamentais que ainda não existe — só a camada de apresentação/JSX foi
migrada para Tailwind).

`skeleton.tsx` reúne os esqueletos de carregamento (`Skeleton`, `MessageSkeleton`, `ListRowSkeleton`, `TileGridSkeleton`,
`MemberListSkeleton`, `ChannelListSkeleton`, `ProfileCardSkeleton`, `EmojiGridSkeleton`, `ShellSkeleton` do boot) e o
`DeferredSkeleton`/`useDelayedFlag`, que só mostram o esqueleto após 150 ms. O brilho é a classe `.skeleton` em `globals.css`
(desligada com movimento reduzido). Larguras são fixas por índice, sem `Math.random`.

`TooltipProvider`, montado uma única vez em `frontend/app/layout.tsx`, remove `title`
nativo residual e só mostra hints visuais em elementos explicitamente
marcados com `data-tooltip`. O popup usa posicionamento `fixed`, portanto não
é recortado por sidebars, players ou modais com `overflow`. `IconButton`
encaminha seu `title` para `data-tooltip`; `Button` só faz isso quando está
desabilitado e o texto explica o impedimento. Controles com texto visível não
devem receber hint redundante. Nas listas de canais, apenas os símbolos `#` e
de som exibem o nome da sala.

## Estado persistido no cliente

Só `localStorage` (chaves listadas acima).

## Testes

[`tests/rendered-html.test.mjs`](../../tests/rendered-html.test.mjs) é a
suíte que mais protege este código (regex sobre o código-fonte real,
travando presença de dezenas de features). `tests/voice-settings.test.mjs`,
`tests/screen-quality.test.mjs`, `tests/screen-capture.test.mjs`,
`tests/playback-sync.test.mjs`, `tests/ui-sounds.test.mjs`,
`tests/media-url.test.mjs` testam os módulos de apoio como comportamento
real. Ver [testing.md](testing.md).

## Riscos e efeitos colaterais

- `room-client.tsx` concentra tantas responsabilidades que uma mudança
  pequena (ex.: no shape de `WireMessage`) pode afetar votação, sincronia de
  player e anúncio de mídia ao mesmo tempo — sempre faça grep pelo tipo de
  mensagem antes de mudar seu shape.
- Presença em `workspace-client.tsx` depende de três fontes sincronizadas
  (REST, WS, timer de graça de 12s) — mudar um intervalo sem entender os
  outros dois reintroduz flicker/fantasma de participante.
- `uploadProfileAsset` é compartilhada entre perfil pessoal e perfil de
  servidor — um bug ali afeta os dois fluxos.
- Estilo é Tailwind no JSX (ver `.claude/docs/design-system.md`) — não
  adicione CSS solto fora de `frontend/app/globals.css`/`frontend/app/ui/`.

## Caminhos de execução mais importantes

1. Login → `page.tsx` seta `user` → monta `<WorkspaceClient>` → `load()`
   busca servidores/amigos/DMs em paralelo.
2. Selecionar sala de voz → `workspace-client.tsx` chama métodos de
   `roomRef.current` → efeito de `activeVoiceChannelId` em `room-client.tsx`
   abre WebSocket + malha WebRTC (ver [media-and-webrtc.md](media-and-webrtc.md)).
3. Mandar mensagem → `room-client.tsx` chama
   `api(messageEndpoint, {method:"POST", body})` → poll de 3000ms nos
   outros clientes traz a mensagem nova.
