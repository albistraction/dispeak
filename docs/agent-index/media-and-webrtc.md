# Mídia e WebRTC — voz, tela, webcam, sincronia de player

`[MODULE:VOICE]` `[MODULE:SCREEN_SHARE]` `[MODULE:MEDIA]` `[MODULE:PLAYBACK_SYNC]`

## Responsabilidade

Tudo relacionado a captura, processamento e transporte de mídia em tempo
real. **Regra central do projeto**: o backend nunca vê bytes de vídeo/tela de
chamada — só sinaliza (ver [realtime.md](realtime.md)), emite credenciais
TURN efêmeras e autentica a negociação do SFU. Sem exceções: nem o áudio do
microfone passa pelo backend (o round-trip de aprimoramento do perfil
"Forte" foi removido em 2026-10-29). Concentrado quase inteiro em
[`frontend/app/room-client.tsx`](../../frontend/app/room-client.tsx), com apoio de
`voice-settings.ts`, `screen-capture.ts`, `screen-quality.ts` e
`playback-sync.ts`.

## Topologia híbrida: mesh P2P + SFU de tela

A voz continua em malha (`RTCPeerConnection` por par). Tela, áudio da tela e,
desde o [ADR 0003](../adr/0003-simulcast-e-webcam-pelo-sfu.md), a webcam usam `[SYMBOL:CloudflareSfuSession]`: uma única conexão WebRTC do
transmissor ao PoP da Cloudflare, e cada espectador assina as tracks pelo
SFU. O upload do transmissor deixa de crescer com o número de espectadores.
Se `CLOUDFLARE_SFU_APP_ID`/`_APP_SECRET` estiverem ausentes ou a negociação
falhar, `[SYMBOL:publishScreenTransport]` (e `publishCameraTransport`) volta automaticamente ao mesh.
Tudo o que passa pelo SFU sai cifrado ponta a ponta ([ADR 0004](../adr/0004-criptografia-ponta-a-ponta-no-sfu.md),
seção "Criptografia ponta a ponta no SFU" abaixo). Visão para humanos, auditoria de 2026-11-09 e
troubleshooting: [`docs/transmissao.md`](../transmissao.md).

## Captura de microfone

Pipeline em `enableMic`/`microphoneConstraints`/`createVoiceSuppressor`
(`frontend/app/room-client.tsx`):

1. `getUserMedia` com `echoCancellation` e o que `nativeMicProcessing`
   (`frontend/app/voice-settings.ts`) decide para `noiseSuppression`/`autoGainControl`
   nativos (nunca dois supressores; "Desligado" sem supressor nenhum),
   `channelCount:1`, `sampleRate:{ideal:48000}`.
2. Cadeia Web Audio montada por `buildVoiceChain`
   (`frontend/app/room-client/voice-chain.ts`, a mesma função que
   `frontend/scripts/voice-bench.mjs` mede): "Desligado" = `inputGain → limiter`;
   "Padrão"/"Forte" = `inputGain → [nivelador] → highPass → RNNoise
   (processador próprio em AudioWorklet, voice-rnnoise-worklet.ts: limite de
   atenuação + gate guiado pelo VAD do RNNoise) → compressor → compensação
   do makeup → limiter`; depois `micMuteGain → destination`. Ver
   `.claude/docs/arquitetura.md#supressão-de-ruído-no-cliente-2026-10-28`.
3. `[SYMBOL:preferOpusAudioCodec]` coloca `audio/opus` no início das
   preferências do transceiver antes da primeira oferta (com fallback para a
   ordem nativa em navegadores antigos). `[SYMBOL:tuneMicEncoding]` fixa
   `maxBitrate = MIC_MAX_BITRATE_BPS` (96000) no `RTCRtpSender` via
   `setParameters` — chamado ao criar cada par novo e após cada `replaceTrack`.
   `[SYMBOL:enableOpusFec]` (`frontend/app/voice-settings.ts`, pura, testada em
   `tests/voice-settings.test.mjs`) ajusta a linha `a=fmtp` do Opus na
   descrição local (oferta/resposta da malha de voz) para garantir
   `useinbandfec=1` (DTX saiu em 2026-10-28) — não existe API JS própria para FEC do
   Opus, só ajuste de SDP; a função nunca lança e devolve o SDP intacto se
   não encontrar Opus, então uma negociação nunca quebra por causa disso.
4. Fallback: se a cadeia Web Audio falhar (ex.: `AudioWorklet`
   indisponível), volta para o stream nativo puro do navegador
   (`voiceSuppressionMode="browser"`).

Estados de `[SYMBOL:voiceSuppressionMode]`: `off | loading | rnnoise |
strong | shaped | browser`. Todas
as constantes de tuning (frequências, dB, bitrate) vivem em
[`frontend/app/voice-settings.ts`](../../frontend/app/voice-settings.ts), testadas em
`tests/voice-settings.test.mjs`.

## Soundboard (MyInstants)

`[MODULE:SOUNDBOARD]`. Qualquer participante toca um som do MyInstants
audivelmente pra todo mundo na chamada — pelo **mesmo** canal/track do
microfone, não uma track separada nem um broadcast SFU.

- Busca: `[ENDPOINT:GET:/api/myinstants/search]` (`q`+`page`) e
  `[ENDPOINT:GET:/api/myinstants/trending]` (`page`), ambos autenticados,
  `.RequireRateLimiting("media-search")`. MyInstants não tem API pública/
  JSON — `backend/Integrations/MyInstantsService.cs` lê o HTML renderizado pelo próprio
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
  (`backend/Integrations/MediaProxyService.cs`, cuja whitelist de `Content-Type` passou
  a aceitar `audio/mpeg`) — nunca aponta pro domínio do MyInstants
  diretamente no cliente, evitando problema de CORS no `decodeAudioData` e
  dispensando entrada nova na CSP (tudo passa pelo próprio domínio do
  backend, já liberado).
