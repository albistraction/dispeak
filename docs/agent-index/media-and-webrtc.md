# Mídia e WebRTC — voz, tela, webcam, sincronia de player

`[MODULE:VOICE]` `[MODULE:SCREEN_SHARE]` `[MODULE:MEDIA]` `[MODULE:PLAYBACK_SYNC]`

## Responsabilidade

Tudo relacionado a captura, processamento e transporte de mídia em tempo
real. **Regra central do projeto**: o backend nunca vê bytes de áudio/vídeo
de chamada — só sinaliza (ver [realtime.md](realtime.md)), emite
credenciais TURN efêmeras e autentica a negociação do SFU. Concentrado quase inteiro em
[`app/room-client.tsx`](../../app/room-client.tsx), com apoio de
`voice-settings.ts`, `screen-capture.ts`, `screen-quality.ts` e
`playback-sync.ts`.

## Topologia híbrida: mesh P2P + SFU de tela

Voz e webcam continuam em malha (`RTCPeerConnection` por par). Tela e seu
áudio usam `[SYMBOL:CloudflareSfuSession]`: uma única conexão WebRTC do
transmissor ao PoP da Cloudflare, e cada espectador assina as tracks pelo
SFU. O upload do transmissor deixa de crescer com o número de espectadores.
Se `CLOUDFLARE_SFU_APP_ID`/`_APP_SECRET` estiverem ausentes ou a negociação
falhar, `[SYMBOL:publishScreenTransport]` volta automaticamente ao mesh.

## Captura de microfone

Pipeline em `enableMic`/`microphoneConstraints`/`createVoiceSuppressor`
(`app/room-client.tsx`):

1. `getUserMedia` com `echoCancellation`/`noiseSuppression`(nativo)/
   `autoGainControl` configuráveis por `[SYMBOL:VoiceSettings]`
   (`app/voice-settings.ts`), `channelCount:1`, `sampleRate:{ideal:48000}`.
2. Cadeia Web Audio, roda para **todos** os perfis de supressão:
   `source → highPass (MIC_HIGHPASS_HZ/Q) → [RNNoise worklet, só se
   usesRnnoise(profile)] → proximityCut → presenceBoost → compressor →
   destination`. No perfil `"strong"` insere um gate (analyser + GainNode)
   entre `compressor` e `destination`.
3. `[SYMBOL:preferOpusAudioCodec]` coloca `audio/opus` no início das
   preferências do transceiver antes da primeira oferta (com fallback para a
   ordem nativa em navegadores antigos). `[SYMBOL:tuneMicEncoding]` fixa
   `maxBitrate = MIC_MAX_BITRATE_BPS` (64000) no `RTCRtpSender` via
   `setParameters` — chamado ao criar cada par novo e após cada `replaceTrack`.
4. Fallback: se a cadeia Web Audio falhar (ex.: `AudioWorklet`
   indisponível), volta para o stream nativo puro do navegador
   (`voiceSuppressionMode="browser"`).

Estados de `[SYMBOL:voiceSuppressionMode]`: `off | loading | rnnoise |
strong | shaped | browser`. Todas as constantes de tuning (frequências, dB,
bitrate) vivem em [`app/voice-settings.ts`](../../app/voice-settings.ts),
testadas em `tests/voice-settings.test.mjs`.

## Webcam

Fluxo simples e isolado: `toggleCamera`/`stopCamera`. `getUserMedia({video:
true, audio:false})` → `applyConstraints` para 1280×720/30fps →
`contentHint="motion"`. Sem nenhum processamento de imagem. Adiciona a
track a cada peer existente (`cameraMeshSendersRef`) e renegocia.

## Compartilhamento de tela

`shareScreen()`: exige estar na sala de voz **e** WebSocket aberto.
`getDisplayMedia` com opções extra não padronizadas
(`monitorTypeSurfaces`, `preferCurrentTab`, `selfBrowserSurface`,
`surfaceSwitching`, `systemAudio`, `windowAudio` — tipo local
`ConcordDisplayMediaOptions`). Áudio da aba usa
`displayAudioConstraints()`/`restrictOwnAudio` de
[`app/screen-capture.ts`](../../app/screen-capture.ts) para tentar isolar a
própria chamada de voz do áudio compartilhado.

`applyScreenContentHints`: vídeo com `contentHint` `"motion"` (perfil jogo)
ou `"detail"` (perfil nitidez); áudio sempre `"music"`.

