# Mídia e WebRTC — voz, tela, webcam, sincronia de player

`[MODULE:VOICE]` `[MODULE:SCREEN_SHARE]` `[MODULE:MEDIA]` `[MODULE:PLAYBACK_SYNC]`

## Responsabilidade

Tudo relacionado a captura, processamento e transporte de mídia em tempo
real. **Regra central do projeto**: o backend nunca vê bytes de vídeo/tela de
chamada — só sinaliza (ver [realtime.md](realtime.md)), emite credenciais
TURN efêmeras e autentica a negociação do SFU. **Exceção pontual e
documentada** (ver "Aprimoramento de voz no backend" abaixo): no perfil de
supressão "Forte", o áudio do próprio microfone passa em round-trip pelo
backend para aprimoramento neural, nunca logado/gravado, nunca relayed a
terceiros. Concentrado quase inteiro em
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

1. `getUserMedia` com `echoCancellation` e o que `nativeMicProcessing`
   (`app/voice-settings.ts`) decide para `noiseSuppression`/`autoGainControl`
   nativos (nunca dois supressores; "Desligado" sem supressor nenhum),
   `channelCount:1`, `sampleRate:{ideal:48000}`.
2. Cadeia Web Audio montada por `buildVoiceChain`
   (`app/room-client/voice-chain.ts`, a mesma função que
   `scripts/voice-bench.mjs` mede): "Desligado" = `inputGain → limiter`;
   "Padrão"/"Forte" = `inputGain → [nivelador] → highPass → RNNoise
   (processador próprio em AudioWorklet, voice-rnnoise-worklet.ts: limite de
   atenuação + gate guiado pelo VAD do RNNoise) → compressor → compensação
   do makeup → limiter`; depois `micMuteGain → destination`. Ver
   `.claude/docs/arquitetura.md#supressão-de-ruído-no-cliente-2026-10-28`.
3. **Desligado por padrão desde 2026-10-28** (`CLOUD_VOICE_ENHANCE_ENABLED = false`). Quando ligado, o perfil `"strong"` tenta primeiro o aprimoramento no backend (ver seção
   dedicada abaixo) em vez da RNNoise local: abre `VoiceEnhanceConnection`
   (`app/room-client/voice-enhance-connection.ts`) + os worklets de
   captura/playback (`voice-enhance-capture-worklet.ts`/
   `voice-enhance-playback-worklet.ts`). Se a conexão falhar ao abrir, ou cair/
   degradar durante a chamada (RTT alto, underruns), cai automaticamente para
   o caminho local de sempre (RNNoise + gate) — `shouldDegradeToLocal` é a
   decisão pura por trás disso.
4. `[SYMBOL:preferOpusAudioCodec]` coloca `audio/opus` no início das
   preferências do transceiver antes da primeira oferta (com fallback para a
   ordem nativa em navegadores antigos). `[SYMBOL:tuneMicEncoding]` fixa
   `maxBitrate = MIC_MAX_BITRATE_BPS` (96000) no `RTCRtpSender` via
   `setParameters` — chamado ao criar cada par novo e após cada `replaceTrack`.
   `[SYMBOL:enableOpusFec]` (`app/voice-settings.ts`, pura, testada em
   `tests/voice-settings.test.mjs`) ajusta a linha `a=fmtp` do Opus na
   descrição local (oferta/resposta da malha de voz) para garantir
   `useinbandfec=1` (DTX saiu em 2026-10-28) — não existe API JS própria para FEC do
   Opus, só ajuste de SDP; a função nunca lança e devolve o SDP intacto se
   não encontrar Opus, então uma negociação nunca quebra por causa disso.
5. Fallback: se a cadeia Web Audio falhar (ex.: `AudioWorklet`
   indisponível), volta para o stream nativo puro do navegador
   (`voiceSuppressionMode="browser"`).

Estados de `[SYMBOL:voiceSuppressionMode]`: `off | loading | rnnoise |
strong | cloud-enhanced | shaped | browser` (`"cloud-enhanced"` = perfil
"Forte" com o round-trip de aprimoramento no backend ativo; `"strong"` agora
também cobre o caso desse mesmo perfil rodando localmente, degradado). Todas
as constantes de tuning (frequências, dB, bitrate) vivem em
[`app/voice-settings.ts`](../../app/voice-settings.ts), testadas em
`tests/voice-settings.test.mjs`.