- Mistura: `frontend/app/room-client/soundboard.ts` — `fetchAndDecodeSound` busca e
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
  mutado. `setMicrophoneMuted` só volta a
  usar `track.enabled` no fallback nativo (sem suppressor, sem gain).
- **Ponto crítico de correção**: `createVoiceSuppressor` recria o
  `AudioContext`/`destination` do zero em toda troca de perfil/microfone
  (ver seção "Captura de microfone" acima) — por isso `RoomClientHandle.playSoundboardSound`
  (`frontend/app/room-client.tsx`) lê `voiceSuppressorRef.current` DUAS vezes: uma
  pra decodificar (usa o `context` de então) e de novo, já depois do
  `await` da busca/decodificação, imediatamente antes de tocar — nunca usa
  a referência capturada antes do `await` pra misturar o som de verdade.
- Limitação conhecida: sem grafo Web Audio (fallback nativo do navegador,
  `voiceSuppressionMode === "browser"`), não há `destination` pra misturar
  — `playSoundboardSound` devolve `false` sem lançar.
- UI: botão próprio na barra permanente de controles de voz
  (`frontend/app/workspace-client.tsx`), fora da grade 2×2 de ações de mídia — abre
  popover com busca (mesmo padrão de debounce/`AbortController` do GIF
  picker) e sub-abas "Buscar"/"Em alta".

## Webcam

`toggleCamera`/`stopCamera`. `getUserMedia({video: true, audio:false})` →
`applyConstraints` para 1280×720/30fps → `contentHint="motion"`. Sem nenhum
processamento de imagem. `publishCameraTransport` publica pelo SFU quando ele
existe (`CAMERA_VIA_SFU`; teto `CAMERA_MAX_BITRATE_BPS` 2,5 Mbps, simulcast
`f`/`h`, `degradationPreference: "balanced"`), anuncia por `media_state`
(datachannel) e `sfu_media_state` (`kind: "camera"`, WebSocket). Sem SFU, se a
publicação falhar ou quando a sessão cai (`beginSfuRecovery`, `closeVoiceMesh`),
a webcam vai para a malha (`publishCameraToMesh` → `addCameraTrackToMeshPeer`,
que também aplica `tuneCameraEncoding`: 2,5 Mbps, prioridade média, abaixo da
voz) — sem desligar a câmera. Quem assiste a webcam pelo SFU não usa o buffer de
1 s da tela (`jitterBufferMs: null`). Espectador que não consegue assinar pede
`request_mesh_fallback` com o `streamId` da webcam, e quem transmite a adiciona
só naquele par. Lip-sync: a voz vai pela malha e a webcam pelo SFU, conexões
diferentes (ver ADR 0003).

## Compartilhamento de tela

`shareScreen()`: exige estar na sala de voz com a sessão já confirmada (a sinalização pode estar reconectando).
`getDisplayMedia` com opções extra não padronizadas
(`monitorTypeSurfaces`, `preferCurrentTab`, `selfBrowserSurface`,
`surfaceSwitching`, `systemAudio`, `windowAudio` — tipo local
`ConcordDisplayMediaOptions`). Áudio da aba usa
`displayAudioConstraints()` de
[`frontend/app/screen-capture.ts`](../../frontend/app/screen-capture.ts), que pede
`restrictOwnAudio: false` de propósito (2026-11-10): no Windows o Chromium/Brave
excluía o navegador inteiro do loopback e o som de outra aba/janela dele chegava
mudo. Em janela/tela inteira as vozes da chamada vão junto (o aviso e o diálogo
mandam usar fone, `shareAudioIncludesCallVoices`); em aba, só a aba.
No navegador, `displayVideoConstraints()` pede até 1080p e usa 30 FPS por
padrão para reduzir a carga em jogos pesados; o modal permite optar por 60 FPS.
`captureFpsCeiling()` garante que o teto enviado ao WebRTC nunca ultrapasse
o escolhido, mesmo quando o navegador reporta uma taxa maior em `getSettings()`.
O limite é só da captura/transmissão; não altera o FPS do jogo.

`applyScreenContentHints`: vídeo com `contentHint` `"motion"` (perfil jogo)
ou `"detail"` (perfil nitidez); áudio sempre `"music"`.

No Dispeak Desktop, a origem nativa usa DXGI Desktop Duplication, recorte,
redução e conversão BGRA→NV12 (BT.709 limitado) no video processor D3D11 antes
da leitura GPU→CPU, para o Chromium não converter na CPU antes do encoder de
hardware (fallback BGRA quando o driver não aceita). A leitura usa um anel de staging com
`Map` sem espera numa thread MMCSS de prioridade de GPU alta, para não
engasgar com um jogo saturando GPU e CPU. Shared buffers entregam NV12 (ou BGRA)/PCM ao
WebView2 sem base64, e o vídeo vai em 3 slots com seq-lock. A faixa nativa usa `contentHint="motion"` e
`degradationPreference="maintain-framerate"`, inclusive no perfil de
nitidez, para o jogo não virar uma sequência de quadros estáticos. Detalhes e
o limite residual GPU→CPU estão em [desktop.md](desktop.md).

### Orçamento de upload (fallback em malha)

De [`frontend/app/screen-quality.ts`](../../frontend/app/screen-quality.ts): perfil `clarity`
(32 Mbps totais, piso 3 Mbps, teto 8 Mbps por fluxo) e `game` (16 Mbps
totais, piso 1.5, teto 4.5). `screenEncodingFor(peerCount, fractionLost,
profile)` divide o orçamento pelo número de pares e **penaliza só quem está
perdendo pacote** (lido de `remote-inbound-rtp` a cada ciclo). Aplicado via
`applyScreenEncoding`/`tuneScreenSenders`, com `priority`/
`networkPriority:"high"` e fallback se o navegador rejeitar esses campos.
`degradationPreference:"maintain-framerate"` — sob pressão, cai resolução
em vez de travar o movimento.