No Concord Desktop, a origem nativa usa DXGI Desktop Duplication, recorte e
redução D3D11 antes da leitura GPU→CPU; shared buffers entregam BGRA/PCM ao
WebView2 sem base64. A faixa nativa usa `contentHint="motion"` e
`degradationPreference="maintain-framerate"`, inclusive no perfil de
nitidez, para o jogo não virar uma sequência de quadros estáticos. Detalhes e
o limite residual GPU→CPU estão em [desktop.md](desktop.md).

### Orçamento de upload (fallback em malha)

De [`app/screen-quality.ts`](../../app/screen-quality.ts): perfil `clarity`
(32 Mbps totais, piso 3 Mbps, teto 8 Mbps por fluxo) e `game` (16 Mbps
totais, piso 1.5, teto 4.5). `screenEncodingFor(peerCount, fractionLost,
profile)` divide o orçamento pelo número de pares e **penaliza só quem está
perdendo pacote** (lido de `remote-inbound-rtp` a cada ciclo). Aplicado via
`applyScreenEncoding`/`tuneScreenSenders`, com `priority`/
`networkPriority:"high"` e fallback se o navegador rejeitar esses campos.
`degradationPreference:"maintain-framerate"` — sob pressão, cai resolução
em vez de travar o movimento.

No SFU, `app/cloudflare-sfu.ts` publica vídeo com o teto calculado pelo perfil
e respeita a taxa real solicitada/capturada (até 60 fps), mantendo somente uma
codificação no cliente. Fontes acima de 30 fps usam `contentHint:"motion"` e
`degradationPreference:"maintain-framerate"` tanto no SFU quanto no fallback
mesh, para o encoder não preservar resolução sacrificando a cadência durante
gameplay. A Cloudflare distribui essa cópia aos espectadores.

## Áudio da transmissão