### Aprimoramento de voz no backend (perfil "Forte")

Exceção pontual à regra central, documentada em `CLAUDE.md` e
`.claude/docs/arquitetura.md#aprimoramento-de-voz-no-backend-perfil-forte`.
O backend NUNCA se torna relay/SFU da chamada — só aplica DeepFilterNet3 +
Silero VAD (`backend/VoiceEnhance*.cs`, ONNX Runtime) ao áudio do PRÓPRIO
microfone do usuário, num round-trip fechado, e devolve pro mesmo cliente.

- `[ENDPOINT:POST:/api/calls/{roomId}/voice-enhance/ticket]` — autenticado,
  exige `sessionId` de sinalização já ativo na sala, reserva capacidade
  (`VOICE_ENHANCE_MAX_SESSIONS`), devolve ticket de uso único.
- `[ENDPOINT:GET:/ws/calls/{roomId}/voice-enhance]` — WebSocket **binário**
  (não JSON), fora do backplane Redis (pipe 1:1 local à instância). Frame:
  cabeçalho de 8 bytes (`sequence`+`timestampMs`) + 1920 bytes PCM16LE mono
  48kHz (20ms); o servidor separa em 2 hops de 10ms, roda VAD+DeepFilterNet3
  e devolve com o cabeçalho ecoado. `sequence=0xFFFFFFFF` é o sinal de
  drenagem graciosa.
- Cliente: `app/room-client/voice-enhance-connection.ts`
  (`VoiceEnhanceConnection` + `shouldDegradeToLocal`, função pura) e os dois
  worklets de código-fonte próprio `voice-enhance-capture-worklet.ts`/
  `voice-enhance-playback-worklet.ts` (carregados via `Blob`+
  `URL.createObjectURL`, mesmo padrão de `app/desktop-capture-audio.ts` —
  `?url` do Vite não serve porque não transpila TS antes de expor a URL).
- Fallback: falha ao conectar → local imediato, sem retry. Queda/degradação
  durante a chamada → até 1 reconexão; se falhar de novo, degrada
  permanentemente pro resto da chamada.
- Nunca logado/gravado/persistido em nenhum ponto do pipeline, inclusive em
  caminhos de erro.
- Fora de escopo: remoção de outra voz ao fundo (BVC/"Background Voice
  Removal" da Krisp) — sem modelo aberto equivalente maduro hoje.

Na UI (`app/workspace-client.tsx`), os três perfis de `NoiseSuppressionProfile`
(`light|balanced|strong`) aparecem como um seletor de 3 modos — **Desligado /
Padrão / Forte** (`NOISE_SUPPRESSION_ORDER`/`_LABELS`/`_DESCRIPTIONS` em
`app/voice-settings.ts`) — tanto no menu rápido do microfone quanto na aba "Voz
e vídeo" das configurações; `setNoiseSuppressionMode` (menu rápido, chamada
enquanto em uma chamada ativa) e a edição direta de `settingsDraft` (aba de
configurações, aplicada pelo autosave debounced já existente) convergem para
`RoomClientHandle.applyVoiceSettings` → `enableMic`, que já fazia
`replaceTrack` sem renegociar. O `onClick` de cada botão do menu rápido lê o
modo por `event.currentTarget.dataset.mode` em vez de fechar sobre a variável
do `.map()` — fechar sobre o valor do laço numa chamada a uma função com
efeito colateral (`setVoiceSettings`/`localStorage`) nesse ponto específico do
arquivo faz o plugin do React Compiler (eslint) relatar falsos positivos de
pureza/refs/memoização em outros pontos do mesmo componente gigante; o padrão
por `dataset` evita esse gatilho sem precisar tocar no resto do arquivo.

`RoomClientHandle.getMicMonitorStream()` expõe a track processada (saída do
supressor já em uso na chamada, ou a crua se a cadeia própria não estiver
ativa) para o teste de microfone se ouvir — nunca cria uma segunda captura.
O teste de microfone (menu rápido) toca essa faixa num `<audio>` local só
quando "Ouvir minha voz processada" está marcado, com aviso para usar fones
(risco de eco), e religa automaticamente ao trocar de modo durante o teste
porque o efeito depende de `voiceSettings.noiseSuppression`/`noiseGate`. O
indicador de nível do teste (e a presença "quente" de voz) continuam medindo
o microfone **antes** do gate/RNNoise, de propósito — ver comentário em
`startMicrophoneMeter`/`enableMic` (`app/room-client.tsx`): medir depois do
gate faria uma voz baixa desaparecer da UI só porque o gate fechou.