No SFU, `frontend/app/cloudflare-sfu.ts` publica vídeo com o teto calculado pelo perfil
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
`frontend/app/room-client/sfu-recovery.ts`, sem import de `api-client.ts` — testável
isoladamente (`tests/sfu-recovery.test.mjs`) sem precisar de um
`RTCPeerConnection` real. Não confundir com
`frontend/app/room-client/sfu-recovery-controller.ts` (próximo parágrafo): aquele
decide **se** há problema; este decide **o que fazer**.

`RoomClient.beginSfuRecovery` reage às duas fontes acima delegando para
`SfuRecoveryController` (`frontend/app/room-client/sfu-recovery-controller.ts`) — uma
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

Cada tentativa fecha a sessão anterior, cria uma nova e **republica** a tela
local se ainda estiver ativa (mesmo `MediaStream`/`streamId` — **nunca reabre
o seletor de tela**). A republicação é a unidade da recuperação: se ela falhar,
a sessão recém-criada é fechada antes de tentar de novo. A **reassinatura**
das transmissões alheias vem depois, em `onRecovered`, uma a uma
(`subscribeSfuBroadcast`), e a falha de uma assinatura alheia nunca desfaz a
republicação (antes as duas coisas eram uma unidade só, e uma transmissão
alheia morta derrubava a minha). A republicação bem-sucedida anuncia o novo
`sfuSessionId`/`sfuTracks` pelo WebSocket (`sfu_media_state`) e pelo
datachannel (`media_state`), com o mesmo `streamId` de antes.
`subscribeSfuBroadcast` detecta esse caso (mesmo `broadcastId`, tracks
diferentes) e faz uma **substituição no próprio objeto `MediaStream`**
(`removeTrack`/`addTrack`) em vez de criar uma transmissão nova na matriz.
`sfuRecoveryControllerRef.current.cancel()` é chamado ao parar a transmissão
(`stopCurrentScreen`) ou sair da chamada (`closeVoiceMesh`).

### Persistência da transmissão (2026-11-01)

Sintoma corrigido: a UI dizia "ao vivo", o SFU dava erro e o cliente nunca
republicava — quem assistia ficava sem imagem e quem transmitia não sabia.

- **Recuperação da SESSÃO** (`beginSfuRecovery` → `SfuRecoveryController`)
  tem sempre teto curto: 3 tentativas (800 ms → 6 s). Enquanto ela corre,
  `sfuSessionPromiseRef` segura quem precisa de uma sessão (assinar a
  transmissão de outra pessoa) — por isso a espera é limitada. Quem só assiste:
  esgotou, as telas assistidas voltam para a capa "Assistir transmissão".
- **Quem transmite**: cada tentativa da recuperação republica a tela. Depois de
  `SCREEN_MESH_BRIDGE_AFTER_ATTEMPTS` (2) tentativas sem SFU abre uma **ponte
  P2P** (`startScreenMeshBridge`); esgotadas as 3, a vez passa para a
  **republicação contínua** (`scheduleScreenPublishRetry`, backoff de 1 s a
  30 s com jitter, `SCREEN_RECOVERY_BACKOFF` em
  `frontend/app/room-client/call-connection-state.ts`), que tenta por minutos sobre uma
  sessão já resolvida, **sem segurar a sessão de ninguém** (`screenRepublishStep`
  espera se uma recuperação de sessão estiver em voo, em vez de publicar em
  paralelo). Quando o SFU volta, `retireScreenMeshBridge` mantém a ponte por
  `SCREEN_BRIDGE_HANDOFF_MS` (6 s, para quem assiste trocar de faixa sem ficar
  sem imagem; timer em `screenBridgeRetireTimerRef`, limpo por
  `stopCurrentScreen`/`closeVoiceMesh`) e só então desfaz os senders marcados
  como ponte (`screenMeshBridgeSessionsRef`) do MESMO stream — o fallback pedido
  por um espectador (`request_mesh_fallback`) e uma transmissão nova não são
  desfeitos pela ponte. Sem SFU configurado no deploy, a malha deixa de ser ponte e vira o
  transporte (`settleScreenOnMesh`).
- **Volta ao SFU de quem assiste** (`frontend/app/room-client/sfu-return.ts`, desde
  2026-11-10): todo `request_mesh_fallback` agenda `scheduleSfuReturn`, que assina
  de novo pelo SFU (`subscribeSfuBroadcast(..., { returningFromMesh: true })`) com
  espera de 5 s dobrando até 60 s, enquanto a pessoa assistir (as 3 primeiras tentativas valem mesmo antes de a imagem chegar, `SFU_RETURN_GRACE_ATTEMPTS`; uma volta que encontra outra assinatura em andamento reagenda; sessão SFU recuperada chama a volta na hora); uma falha na volta não
  pede P2P de novo. Ao conseguir, manda `release_mesh_fallback` pelo datachannel e
  quem transmite tira a cópia P2P desse par, só com a própria publicação SFU de pé e
  sem ponte aberta. Uma cópia P2P que chega atrasada para uma transmissão que já
  toca pelo SFU (`keepSfuOverMesh`) não substitui o SFU e também é solta. Antes, o
  espectador ficava no P2P até o fim da transmissão.
- **Época de publicação** (`screenPublishEpochRef`, `screenPublishStillCurrent`):
  toda tentativa de publicar a tela (inicial, nova tentativa, recuperação,
  republicação depois de sessão nova) e toda parada/fechamento da malha
  invalidam as anteriores; depois de cada `await` a tentativa confere se ainda é
  a vigente e, se não, desfaz o que publicou (`unpublish`) em vez de produzir uma
  segunda publicação. `republishScreenForNewSession` também confere a sessão de
  voz que a disparou.