Sempre `contentHint="music"` (não passa pelos filtros de voz — regra
verificada por teste em `tests/rendered-html.test.mjs`: "o áudio da tela
não pode passar pelos filtros de voz").

## Criação de peers e signaling

Ver [realtime.md](realtime.md) para o protocolo completo do WebSocket de
sinalização. Resumo do lado WebRTC:

- `[SYMBOL:createVoiceMeshPeer]` cria `RTCPeerConnection`, adiciona a track
  de microfone (com `tuneMicEncoding`), replica tracks de tela/câmera já
  ativas para o par novo, e liga `onicecandidate`/`ondatachannel`/`ontrack`/
  `onconnectionstatechange`/`oniceconnectionstatechange`.
- `[SYMBOL:offerToPeer]` cria o par, garante o datachannel de controle
  (`"concord-control"`, `ordered:true`) e manda a oferta.
- `[SYMBOL:renegotiatePeer]` só ocorre se `signalingState==="stable"` —
  chamada ao iniciar/parar tela e webcam, e quando um par novo abre canal
  durante transmissão ativa.
- `[SYMBOL:removeVoicePeer]` fecha datachannel+peer e limpa todos os `Map`/
  `Set` associados àquele `sessionId` (áudio, tracks remotas, timers
  pendentes, senders, anúncios de mídia).

## STUN e TURN

STUN público fixo: Cloudflare primeiro, um STUN do Google como fallback.
TURN é **temporário e opcional**: `POST /api/calls/{roomId}/signal-ticket`
e `GET /api/calls/{roomId}/ice-servers` devolvem credenciais efêmeras
geradas por `[SYMBOL:CloudflareTurnService]` (backend) — renovadas antes de
expirar via `scheduleTurnRefresh` (mínimo 60s, ou `expiresAt - agora -
5min`). `installIceConfiguration`/`safeTurnServers` no cliente filtram para
aceitar só URLs `turn(s):turn.cloudflare.com:...` (defesa contra resposta
adulterada). Sem `CLOUDFLARE_TURN_KEY_ID`/`CLOUDFLARE_TURN_API_TOKEN`, o
sistema volta a STUN/P2P puro — WebRTC tenta no máximo duas rotas TURN
(UDP e TLS/TCP) quando configurado.

## Renegociação

Ver `renegotiatePeer` acima. Disparada por: início/fim de compartilhamento
de tela, início/fim de webcam, entrada de par novo durante transmissão
ativa (detectado tanto em `createVoiceMeshPeer` quanto em
`onconnectionstatechange`).

## Entrada e saída de participantes

Entrada: `[EVENT:peer_joined]` (WS) → `offerToPeer` → oferta/resposta/ICE
via sinalização → `ontrack` popula `remoteBroadcastsRef`. Saída:
`[EVENT:peer_left]` (WS) ou `oniceconnectionstatechange` →
`removeVoicePeer` → limpeza completa.

## Limpeza de streams e tracks

`stopCurrentScreen`/`stopSharing`: no SFU fecha a publicação e anuncia o
fim pelo WebSocket; no fallback remove a track de cada peer
(`RTCRtpSender.replaceTrack(null)`/`removeTrack`), para o ciclo de tuning
de bitrate, para as tracks locais (`MediaStreamTrack.stop()`), avisa via
`media_state`/`screen_state` (datachannel), renegocia. `disposeVoiceSuppressor`
desconecta todos os nós Web Audio, para o timer do gate, para as tracks de
saída e da fonte, fecha o `AudioContext`.

## Sincronização de player (`[MODULE:PLAYBACK_SYNC]`)

**Nenhum vídeo trafega pela malha** — cada participante abre a própria
cópia (URL direta) ou o player oficial do YouTube; só a posição de
reprodução circula pelo datachannel que já existe. Dois `kind` no mesmo
protocolo:

- `"video"` — elemento `<video>` com `src` direto
  (`loadSyncMedia`/`startSyncSession`).
- `"youtube"` — IFrame Player API oficial, script carregado uma vez por
  sessão de navegador (`ensureYouTubeApi`), instanciado num nó descartável
  dentro de um invólucro React estável (`youtubeContainerRef`). A API do
  YouTube substitui o nó recebido pelo iframe; recriar esse nó a cada abertura
  evita montar sessões seguintes num elemento já desconectado do DOM.

Quando um datachannel novo abre, o condutor reenvia `sync_start` com `kind`,
posição e pausa obtidos do player correspondente. Para YouTube, a posição vem
de `YT.Player.getCurrentTime()` e `kind:"youtube"` é obrigatório; sem isso um
participante que entrasse depois tentava carregar `youtube.com/watch` no
elemento `<video>` e via apenas uma tela preta.

Condutor (`session.conductor===true`, quem inicia) emite `[EVENT:sync_state]`
a cada `SYNC_HEARTBEAT_MS` (2000ms, `startSyncHeartbeat`) e imediatamente em
play/pause/seek. Seguidor corrige deriva: vídeo direto via evento
`timeupdate` (~4×/s), YouTube via `setInterval` de 500ms
(`correctYoutubeDrift`, porque iframe não emite `timeupdate`). Matemática de
correção pura em [`app/playback-sync.ts`](../../app/playback-sync.ts),
testada em `tests/playback-sync.test.mjs`:

| Diferença | Ação |
|---|---|
| ≤ 0,3s (`SYNC_SOFT_DRIFT_SECONDS`) | nada — zona morta, evita oscilação |
| 0,3s a 2s | ajusta `playbackRate`, máximo ±10% (`SYNC_MAX_RATE_ADJUST`) |
| > 2s (`SYNC_HARD_DRIFT_SECONDS`) | seek direto, nunca negativo |

## Controles locais vs. controles sincronizados

O indicador de rede do dock chama `[SYMBOL:getConnectionStats]` no
`RoomClientHandle`. A leitura usa `RTCPeerConnection.getStats()` localmente e
resume a cada 2 segundos latência, jitter, perda cumulativa, protocolo e tipo
da rota ICE (direta ou relay/TURN), sem enviar telemetria ao backend.

| Controle | Local (por participante) | Sincronizado |
|---|---|---|
| volume de reprodução, PiP | ✅ local | — |
| play/pause/seek do vídeo direto | — | ✅ só o condutor emite, seguidores recebem |
| barra do player do YouTube | condutor tem `controls:1` (barra real do YouTube) | seguidor tem `controls:0`, nunca vira fonte |
| mudo/volume do próprio microfone | ✅ local | — |
| votação de pausa (sessão sincronizada) | — | ✅ espectadores votam pelo player; maioria simples via `vote_request`/`vote`/`vote_result` pausa o estado sincronizado |
| qualidade/perfil de tela compartilhada | ✅ local (quem compartilha escolhe) | orçamento de bitrate se adapta automaticamente por par |

## Dependências externas

`@sapphi-red/web-noise-suppressor` (RNNoise WASM, import dinâmico). Nenhuma
outra lib de mídia de terceiro.

## Variáveis de ambiente

`[ENV:CLOUDFLARE_TURN_KEY_ID]`, `[ENV:CLOUDFLARE_TURN_API_TOKEN]`,
`[ENV:CLOUDFLARE_TURN_TTL_SECONDS]` (backend, TURN) e
`[ENV:CLOUDFLARE_SFU_APP_ID]`, `[ENV:CLOUDFLARE_SFU_APP_SECRET]` (backend,
SFU). Nenhuma env var ou segredo do lado do cliente controla mídia.

## Catálogo privado FilmesJr

`[MODULE:FILMESJR]` é uma origem adicional para `[MODULE:PLAYBACK_SYNC]`, ao
lado da URL colada e do player oficial do YouTube. O frontend chama somente
`[ENDPOINT:GET:/api/filmesjr/search]` e
`[ENDPOINT:GET:/api/filmesjr/titles/{id}]`. O
[`backend/FilmesJrCatalogService.cs`](../../backend/FilmesJrCatalogService.cs)
autentica server-to-server com `[ENV:FILMESJR_EMAIL]` e
`[ENV:FILMESJR_PASSWORD]`, mantém Bearer/refresh token em memória e normaliza filme,
série, temporada, episódio, imagens e URLs de reprodução.

As capas, backdrops e miniaturas relativas à origem são normalizadas pelo
adaptador. No frontend, `CatalogArtwork` tenta as fontes disponíveis em ordem
(episódio, backdrop e capa) e usa o mesmo proxy autenticado/SSRF-safe das
imagens do chat; o navegador não faz hotlink direto nem recebe credenciais da
biblioteca. O player mantém título/contexto sobre o vídeo, controles locais
para espectadores e, para o condutor, timeline sincronizada e avanço manual ou
automático ao próximo episódio. Em séries do FilmesJr, o condutor também pode
abrir pelo botão de lista um painel lateral sobre o próprio player, alternar
temporadas e escolher outro episódio sem encerrar a sessão sincronizada.
As reproduções são ordenadas e deduplicadas por temporada+número tanto no
adaptador quanto no cliente; URLs adicionais do mesmo capítulo viram fonte
alternativa em vez de um item repetido, impedindo o avanço de reapontar para o
episódio atual. A duração acompanha `loadedmetadata` e `durationchange`; enquanto
o elemento ainda não conhece o total, usa o metadado do catálogo (inclusive o
formato legado em segundos) e, sem nenhuma fonte confiável, mostra `--:--`.

Destaques e busca consultam primeiro as rotas `browse/*` da biblioteca, que
são as mesmas usadas pela interface original e incluem as imagens completas e
o tipo real do título. Para evitar o custo do agregador de todos os gêneros, os
destaques resolvem o primeiro gênero do grupo Filmes e carregam só essa
fileira. As rotas `catalog/*`, cujo acervo persistido pode conter metadados
parciais, são fallback quando a navegação ao vivo falha, expira ou volta vazia.

O detalhe sempre tenta primeiro `browse/titles/{externalId}`; se o identificador
for UUID e esse cache ao vivo não tiver o item, tenta
`catalog/titles/{id}`. Respostas de série no formato
`{ isSeries: true, movie: null, series: {...} }` ignoram corretamente o campo
`movie` nulo e normalizam o objeto `series` com temporadas e episódios.

Ao escolher uma reprodução, `startFilmesJrPlayback` chama
`startSyncSession(url, titulo)`. Depois disso o protocolo é exatamente o da
URL direta: `[EVENT:sync_start]` leva a URL, título, posição e pausa aos
outros participantes; nenhum byte do vídeo passa pelo backend ou pelo
WebRTC. O Bearer da FilmesJr nunca é enviado. Portanto a URL de reprodução
precisa funcionar diretamente ou ser assinada pela API de origem.

## Testes

`tests/screen-quality.test.mjs` (o mais exaustivo do repo — 13 casos:
divisão de orçamento, monotonicidade, perda de pacote, perfis), `tests/
screen-capture.test.mjs`, `tests/voice-settings.test.mjs`, `tests/
playback-sync.test.mjs`, `tests/backend/CloudflareTurnServiceTests.cs`.
`tests/rendered-html.test.mjs` trava por regex dezenas de invariantes desse
código (ex.: highpass rodando para todos os perfis, TURN nunca vazando
segredo). Ver [testing.md](testing.md).

## Riscos e efeitos colaterais

- Toda a cadeia Web Audio do microfone roda atrás de `try/catch` com
  fallback silencioso — um erro de tuning não quebra a chamada, só degrada
  a voz sem aviso visível; testar de ouvido é necessário além dos testes
  automatizados.
- Renegociação/senders de tela são sensíveis a ordem — remover/adicionar
  tracks fora da sequência esperada gera oferta/resposta inconsistente.
- Trocar de `kind` de sync (vídeo↔YouTube) exige que o cleanup do anterior
  rode antes do novo iniciar — ponto frágil a qualquer refactor de
  `stopSyncSession`/`handleWireMessage`.
- Mudar nomes de mensagem (`SignalMessage`/`WireMessage`) exige espelhar o
  backend (`VoiceSignaling.cs`) e o cliente ao mesmo tempo — mensagem
  desconhecida é descartada silenciosamente dos dois lados.