## Soundboard (MyInstants)

`[MODULE:SOUNDBOARD]`. Qualquer participante toca um som do MyInstants
audivelmente pra todo mundo na chamada — pelo **mesmo** canal/track do
microfone, não uma track separada nem um broadcast SFU.

- Busca: `[ENDPOINT:GET:/api/myinstants/search]` (`q`+`page`) e
  `[ENDPOINT:GET:/api/myinstants/trending]` (`page`), ambos autenticados,
  `.RequireRateLimiting("media-search")`. MyInstants não tem API pública/
  JSON — `backend/MyInstantsService.cs` lê o HTML renderizado pelo próprio
  `myinstants.com` (`HtmlAgilityPack`), extraindo `id`/`título`/URL do MP3
  de cada `<div class="instant">`. Substituiu, em 2026-10-16, um wrapper de
  terceiro (`myinstants-api.vercel.app`) que ficou indisponível
  (`DEPLOYMENT_PAUSED`) — risco a monitorar: mudança no HTML do site quebra
  o parser (mitigado por `tests/backend/MyInstantsServiceTests.cs`, que
  trava a estrutura esperada, mas só é avisado numa mudança real se alguém
  rodar os testes depois). `HasNext` é heurística (página com ≥30 de 36
  resultados sugere que há mais, não é um campo real do servidor — o site
  usa scroll infinito, não paginação com metadado). Sem `IsConfigured`: não
  precisa de credencial.
- Bytes do MP3: reaproveita `[ENDPOINT:GET:/api/media/proxy]` já existente
  (`backend/MediaProxyService.cs`, cuja whitelist de `Content-Type` passou
  a aceitar `audio/mpeg`) — nunca aponta pro domínio do MyInstants
  diretamente no cliente, evitando problema de CORS no `decodeAudioData` e
  dispensando entrada nova na CSP (tudo passa pelo próprio domínio do
  backend, já liberado).
- Mistura: `app/room-client/soundboard.ts` — `fetchAndDecodeSound` busca e
  decodifica (cache por URL, nunca redecodifica o mesmo som);
  `playSoundboardSound` cria um `AudioBufferSourceNode` novo a cada toque e
  conecta num `GainNode` que alimenta **dois** destinos: `suppressor.
  destination` (o `MediaStreamAudioDestinationNode` que já alimenta a
  malha WebRTC — é assim que todo mundo ouve) e `ctx.destination` (saída
  de hardware local — quem tocou também ouve). Sons se sobrepõem livremente.
- **Mute não silencia o soundboard** (corrigido em 2026-10-16, era bug
  inicial): mutar o mic era feito via `track.enabled=false` na track toda
  — como o soundboard mistura na MESMA track, ficava mudo pra todo mundo
  junto com a voz. Agora o mute é um `GainNode` próprio (`micMuteGain`,
  entre `limiter` e `destination`, nos dois ramos da cadeia) que silencia
  só a contribuição do mic; `destination`/a track ficam sempre "enabled"
  quando há suppressor, e o soundboard conecta direto em `destination`,
  por fora desse gain — continua audível pros outros mesmo com o mic
  mutado (igual ao soundboard do Discord). `setMicrophoneMuted` só volta a
  usar `track.enabled` no fallback nativo (sem suppressor, sem gain).