- **Desistência explícita** (`failScreen`): sem SFU e sem ponte entregando por
  `SCREEN_RECOVERY_GIVE_UP_MS` (3 min), ou a chamada ficou sem sinalização por
  mais de 60 s — `stopCurrentScreen(true)` + toast de erro + selo "Falhou" no
  dock por 30 s. Nunca "ao vivo" mentindo; nunca o antigo "Transmissão migrada
  para P2P" com zero pares. Sem SFU no deploy e sem pares (ou sozinho na DM
  antes de o par conectar) o selo é "Ao vivo" com a dica "ninguém está
  recebendo ainda", não "Recuperando".
- **Vigia do envio** (`evaluateOutboundStall`/`readOutboundProbe` em
  `stream-health.ts`, chamado por `checkOutboundStall` dentro de
  `tuneScreenSenders`): o watchdog de congelamento da sessão só olha o que ela
  RECEBE. Para quem só transmite, o único sinal inequívoco é **pacotes de vídeo
  saindo** (`outbound-rtp.packetsSent` andando) **sem o SFU confirmar nada**
  (`remote-inbound-rtp.roundTripTimeMeasurements` parado) por 10 s, com a faixa
  viva, ligada e não mutada. Envio parado não é falha (PDF estático com
  `contentHint` "detail" — o Chrome entra em "zero-hertz" e para de emitir —,
  captura nativa pausada ou minimizada); os dois parados ficam com o transporte
  (`connectionstatechange`). Entre episódios há um freio
  (`stepOutboundRecoveryGate`): no máximo uma recuperação por janela, que começa
  em 60 s e dobra até 16 min. Revisão de 2026-11-01: a versão anterior disparava
  com só os pacotes parados e virava um laço que fechava a sessão compartilhada
  a cada 10–15 s.
- **Publicação inicial que falha** não fecha a sessão SFU compartilhada que a
  pessoa está assistindo. Sessão morta (`code` `sfu_session_invalid` ou
  transporte `failed`) que ainda servia transmissões assistidas vira
  `beginSfuRecovery` (recria e reassina); morta sem nada assistido é fechada;
  viva, fica. A tela vai pela ponte P2P e a republicação contínua tenta de novo.
- **Fechamento da sessão**: `CloudflareSfuSession.close()` chama
  `DELETE /api/calls/{roomId}/sfu/sessions/{sessionId}` (melhor esforço), que
  apaga o registro no backplane em vez de deixá-lo até o TTL.
- **Registro do proxy perdido** (restart do backend sem Redis, TTL — ver
  `SfuSessionRegistry` abaixo): `CloudflareSfuSession.request` transforma o 400
  com `code` em `SfuProxyError` (`classifySfuProxyError` em `sfu-recovery.ts`,
  com o texto pt-BR como rede de segurança para backend antigo). Em quem
  **transmite**, `session-invalid` chama `beginSfuRecovery`. Em quem
  **assiste**, `remote-track-unavailable` manda `[EVENT:sfu_republish_request]`
  (1:1 pelo WebSocket, ver [realtime.md](realtime.md)) a quem transmite, no
  máximo uma vez a cada `SFU_REPUBLISH_REQUEST_COOLDOWN_MS` (8 s) por
  transmissão; quem transmite reanuncia a publicação atual se o pedido citar
  outra `sfuSessionId` (o espectador tinha faixas velhas) ou recupera a sessão
  e republica. `session-invalid` na sessão do espectador recria a sessão dele.
  Erros tipados não são repetidos por `subscribeSfuTracksWithRetry`.
- `classifyTransportState` avalia `failed` antes de `connected` (DTLS falhou
  com o ICE ainda conectado era tratado como saudável).
- `subscribe()` faz rollback de SDP (`have-remote-offer`) quando a resposta
  falha no meio — antes, a sessão ficava inutilizável até ser recriada.
- `signal_ready` **sem retomada** (sessionId nova): a sessão SFU antiga morre
  com a malha (`closeVoiceMesh({ keepSignalIntents: true })`), o anúncio de
  tela pendente é descartado, `screenSignalStateRef` é limpo, as demais
  intenções saem DEPOIS da decisão de retomada e a tela é **republicada de
  propósito** (`republishScreenForNewSession`, disparado antes de ofertar aos
  pares para `createVoiceMeshPeer` não pendurar a tela na malha em silêncio).
- O `catch` de `startDesktopGameCapture` chama `stopCurrentScreen(true)` e
  `bridge.stopGameCapture()` (antes deixava a captura nativa rodando e a UI
  "transmitindo" depois de uma falha de publicação).
- Rate limit `sfu` (180/min por IP): uma tentativa de recuperação custa ~2
  requisições (sessão + publicação) mais 2 por transmissão reassinada; com o
  backoff até 30 s e os cooldowns de 8 s, uma sala pequena fica bem abaixo do
  teto. A corrida com `ensureSfuSession` continua resolvida pela promise
  compartilhada (`sfuSessionPromiseRef`).

**`SfuSessionRegistry` no backplane (ARQ-08).** O registro que autoriza o
proxy (dono, sala e tracks publicadas de cada sessão do Cloudflare) saiu do
`ConcurrentDictionary` do processo para o `IVoiceRealtimeBackplane`
(`RegisterSfuSessionAsync`/`TouchSfuSessionAsync`/`AddSfuPublishedTracksAsync`/
`RemoveSfuPublishedTracksAsync`; chaves `concord:sfu:session:v1:*` e
`concord:sfu:tracks:v1:*` no Redis), com TTL de 6 h renovado a cada uso (renovação atômica que confere a sala antes — script Lua no Redis) — toda
operação do dono e toda assinatura de um espectador às tracks dele (quem
transmite não fala com o backend enquanto a mídia flui). Com `REDIS_URL` o
registro sobrevive a restart/deploy e vale em todas as réplicas; sem Redis, o
backplane em memória mantém o comportamento de instância única e a
recuperação acima (códigos `sfu_session_invalid`/`sfu_track_unavailable`)
cobre o restart. Só identificadores opacos — nunca SDP nem mídia.

A máquina de estados da chamada (`frontend/app/room-client/call-connection-state.ts`)
expõe a camada da tela (`idle|starting|live|recovering|mesh-fallback|stopped`)
e o dock mostra o selo ("Ao vivo", "Recuperando", "Ao vivo · P2P", "Falhou") —
ver [realtime.md](realtime.md#reconexão).

### Selo "Ao vivo" ao lado do nome (fantasma corrigido em 2026-12-02)

A sidebar mostra o selo quando `member.screenSharing` ou `syncSession && syncSessionConductor`
(local: `mediaState.screen`/`mediaState.movie && movieConductor`). Ele ficava ligado depois do fim
da transmissão por transições perdidas; agora:

- A verdade local é **intenção + faixa viva** (`screenIsLive`/`screenLivenessAction` em
  `frontend/app/room-client/media-presence.ts`); `presence_update` e `heartbeat` usam
  `localMediaPresence()`.
- O `ended` da faixa da tela é ligado (`watchScreenTrackEnd`) logo ao guardar o stream, antes de
  qualquer `await` da publicação, em `shareScreen` e em `publishCapturedScreenStream` (a captura
  nativa do desktop nem ligava). Depois do `await`, `screenTrackEndedDuringPublish` para se a faixa
  já tiver morrido.
- `stopCurrentScreen` zera o stream, a intenção e manda a presença sem tela **antes** dos `await`
  (parar a captura nativa, desanunciar no SFU); uma segunda parada concorrente vira no-op.
- Início, fim e troca de condutor da sessão sincronizada mandam a presença na hora
  (`sendMediaPresence`), sem depender do medidor do microfone.
- O `heartbeat` da sinalização (5 s) leva `media` com o estado verdadeiro; o backend corrige a
  divergência (ver [realtime.md](realtime.md#formato-das-mensagens)). No mesmo tick, intenção com
  faixa encerrada para a transmissão.
- `voiceMemberFromPeer` repassa `syncSession`/`syncSessionConductor` do `presence_state` (antes o
  `??` de `upsertRealtimePresence` congelava o último valor), e `reconcileVoiceRosterSnapshot`
  (`frontend/app/workspace-client/voice-roster.ts`) não sobrescreve mais um push da mesma sessão que
  chegou durante o GET: os membros do snapshot entram com `receivedAt = fetchStartedAt`.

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

## Simulcast no SFU (ADR 0003)

`publish()` manda duas codificações para vídeo quando recebe
`simulcastLow`: `f` (a mesma de sempre: teto, cadência e resolução do
perfil — nunca reduzidos) e `h`, a reserva calculada por `simulcastLowLayer`
(`frontend/app/screen-quality.ts`): texto (Nitidez) = resolução cheia a `SIMULCAST_TEXT_FPS` (8),
movimento (Jogo, captura nativa, webcam; `screenIsMotion`) = metade da resolução
na mesma cadência; teto barato (20–25 % da cheia) para não roubar upload da
cheia, já que o WebRTC enche as camadas de baixo primeiro. O descritor só leva `simulcast: true` se
o navegador manteve as duas. Quem assiste pede `preferredRid: "f"` com
`priorityOrdering: "none"` (o SFU não desce sozinho pela banda) e
`ridNotAvailable: "asciibetical"` (cai na `h` se a `f` sumir). Quem troca de
camada é o espectador, com histerese: `[SYMBOL:stepSfuLayer]`
(`frontend/app/room-client/sfu-layer.ts`), uma leitura por segundo em
`CloudflareSfuSession.pollLayerSelection`, pedido por `setPreferredLayer` →
`PUT …/tracks/update` (adendo de 2026-11-11 ao ADR 0003; antes o SFU deixava
o espectador na `h` com a `f` estável). Congelamento só conta como problema
com perda ou NACK no mesmo segundo (`sfuLayerTrouble`): tela parada de quem
transmite gera "congelamento" sem rede ruim. `applyScreenEncoding` reajusta a
camada `h` junto com a cheia. Desligar: `SFU_SIMULCAST_LAYERS = 1`.

O log da transmissão (`stream-log.ts`, "Copiar log" no painel de depuração)
traz campos por camada no envio (`fRes`, `fEnc`, `fKbps`, `fTgtKbps`, `fLim`,
`fResChg`, `fActive`, `fImpl`, `fHw`, idem `h…`, mais `availKbps` e `ceilKbps`)
e, em quem assiste, `res`, `resChg`, `key`, `rid` (quando exposto) e
`availInKbps`. O som da própria tela entra em campos `a*` na linha de envio (ver a tabela em
[`docs/transmissao.md`](../transmissao.md#como-ler-o-relatório)). O teto pelo upload (`stepUploadCeiling`) compara a estimativa
com o envio somado das camadas (`sentKbpsAllLayers`).

## Criptografia ponta a ponta no SFU (ADR 0004)

`frontend/app/room-client/e2ee.ts`. Cada `CloudflareSfuSession` criada com o `E2eeKeyStore` da
chamada sobe um worker (`E2EE_WORKER_SOURCE`, string JS carregada por Blob) e
liga uma transformação a cada sender publicado (cifra) e a cada receiver
assinado (decifra) — `RTCRtpScriptTransform`, ou `createEncodedStreams` com
`encodedInsertableStreams` no Chromium antigo. AES-GCM 128 por quadro; ficam em
claro só os bytes que o RTP e o SFU leem (cabeçalho NAL e início do slice header
no H.264, SPS/PPS, cabeçalho do VP8, TOC do Opus), autenticados como AAD. O
H.264 cifrado passa por *emulation prevention*. Chaves: `sendE2eeKeys` em cada
datachannel que abre, `rotateE2eeKey` em `peer_left` (chave nova vai antes,
vale depois de `E2EE_ROTATION_DELAY_MS`), `e2ee_key_request` quando uma faixa
chega com chave desconhecida. Quadro sem chave, que não autentica, ou em claro
numa faixa cifrada é descartado — nunca exibido. Navegador sem Encoded
Transform: `CloudflareSfuSession.create` devolve `null` e o cliente age como num
deploy sem SFU (malha, já ponta a ponta). Desligar: `SFU_E2EE_ENABLED = false`.

## Áudio da transmissão

Sempre `contentHint="music"` (não passa pelos filtros de voz — regra
verificada por teste em `tests/rendered-html.test.mjs`: "o áudio da tela
não pode passar pelos filtros de voz").

Do lado de quem assiste (2026-11-09): cada tela de outra pessoa que está sendo
vista toca num `<audio>` próprio (`screenAudiosRef`, um por transmissão,
criado/solto por `syncScreenAudios`/`attachScreenAudio` em `room-client.tsx`);
os `<video>` são sempre mudos, então a mesma tela nunca toca duas vezes, esteja
ampliada, na grade, em outra janela ou no miniplayer. "Sendo vista" =
`audibleScreenIds`: a ampliada, todas as assistidas na grade, as abertas em
outra janela, a do miniplayer e a do Picture-in-Picture do player (2026-11-11:
com o palco fechado ela era solta e o PiP, de vídeo sempre mudo, ficava sem som
nenhum). O volume é por transmissão (pessoa+tipo,
`room-client/stream-volume.ts`, chave `dispeak-stream-volumes`); sem valor
próprio vale o volume único antigo (`dispeak-screen-volume`), que continua
sendo o do player da sessão sincronizada.

Controle de áudio da tela (2026-11-10, como no Fluxer): a barra do controlador
não existe mais na transmissão de tela (palco, janela separada); o áudio é a pílula
`room-client/stream-audio-control.tsx` — alto-falante + slider horizontal que abre
no hover/foco/toque, sempre visível quando a tela está muda ou o autoplay foi
bloqueado ("Ativar áudio"), e menu de contexto (botão direito na tela, tecla Menu
ou Shift+F10) com "Mutar transmissão" e o volume, por portal no `<body>`. O mudo
vale para a sessão da página (chave por pessoa, sobrevive à troca SFU↔P2P e à
republicação) e **nunca é gravado**: `dispeak-stream-volumes` guarda o último
volume audível (o 0 salvo fazia toda transmissão daquela pessoa nascer muda nas
próximas sessões — só o PiP trazia o som). Desmutar o `<video>` do palco pelo PiP do
navegador vira mudo/desmudo da transmissão. Desde 2026-11-11 a tela do player
ampliado toca pelo próprio `<video>` do player (`screenSoundOnPlayer` /
`applyPlayerSound`), com o volume e o mudo da transmissão, e o `<audio>` separado
fica só para as telas fora do player (no Dispeak Desktop o `<audio>` da tela
ampliada não tocava). Sempre um caminho só por tela; se o autoplay estiver
bloqueado, o vídeo segue mudo e "Ativar áudio" libera. O "Copiar log" da tela de
outra pessoa traz o som por segundo (campos `a*`, `screenAudioFields`). Só
`NotAllowedError` acende "Ativar áudio"; o `AbortError` da troca de `srcObject` não.
O YouTube de quem não conduz (`controls: 0`) ganha a mesma pílula, com volume
local pela IFrame API (`room-client/youtube-volume.ts`, `dispeak-youtube-volume`),
sem sinalização.

## Assistir várias transmissões, outra janela e miniplayer (2026-11-09)

Apresentação só — nenhum caminho novo de rede ou mídia (ARQ-01 intacto; trava
em `tests/stream-popout.test.mjs`).

- **Controlador único** (`room-client/media-controller.tsx`, regras em
  `media-controller-state.ts`): cada transmissão tem um controlador só —
  nome, volume (alto-falante com slider **vertical** num popover, teclado
  WAI-ARIA), PiP (player ampliado), outra janela, tela cheia, parar de
  assistir e, na sessão, a linha do condutor e o "Votar pausa". Aparece com
  mouse/toque/foco na superfície e some após 2,8 s parado, nunca com foco de
  teclado dentro, popover aberto, ponteiro na barra ou menu do workspace no
  host da tela cheia. Em tela cheia do player ampliado, o rodapé dele repete
  a barra da chamada (`fullscreenCallBar`). Substituiu o título por cima do
  player, a barra do espectador, a barra de tela cheia separada, o menu "⋯"
  do quadradinho e o "Parar de assistir" da barra da chamada.
- **Tela cheia = só o player**: o player ampliado (`.player-shell`,
  `togglePlayerFullscreen`), um quadradinho da grade ou a janela separada
  (`toggleElementFullscreen`, no documento dela). O palco inteiro (cabeçalho +
  fileira + barra) não entra mais em tela cheia.
- **Outra janela** (`openStreamPopout`, `room-client/stream-popout.ts`,
  `stream-popout-window.tsx`): no clique, `window.open("", "dispeak-popout-…",
  "popup=yes,…")`; o player é desenhado por `createPortal` no `about:blank`
  (estilos e `data-theme` copiados) com o mesmo MediaStream em `srcObject`.
  Fecha quando a fonte acaba, ao sair da chamada, ao desmontar ou no
  `pagehide` da página; fechar pela própria janela volta ao player normal.
  Várias ao mesmo tempo: cada uma nasce deslocada da anterior (`nextPopoutSlot`),
  e a fileira de miniaturas tem o mesmo controlador da grade.
  Na grade/no palco a fonte vira uma capa "Assistindo em outra janela" com
  "Trazer de volta". No Dispeak Desktop, ver [desktop.md](desktop.md).
- **Miniplayer** (`room-client/miniplayer.tsx`, posição em
  `miniplayer-position.ts`): sair da sala de voz (sala de texto, Amigos)
  assistindo algo chama `RoomClientHandle.minimizeCallView` em vez de fechar o
  palco: a fonte ampliada (ou, na grade, a primeira tela assistida) segue num
  canto arrastável, preso à janela e encaixado no canto mais próximo
  (`dispeak-miniplayer-corner`). "Voltar para a chamada" chama
  `onReturnToCall` (o workspace navega até a sala de voz, que chama
  `restoreCallView`); "Fechar" para de assistir (`closeBroadcastPanel`), sem
  sair da chamada. Fechar o palco ou o miniplayer nunca solta uma tela aberta
  em outra janela (`screensToStopWatching`), e fonte que já está em outra
  janela não vai para o miniplayer (`miniplayerSourceFor`, ambos em
  `stream-popout.ts`): abrir em outra janela pelo miniplayer o fecha. Sessão sincronizada no miniplayer mostra só o cartão do
  título: o `<video>`/iframe dela continua escondido no palco, tocando o áudio.
  Só o RoomClient do servidor minimiza; a ligação privada não.

## Criação de peers e signaling

Ver [realtime.md](realtime.md) para o protocolo completo do WebSocket de
sinalização — incluindo a máquina de conexão por época
(`frontend/app/room-client/voice-signal-connection.ts`) que decide QUANDO a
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

- **Negociação que não fica presa (2026-11-14)**, funções puras em
  `connection-recovery.ts`:
  - `armOfferResend`/`offerResendDelayMs`: toda oferta enviada (inicial,
    renegociação, reinício de ICE, reenvio do `signal_ready`) ganha um vigia.
    O backend só entrega sinalização a socket aberto, então oferta ou resposta
    enviada enquanto o outro lado reconectava se perdia e o par ficava em
    `have-local-offer` para sempre. Sem resposta em 4 s / 8 s / 15 s, a mesma
    descrição local é reenviada; `stable` ou a remoção do par desarmam.
  - `restartIcePeer` não desiste mais em silêncio com outra negociação em voo
    ou quando a oferta falha: `retryIceRestartSoon` tenta de novo enquanto o
    ICE continuar parado.
  - `offerRestartsIce` + `deferIceRestart`: se o outro lado já mandou a oferta
    que reinicia o ICE, o reinício daqui vira reserva (10 s) em vez de sair
    2,5 s depois e recomeçar a coleta.
  - `offerComesFromNewConnection`: oferta com certificado DTLS diferente da
    descrição remota atual significa que o par recriou a conexão; este lado
    recria a dele na hora e responde pela nova (antes falhava e esperava o
    watchdog de 15 s, depois invertia os papéis).
- **Sem aviso para o que se resolve sozinho**: reinício de ICE, queda curta da
  sinalização, recuperação do SFU e troca SFU↔P2P só vão para o console e para
  o dock/selo. Toast fica para o que exige ação ou mudou algo para a pessoa
  (sessão expirada, mais de 1 min sem conexão, transmissão que caiu de vez).
- `shareScreen`/`startDesktopGameCapture` só recusam sem sessão confirmada
  (`localSessionIdRef` vazio); com a sinalização reconectando a transmissão
  começa e os anúncios saem da `SignalIntentQueue` no próximo `signal_ready`.

## STUN e TURN

STUN público fixo só até a primeira resposta do backend (`ICE_STUN_URLS`).
TURN é **temporário e opcional**: `POST /api/calls/{roomId}/signal-ticket`
e `GET /api/calls/{roomId}/ice-servers` devolvem credenciais efêmeras
geradas por `[SYMBOL:CloudflareTurnService]` (backend) — renovadas antes de
expirar via `scheduleTurnRefresh` (mínimo 60s, ou `expiresAt - agora -
5min`). `installIceConfiguration`/`safeTurnServers` no cliente filtram para
aceitar só URLs `turn(s):turn.cloudflare.com:...` (defesa contra resposta
adulterada). Sem `CLOUDFLARE_TURN_KEY_ID`/`CLOUDFLARE_TURN_API_TOKEN`, o
sistema volta a STUN/P2P puro. `pickTurnUrls` escolhe até três rotas TURN:
UDP 3478, UDP 443 e **TLS 443** (firewall que só libera HTTPS; a versão
anterior pegava o primeiro `turns:` da lista, que na Cloudflare é a 5349 —
regressão em `tests/rtc-config.test.mjs`). A sessão do SFU recebe o mesmo STUN e
o mesmo TURN (`sfuIceServers`, renovado por `updateIceServers`): com UDP
bloqueado o PoP da Cloudflare também é alcançável, e o TURN usado com o SFU não
é cobrado.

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
correção pura em [`frontend/app/playback-sync.ts`](../../frontend/app/playback-sync.ts),
testada em `tests/playback-sync.test.mjs`:

| Diferença | Ação |
|---|---|
| ≤ 0,3s (`SYNC_SOFT_DRIFT_SECONDS`) | nada — zona morta, evita oscilação |
| 0,3s a 2s | ajusta `playbackRate`, máximo ±10% (`SYNC_MAX_RATE_ADJUST`) |
| > 2s (`SYNC_HARD_DRIFT_SECONDS`) | seek direto, nunca negativo |

## Controles locais vs. controles sincronizados

O botão "Copiar diagnóstico técnico" do mesmo popover chama
`getDiagnosticsReport` (`frontend/app/room-client/diagnostics-report.ts`): `getStats()` de cada conexão
resumido (rota e protocolo do relay, codec, encoder/decoder, perda, jitter,
congelamentos, NACK/PLI/FIR, limitação de qualidade, contadores do E2EE) e uma
leitura automática do gargalo (transmissor, receptor, rede, criptografia), sem
IP, nome nem conteúdo, copiado para a área de transferência. Nada é enviado.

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
| volume de reprodução (por transmissão), PiP, outra janela | ✅ local | — |
| tela cheia | ✅ local; só o player (ampliado, quadradinho ou janela separada), com fallback WebKit/iOS no ampliado | — |
| play/pause/seek do vídeo direto | — | ✅ só o condutor emite, seguidores recebem |
| barra do player do YouTube | condutor tem `controls:1` (barra real do YouTube) | seguidor tem `controls:0`, nunca vira fonte |
| mudo/volume do próprio microfone | ✅ local | — |
| votação de pausa (sessão sincronizada) | — | ✅ espectadores votam pelo player; maioria simples via `vote_request`/`vote`/`vote_result` pausa o estado sincronizado |
| qualidade/perfil de tela compartilhada | ✅ local (quem compartilha escolhe) | orçamento de bitrate se adapta automaticamente por par |

## Dependências externas

Frontend: `@sapphi-red/web-noise-suppressor` (RNNoise WASM, import dinâmico).
Nenhuma outra lib de mídia de terceiro no cliente; o backend não tem lib de
mídia nenhuma. Soundboard:
`HtmlAgilityPack` (pura managed) pra ler o HTML do `myinstants.com`
diretamente — nenhuma lib nova no cliente, a busca é só via backend
(`backend/Integrations/MyInstantsService.cs`).

## Variáveis de ambiente

`[ENV:CLOUDFLARE_TURN_KEY_ID]`, `[ENV:CLOUDFLARE_TURN_API_TOKEN]`,
`[ENV:CLOUDFLARE_TURN_TTL_SECONDS]` (backend, TURN) e
`[ENV:CLOUDFLARE_SFU_APP_ID]`, `[ENV:CLOUDFLARE_SFU_APP_SECRET]` (backend,
SFU). Nenhuma env var ou
segredo do lado do cliente controla mídia.

## Catálogo privado FilmesJr

`[MODULE:FILMESJR]` é uma origem adicional para `[MODULE:PLAYBACK_SYNC]`, ao
lado da URL colada e do player oficial do YouTube. O frontend chama somente
`[ENDPOINT:GET:/api/filmesjr/search]` e
`[ENDPOINT:GET:/api/filmesjr/titles/{id}]`. O
[`backend/Integrations/FilmesJrCatalogService.cs`](../../backend/Integrations/FilmesJrCatalogService.cs)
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

Link que redireciona para `http://` (2026-12-24): a página é HTTPS e o navegador não toca vídeo
`http://` nela, embora o mesmo link abra numa aba. `loadSecureSyncSource` pede o endereço seguro a
`[ENDPOINT:POST:/api/media/resolve]` antes de carregar (link `http://`) ou no primeiro erro do player.
O backend segue até 5 redirecionamentos lendo só cabeçalhos e, se o destino for `http://`, tenta HTTPS no
mesmo host e depois no nome do certificado, aceito só com o mesmo primeiro rótulo e o mesmo IP. O endereço
é temporário e vale só no player de quem pediu: a sala compartilha o link original. Se vencer no meio do
filme, o erro dispara nova busca (no máximo uma a cada 30 s). Sem HTTPS na origem, o vídeo não toca.

Continuar de onde parou (2026-11-10): a API FilmesJr não expõe histórico por
usuário (a conta é única, do backend), então o Dispeak guarda o progresso por sala
da chamada em `filmesjr_progress` (`GET`/`PUT /api/filmesjr/rooms/{roomId}/progress/{titleId}`).
Quem conduz grava episódio e minuto a cada 15 s tocando e na hora ao pausar, trocar
de episódio, terminar ou sair (`room-client/catalog-progress.ts`); abrir o título
escolhe a temporada e o botão vira "Continuar T2:E5 · 23:41" (ou o próximo
episódio, se passou de 95%; filme terminado recomeça), com "Começar do início"; no
player aparece a dica "Continuando de …" por 12 s. É metadado de reprodução, nunca
mídia. Testes: `tests/catalog-progress.test.mjs`, `tests/backend/FilmesJrProgressRulesTests.cs`.

## Testes

Assistir/controlador/outra janela/miniplayer: `tests/stream-volume.test.mjs`, `tests/youtube-volume.test.mjs`,
`tests/miniplayer-position.test.mjs`, `tests/stream-popout.test.mjs` (inclui as
regras do controlador e a trava "nenhum caminho novo de mídia"),
`tests/player-fullscreen.test.mjs` ("tela cheia é sempre de um player só") e
`desktop/Concord.Desktop.Tests/PopoutWindowPolicyTests.cs`.
`tests/e2ee.test.mjs` (o worker de criptografia real, com WebCrypto do Node:
H.264/VP8/Opus, adulteração, chave ausente, anel de chaves),
`tests/diagnostics-report.test.mjs`, `tests/rtc-config.test.mjs` (escolha das
rotas TURN com a resposta real da Cloudflare). Em navegador real:
`npm run test:webrtc` (`frontend/scripts/webrtc-harness.mjs`, ver
[`docs/transmissao.md`](../transmissao.md#testes)).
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