- **Ponto crítico de correção**: `createVoiceSuppressor` recria o
  `AudioContext`/`destination` do zero em toda troca de perfil/microfone/
  degradação do aprimoramento de voz no servidor (ver seção "Captura de
  microfone" acima) — por isso `RoomClientHandle.playSoundboardSound`
  (`app/room-client.tsx`) lê `voiceSuppressorRef.current` DUAS vezes: uma
  pra decodificar (usa o `context` de então) e de novo, já depois do
  `await` da busca/decodificação, imediatamente antes de tocar — nunca usa
  a referência capturada antes do `await` pra misturar o som de verdade.
- Limitação conhecida: sem grafo Web Audio (fallback nativo do navegador,
  `voiceSuppressionMode === "browser"`), não há `destination` pra misturar
  — `playSoundboardSound` devolve `false` sem lançar.
- UI: botão próprio na barra permanente de controles de voz
  (`app/workspace-client.tsx`), fora da grade 2×2 de ações de mídia — abre
  popover com busca (mesmo padrão de debounce/`AbortController` do GIF
  picker) e sub-abas "Buscar"/"Em alta".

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
No navegador, `displayVideoConstraints()` pede até 1080p e usa 30 FPS por
padrão para reduzir a carga em jogos pesados; o modal permite optar por 60 FPS.
`captureFpsCeiling()` garante que o teto enviado ao WebRTC nunca ultrapasse
o escolhido, mesmo quando o navegador reporta uma taxa maior em `getSettings()`.
O limite é só da captura/transmissão; não altera o FPS do jogo.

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

### Autorrecuperação do transporte SFU

`CloudflareSfuSession` monitora `connectionstatechange`/
`iceconnectionstatechange` do seu `RTCPeerConnection` com o PoP da Cloudflare
e expõe fases tipadas (`onStateChange`: `connecting|connected|recovering|
failed|closed`) — um `disconnected` isolado vira só `"recovering"` por
`DISCONNECT_GRACE_MS` (4s, pode se recompor sozinho); só depois disso (ou de
um `failed` direto) vira `"failed"`. Um watchdog de quadro congelado
(`onFreeze`, a cada `FREEZE_POLL_MS`/3s via `getStats()`) só considera trava
real quando `framesDecoded` para de avançar **enquanto `bytesReceived`
continua chegando** (uma tela estática legítima também para de produzir
quadro sozinha — sem esse segundo sinal, isso virava reconstrução sucessiva
do SFU por um "problema" que não existe) e exige `FREEZE_MIN_CONSECUTIVE_STALLS`
(2) leituras seguidas confirmando, com tolerância de `FREEZE_STALL_MS` (15s,
não mais 7s). Também não roda com a aba em segundo plano
(`document.visibilityState === "hidden"`) nem quando a track já está
`muted`/`ended` (o listener de "ended" já cuida da remoção). A lógica de
decisão pura (classificar estado, avaliar amostra de congelamento) mora em
`app/room-client/sfu-recovery.ts`, sem import de `api-client.ts` — testável
isoladamente (`tests/sfu-recovery.test.mjs`) sem precisar de um
`RTCPeerConnection` real. Não confundir com
`app/room-client/sfu-recovery-controller.ts` (próximo parágrafo): aquele
decide **se** há problema; este decide **o que fazer**.

`RoomClient.beginSfuRecovery` reage às duas fontes acima delegando para
`SfuRecoveryController` (`app/room-client/sfu-recovery-controller.ts`) — uma
máquina de estados explícita por **época** (epoch), não por comparação de
referência de sessão: cada chamada a `begin()` incrementa a época, e todo
checkpoint assíncrono (antes/depois de esperar o backoff, antes/depois de
criar sessão) reconfere se a época ainda é a mesma antes de tocar em qualquer
estado — se não for (usuário cancelou, ou uma recuperação mais nova já
começou), a sessão que essa tentativa tiver criado é fechada e a chamada
simplesmente retorna. Isso corrige um bug real de uma versão anterior
(`tests/sfu-recovery-controller.test.mjs` trava a correção): comparar
`sfuSessionRef.current !== failedSession` a cada tentativa fazia a 2ª/3ª
tentativa serem abortadas silenciosamente assim que a 1ª zerava a ref, e uma
sessão parcialmente criada numa tentativa abortada nunca era fechada.

Cada tentativa (até 3, com backoff+jitter) fecha a sessão anterior, cria uma
nova (`ensureSfuSession`), republica a tela local se ainda estiver ativa
(mesmo `MediaStream`/`streamId` — **nunca reabre o seletor de tela**) e
ressubscreve todas as transmissões remotas que este cliente estava
assistindo — se `restore` falhar (publish/subscribe lança), a sessão recém-
criada é fechada antes de tentar de novo, nunca fica pendurada. A
republicação bem-sucedida anuncia o novo `sfuSessionId`/`sfuTracks` pelo
WebSocket (`sfu_media_state`) e pelo datachannel (`media_state`), com o
mesmo `streamId` de antes. `subscribeSfuBroadcast` detecta esse caso (mesmo
`broadcastId`, tracks diferentes) e faz uma **substituição no próprio objeto
`MediaStream`** (`removeTrack`/`addTrack`) em vez de criar uma transmissão
nova na matriz — o `<video>`/`<audio>` já vinculado continua tocando sem
religar `srcObject` e sem duplicar. `sfuRecoveryControllerRef.current.cancel()`
é chamado ao parar a transmissão (`stopCurrentScreen`) ou sair da chamada
(`closeVoiceMesh`), impedindo uma recuperação em voo de reaparecer depois.

Depois de esgotar as 3 tentativas de verdade, `onExhausted` remove qualquer
card de espectador que nunca foi ressubscrito (sem transmissão fantasma) e,
se a transmissão ativa era a própria (não de um espectador assistindo
alguém), **migra automaticamente para o fallback em malha**
(`publishScreenToMesh`, a mesma função usada quando o SFU nunca respondeu ao
começar a transmitir) — o usuário não precisa parar e transmitir de novo. A
captura local (tela) nunca é interrompida durante toda essa recuperação.

### Falha ao assinar UMA transmissão (`subscribeSfuBroadcast`)

`CloudflareSfuSession.subscribe()` espera a track remota aparecer via
`waitForTrack` (timeout de 10s) — pode estourar por uma corrida transitória
(a publicação do outro lado ainda propagando no Cloudflare Calls) sem que o
transporte em si esteja com problema. `subscribeSfuBroadcast` repete a MESMA
chamada uma vez (`subscribeSfuTracksWithRetry`,
`SFU_SUBSCRIBE_RETRY_DELAY_MS`) antes de desistir — repetir é seguro porque
as tracks que falharam nunca entraram em `subscribed`, então são pedidas do
zero. Se falhar de novo, só aciona `beginSfuRecovery` (fecha/recria a sessão
inteira) quando `sfu.connectionPhase === "failed"` — reagir a
`"connecting"/"recovering"` anteciparia a decisão que
`handleConnectionStateChange`/`DISCONNECT_GRACE_MS` já toma com mais
contexto. Com o transporte saudável, o problema é desta track específica (ex.:
o remetente parou antes da assinatura completar); fechar a sessão inteira
derrubaria as outras transmissões que este cliente já estava assistindo bem
por ela — bug corrigido depois de um relato em produção (logs "não convergiu"/
"Uncaught… A track do SFU não chegou a tempo").
`CloudflareSfuSession.subscribe()` também anexa um `.catch(() => {})` vazio
em cada promise de espera assim que ela é criada, só para marcá-la como
"tratada" cedo — o timeout de 10s roda em paralelo aos awaits de negociação
(`setRemoteDescription`/`createAnswer`/`setLocalDescription`/`renegotiate`) e
pode disparar antes do `Promise.all` que consome a rejeição de verdade mais
abaixo, o que o navegador já registrava como "uncaught (in promise)".

## Áudio da transmissão

Sempre `contentHint="music"` (não passa pelos filtros de voz — regra
verificada por teste em `tests/rendered-html.test.mjs`: "o áudio da tela
não pode passar pelos filtros de voz").

## Criação de peers e signaling

Ver [realtime.md](realtime.md) para o protocolo completo do WebSocket de
sinalização — incluindo a máquina de conexão por época
(`app/room-client/voice-signal-connection.ts`) que decide QUANDO a
sinalização está pronta e se uma reconexão é retomada ou é sessão nova
(`decideSessionResumption`). Isso é o que garante que `createVoiceMeshPeer`/
`offerToPeer` abaixo só rodem contra um roster que o backend já confirmou de
verdade, e que uma retomada legítima nunca dispare `closeVoiceMesh()` à toa.
Resumo do lado WebRTC:

- `[SYMBOL:createVoiceMeshPeer]` cria `RTCPeerConnection`, adiciona a track
  de microfone (com `tuneMicEncoding`), replica tracks de tela/câmera já
  ativas para o par novo, e liga `onicecandidate`/`ondatachannel`/`ontrack`/
  `onconnectionstatechange`/`oniceconnectionstatechange`.
- `[SYMBOL:offerToPeer]` cria o par, garante o datachannel de controle
  (`"concord-control"`, `ordered:true`) e manda a oferta. Se o WebSocket cair
  entre `setLocalDescription` e o envio, conserva a intenção; no próximo
  `signal_ready`, reenvia a oferta local já criada e rearma o watchdog.
- `[SYMBOL:renegotiatePeer]` executa em `signalingState==="stable"`; fora
  desse estado ou sem socket aberto, coalesce a intenção por peer e tenta de
  novo ao estabilizar/reconectar. É chamada ao iniciar/parar tela e webcam e
  quando um par novo abre canal durante transmissão ativa.
- `[SYMBOL:removeVoicePeer]` fecha datachannel+peer e limpa todos os `Map`/
  `Set` associados àquele `sessionId` (áudio, tracks remotas, timers
  pendentes, senders, anúncios de mídia).
- `[SYMBOL:armConnectivityWatchdog]` recria o `RTCPeerConnection` do zero se
  ele não voltar a `connected` dentro do prazo. Só faz isso se o WebSocket de
  sinalização estiver aberto **e** tiver ficado `ready` continuamente por pelo
  menos `SIGNAL_STABILITY_WINDOW_MS` (5s) — durante um blip curto do backend
  (ex.: reinício no Railway, sockets caindo com código 1006 poucos segundos
  depois de abrir), o socket "ready" momentâneo nunca dá tempo do ICE
  convergir, e recriar o peer nesse cenário só gera churn sem chance real de
  sucesso. Nesses casos a intenção fica pendente (`pendingRenegotiationRef`) e
  é retomada no próximo `signal_ready` que provar estabilidade — ver
  `signalReadySinceRef`/`onPhaseChange` e `iceRouteIsStable` em
  `connection-recovery.ts` (mesma função usada para a janela de estabilidade
  do ICE).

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
fim pelo WebSocket; se o socket estiver temporariamente fora, a fila
`SignalIntentQueue` conserva um `media_stop` explícito (a intenção mais nova
substitui qualquer anúncio anterior). Numa saída definitiva, essa parada não
vaza para a próxima sala. No fallback remove a track de cada peer
(`RTCRtpSender.replaceTrack(null)`/`removeTrack`), para o ciclo de tuning
de bitrate, para as tracks locais (`MediaStreamTrack.stop()`), avisa via
`media_state`/`screen_state` (datachannel), renegocia. `disposeVoiceSuppressor`
desconecta todos os nós Web Audio (`chain.disconnect()`, que também solta o estado do RNNoise no worklet), para as tracks de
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

A disponibilidade de uma faixa remota e a escolha do player são estados
separados. `media_state`/`sync_start` podem cadastrar tela, webcam ou sessão,
mas não tomam o foco do chat. Somente `[SYMBOL:requestLiveWatch]`, exposto ao
workspace como `RoomClientHandle.watchLive`, seleciona a fonte pedida; se a
track ainda estiver negociando, a intenção expira em 15 segundos. Quando a
fonte escolhida termina, o player fecha e volta ao chat em vez de alternar
automaticamente para outra transmissão.

Enquanto nenhuma fonte está selecionada, `live-source-trigger` expõe o
popover `live-source-picker`. Ele usa `MediaTile` para mostrar a prévia das
tracks remotas de tela/webcam já negociadas e `SourceTile` para a sessão
sincronizada; abrir o popover não altera o player, e cada item só é exibido
nele depois da ação local **Assistir**.
`RoomClientHandle.getLivePreview` expõe ao workspace somente a referência de
uma faixa já negociada, para uma prévia muda no popover externo; a função não
entra em chamada, não assina mídia nova e não altera a fonte selecionada.

| Controle | Local (por participante) | Sincronizado |
|---|---|---|
| volume de reprodução, PiP | ✅ local | — |
| tela cheia | ✅ local; abre o contêiner comum do player e possui fallback WebKit/iOS | — |
| play/pause/seek do vídeo direto | — | ✅ só o condutor emite, seguidores recebem |
| barra do player do YouTube | condutor tem `controls:1` (barra real do YouTube) | seguidor tem `controls:0`, nunca vira fonte |
| mudo/volume do próprio microfone | ✅ local | — |
| votação de pausa (sessão sincronizada) | — | ✅ espectadores votam pelo player; maioria simples via `vote_request`/`vote`/`vote_result` pausa o estado sincronizado |
| qualidade/perfil de tela compartilhada | ✅ local (quem compartilha escolhe) | orçamento de bitrate se adapta automaticamente por par |

## Dependências externas

Frontend: `@sapphi-red/web-noise-suppressor` (RNNoise WASM, import dinâmico).
Nenhuma outra lib de mídia de terceiro no cliente. Backend:
`Microsoft.ML.OnnxRuntime` para o aprimoramento de voz do perfil "Forte" —
modelos `DeepFilterNet3`/`Silero VAD` em `backend/VoiceEnhanceModels/`
(`.onnx`/`.bin`, não segredo, versionado no repo); a FFT do STFT é
implementação própria (`backend/VoiceEnhanceFft.cs`, ver arquitetura.md),
não depende de `MathNet.Numerics` (removida em 2026-10-14). Soundboard:
`HtmlAgilityPack` (pura managed) pra ler o HTML do `myinstants.com`
diretamente — nenhuma lib nova no cliente, a busca é só via backend
(`backend/MyInstantsService.cs`).

## Variáveis de ambiente

`[ENV:CLOUDFLARE_TURN_KEY_ID]`, `[ENV:CLOUDFLARE_TURN_API_TOKEN]`,
`[ENV:CLOUDFLARE_TURN_TTL_SECONDS]` (backend, TURN) e
`[ENV:CLOUDFLARE_SFU_APP_ID]`, `[ENV:CLOUDFLARE_SFU_APP_SECRET]` (backend,
SFU), `[ENV:VOICE_ENHANCE_MAX_SESSIONS]` (backend, teto de sessões
simultâneas de aprimoramento de voz, padrão conservador). Nenhuma env var ou
segredo do lado do cliente controla mídia.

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
`tests/sfu-recovery.test.mjs` cobre a decisão pura de recuperação do SFU
(classificar transporte, avaliar amostra de congelamento combinando frames +
bytes + múltiplas amostras), `tests/sfu-recovery-controller.test.mjs` cobre a
máquina de estados de retry por época (3 falhas reais esgotando as
tentativas, sucesso na 2ª tentativa fechando a sessão parcial da 1ª,
cancelamento fechando uma sessão criada tardiamente em vez de assumi-la) e
`tests/connection-recovery.test.mjs` cobre a recuperação de sinalização/ICE
do lado mesh (politeness, decisão de colisão de oferta, backoff, janela de
estabilidade, agregação de status, `decideSessionResumption`) e
`tests/voice-signal-connection.test.mjs` cobre a máquina de conexão da
sinalização por época em si (single-flight, descarte de tentativa obsoleta,
`onopen` nunca marca pronto, timeout de `signal_ready`) — ver
[realtime.md](realtime.md#reconexão) para o desenho completo — todos com
fakes simples, sem depender de `RTCPeerConnection` ou DOM reais.
`tests/voice-enhance-connection.test.mjs` cobre `shouldDegradeToLocal` e a
máquina de estados de `VoiceEnhanceConnection` (conexão/degradação/retomada)
com WebSocket fake, e `tests/backend/VoiceEnhanceTests.cs` cobre ticket,
`VoiceEnhanceCapacityLimiter` e o DSP puro (`VoiceEnhanceDsp.cs`) sem carregar
nenhum `.onnx` real (deliberado, mantém a suíte rápida).
`tests/cloudflare-sfu.test.mjs` mistura
os dois estilos: regex de
invariante para a classe `CloudflareSfuSession` em si (não é possível
importá-la dinamicamente em `node --test` porque `api-client.ts` usa sintaxe
TS — parâmetro de construtor público — que o "type-stripping" do Node não
executa; ver comentário no arquivo) e comportamento real só para a lógica
pura extraída. `tests/rendered-html.test.mjs` trava por regex dezenas de
invariantes desse código (ex.: highpass rodando para todos os perfis, TURN
nunca vazando segredo). Ver [testing.md](testing.md).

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
- Aprimoramento de voz no backend: CPU compartilhada no Railway, sem GPU —
  `VOICE_ENHANCE_MAX_SESSIONS` precisa de calibração real sob carga, não só
  teórica. Normalização de features e lookahead do DeepFilterNet3 ainda não
  foram validados bit-a-bit contra o checkpoint PyTorch original (lacuna
  conhecida). Round-trip soma latência (lookahead do modelo + rede + jitter
  buffer) ao caminho de voz quando ativo.
