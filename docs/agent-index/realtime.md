# Tempo real — WebSocket, presença e digitação

`[MODULE:PRESENCE]` `[MODULE:VOICE]`

## Responsabilidade

Cobre tudo que não é polling HTTP simples: a conexão WebSocket de
sinalização WebRTC ([`backend/VoiceSignaling.cs`](../../backend/VoiceSignaling.cs)
+ [`app/room-client.tsx`](../../app/room-client.tsx)), a presença "quente"
de quem está em voz, e o indicador de digitação
([`backend/ChatTypingRegistry.cs`](../../backend/ChatTypingRegistry.cs)).
**Não há WebSocket de dados de chat/amizade/notificação** — essas áreas usam
só polling HTTP (regra explícita de `.claude/docs/convencoes.md`, mantida
para não haver dois padrões de tempo real no mesmo app).

## Conexões WebSocket

Duas rotas de upgrade, comportamento idêntico, só o path muda:
`[ENDPOINT:GET:/ws/voice/{channelId}]` (definida, sem consumidor confirmado
— ver [api.md](api.md)) e `[ENDPOINT:GET:/ws/calls/{roomId}]` (a rota
realmente usada pelo frontend, tanto para voz de canal quanto para chamada
privada). Handler: `VoiceSignalingRegistry.RunAsync`
([`VoiceSignaling.cs`](../../backend/VoiceSignaling.cs):134).

## Criação e encerramento

1. Cliente pede `POST /api/calls/{roomId}/signal-ticket` (autenticado) →
   backend gera `sessionId` novo + token hex de 256 bits
   (`RandomNumberGenerator`), guarda em `ConcurrentDictionary<string,Ticket>`
   com expiração de **45 segundos**; tickets vencidos são varridos a cada
   nova emissão (sem job de fundo dedicado). Aceita `?resumeSessionId=` opcional
   (ver "Retomada de sessão sem derrubar a malha" abaixo).
2. Cliente abre `GET /ws/calls/{roomId}?ticket=...` → `AcceptAsync`
   (`VoiceSignaling.cs`) consome o ticket (remove do dicionário, valida
   `roomId` e expiração) → upgrade para WebSocket. Recusa com **503** se o
   backend estiver em `IsDraining` (graceful shutdown em andamento — o
   cliente trata como falha transitória e tenta de novo com backoff).
3. `RunAsync` registra o `Client` em `_rooms[roomId]`, manda
   `[EVENT:signal_ready]{sessionId,peers[]}` só para quem entrou, e
   `[EVENT:peer_joined]` para os demais da sala — **exceto numa retomada**
   (sessionId reaproveitado de uma vaga adormecida): nesse caso os demais já
   tinham essa sessionId no roster deles o tempo todo, então não há
   `peer_joined` para reanunciar, a menos que o roster tenha mudado durante o
   sono (alguém entrou sem saber dessa sessão — ver `_roomGeneration`).
4. Loop de leitura: buffer de 16KB, `MemoryStream` monta a mensagem completa
   (suporta fragmentação), rejeita payload >256.000 bytes, e qualquer `type`
   desconhecido é **silenciosamente ignorado** (não gera erro nem log —
   risco de mudança de protocolo passar despercebida, ver `unresolved.md`).
5. No `finally` do loop, a saída bifurca por como o socket fechou:
   - **Fechamento normal** (`WebSocketCloseStatus.NormalClosure`, código 1000
     — o próprio cliente saiu de propósito): remoção imediata,
     `[EVENT:peer_left]` para a sala na hora.
   - **Qualquer outro motivo** (queda de rede, exceção, aba fechada sem clean
     close): a vaga "adorme" por `LingerGraceSeconds` (15s) em vez de ser
     removida — ver próxima seção.
6. `CloseRoomAsync` (chamado ao deletar servidor/canal em `Program.cs`)
   remove tickets pendentes **e vagas adormecidas** da sala e fecha à força
   todos os sockets abertos com código **4004** — o cliente trata esse código
   como "sala removida" e não tenta reconectar.

## Retomada de sessão sem derrubar a malha (`[SYMBOL:BeginLingerOrRemove]`)

Corrige o problema central de sinalização instável: antes, **qualquer** queda
de WebSocket (mesmo um blip de rede de 2 segundos) fazia o backend broadcast
`peer_left` na hora, e o `removeVoicePeer` dos outros participantes fechava o
`RTCPeerConnection` de verdade — o áudio caía mesmo que a sinalização tivesse
voltado um segundo depois. A malha WebRTC (DTLS/ICE) é **independente** do
WebSocket de sinalização; uma queda do socket sozinha nunca deveria derrubar o
áudio.

Fluxo:

1. Socket cai sem `NormalClosure` → `BeginLingerOrRemove` guarda o `Client`
   (com presença, `JoinedAt` etc. intactos) em `_lingering` (chave
   `sessionId`) e agenda a remoção definitiva para daqui a
   `LingerGraceSeconds` (15s) via `CancellationTokenSource`. A vaga continua
   em `_rooms[roomId]`, mas com o socket morto — `Socket.State != Open`
   naturalmente já a exclui de broadcasts e do roster de `signal_ready` para
   quem entra nesse meio-tempo.
2. Cliente (`room-client.tsx`) **não** chama `closeVoiceMesh()` ao perder o
   socket — mostra "Reconectando", mantém peers/mídia local, e tenta
   reconectar com `POST .../signal-ticket?resumeSessionId={sessionId antigo}`.
3. **A reivindicação da vaga é atômica em `CreateTicket`** (`TryClaimLingeringSeat`),
   não na hora de abrir o WebSocket. `CreateTicket` tenta um
   `_lingering.TryRemove(sessionId, ...)` — só um pedido de ticket concorrente
   pode ganhar essa corrida (duas abas, ou um retry disparado enquanto o
   pedido original ainda está em voo, nunca recebem o mesmo `sessionId`). A
   vaga reivindicada muda de `_lingering` (chave `sessionId`, visível a
   qualquer pedido) para `_reservedTickets` (chave o token opaco e de uso
   único do próprio ticket) com um prazo próprio de expiração igual ao do
   ticket (45s) — se ninguém abrir o WebSocket com esse token a tempo, a vaga
   se torna definitiva (remoção + `peer_left`) mesmo sem nunca ter chegado a
   `AcceptAsync`.
4. Quando o WebSocket é aceito: `RunAsync` resgata a reserva por
   `_reservedTickets.TryRemove(token, ...)` — não há mais nenhuma corrida
   possível aqui, o token já determinou o vencedor em `CreateTicket`. Cancela
   o timer de expiração da reserva e chama `Client.Rebind(novoSocket)` — o
   **mesmo objeto `Client`** troca de socket por baixo. Nenhum
   `peer_left`/`peer_joined` é emitido; os outros participantes nunca ficam
   sabendo que algo caiu, e o `RTCPeerConnection` deles com esse `sessionId`
   nunca foi tocado.
5. Se a janela expirar sem que o ticket seja consumido: remoção definitiva +
   `peer_left` de verdade (mesma semântica de antes).

No lado do cliente, `signal_ready` reconcilia o roster: numa retomada (mesmo
`sessionId` antes/depois) só remove pares que **não estão mais** no roster
novo e só oferece (`offerToPeer`) a quem ainda não tem um par local — nunca
reoferece/renegocia um par que continua com conexão viva. Se o `sessionId`
mudou (a retomada não foi possível — vaga já expirada), o cliente entende que
a malha antiga inteira ficou órfã (os outros já fecharam o
`RTCPeerConnection` deles) e reconstrói do zero.

### Plano de controle confiável para a sessão sincronizada

`signal_ready` também carrega `syncState` — o último snapshot autoritativo
(início/fim, mídia atual, posição no instante do envio) da sessão de player
sincronizado da sala, cacheado em `_syncSnapshots` (chave `channelId`,
`version` monotônica para deduplicar/ordenar mensagens atrasadas). O
condutor anuncia início/fim pelo evento `[EVENT:sync_state]` (WebSocket, não
só pelo datachannel) — a posição a cada heartbeat continua só no datachannel
(mais barato e mais frequente; ver [media-and-webrtc.md](media-and-webrtc.md)).
Quem entra depois ou está retomando recebe o snapshot em `signal_ready` sem
precisar esperar a malha WebRTC/datachannel se formar. O backend só valida
forma (`id`/`mediaUrl` presentes quando `active`) e faz o relay; não entende
o conteúdo da sessão — nenhum byte de vídeo passa por ali.

## Drenagem graciosa (deploy/graceful shutdown)

`VoiceSignalingHostedService.StopAsync` (aguardado pelo host até
`HostOptions.ShutdownTimeout`, 15s) chama
`VoiceSignalingRegistry.PrepareForShutdownAsync`: marca `IsDraining = true`
(consumido por `GET /health/ready`, que passa a responder 503 — o
balanceador para de mandar tráfego novo para essa réplica), manda
`[EVENT:server_draining]` para todo mundo conectado, espera 3s (para o aviso
chegar) e fecha os sockets com o código **4009** (`ServerDrainingCloseCode`,
diferente de 4004). O cliente trata 4009 como queda transitória — reconecta
quase na hora (jitter curto, sem esperar o backoff exponencial normal) contra
a réplica nova.

## Autenticação

O ticket (query string) é a única credencial do upgrade WebSocket — não há
cookie de sessão checado no handshake WS em si (a sessão HTTP já foi
validada ao emitir o ticket via `POST .../signal-ticket`, que exige
`CurrentUser`). O ticket é de uso único e expira em 45s — janela de replay
deliberadamente curta.

## Formato das mensagens

Cliente↔servidor, JSON, campo `type` discrimina (ver
[`VoiceSignaling.cs`](../../backend/VoiceSignaling.cs) e o tipo
`SignalMessage` em `app/room-client.tsx`):

| Direção | Tipo | Campos | Roteamento |
|---|---|---|---|
| servidor→cliente | `[EVENT:signal_ready]` | `sessionId, peers[]` | só para quem acabou de entrar |
| servidor→cliente | `[EVENT:peer_joined]` | `sessionId` | broadcast para a sala, exceto o remetente |
| servidor→cliente | `[EVENT:peer_left]` | `sessionId` | broadcast para a sala |
| cliente→servidor→cliente | `[EVENT:presence_update]` | `level, muted, outputMuted` | servidor rebroadcast como `presence_state` para toda a sala exceto o remetente |
| servidor→cliente | `[EVENT:presence_state]` | `sessionId, level, muted, outputMuted` | — |
| cliente→servidor→par | `[EVENT:offer]` / `[EVENT:answer]` | `description, targetSessionId` | roteado 1:1, servidor anexa `senderSessionId` |
| cliente→servidor→par | `[EVENT:ice_candidate]` | `candidate, targetSessionId` | roteado 1:1 |
| cliente→servidor→sala | `[EVENT:sfu_media_state]` | `active,streamId,sfuSessionId,sfuTracks[]` | anuncia/encerra tela SFU; servidor anexa identidade do remetente |
| cliente→servidor→sala | `[EVENT:sync_state]` | `active,version,id?,mediaUrl?,mediaTitle?,kind?,positionSeconds?,paused?` | início/fim (não heartbeat) da sessão sincronizada; servidor cacheia por sala e replica em `signal_ready`; `version` deduplica mensagem atrasada |
| servidor→cliente | `[EVENT:server_draining]` | — | broadcast para toda a sala pouco antes de um graceful shutdown fechar o socket com o código 4009 |

## Eventos (datachannel `"concord-control"`, sobre a malha WebRTC — não sobre o WS de sinalização)

Definidos em `WireMessage` (`app/room-client.tsx`):
`vote_request`, `vote`, `vote_result`, `playback_state`, `screen_state`
(legado), `media_state` (substitui `screen_state` para anunciar
tela/webcam), `sync_start`, `sync_state`, `sync_ready`, `sync_stop`. Detalhe
completo em [media-and-webrtc.md](media-and-webrtc.md).

O anúncio de tela SFU usa o WebSocket (`sfu_media_state`) e não depende de
um datachannel direto existir. Ao receber `peer_joined`, o transmissor
reenvia o estado atual, garantindo que quem entra depois assine a mesma
publicação sem reiniciá-la. `media_state` permanece no datachannel para o
fallback mesh e compatibilidade durante atualização de clientes.

## Presença

Há uma presença geral de conta e dois níveis específicos para voz (ver também
[frontend.md](frontend.md) e [database.md](database.md)):

1. **Presença geral por sessão** — cada página cria um `sessionId` aleatório e
   envia `POST /api/presence/heartbeat` a cada **20 segundos**, com o instante
   da última interação local (mouse, teclado, toque ou roda). As sessões ficam
   em `[TABLE:user_presence_sessions]`. A view
   `[VIEW:effective_user_presence]` agrega todas as abas/dispositivos do usuário:
   `online` enquanto pelo menos uma sessão ativa teve interação nos últimos
   **5 minutos**, `away` quando as sessões continuam respondendo mas estão
   inativas, e `invisible`/offline quando nenhum heartbeat chega por **90
   segundos**. Preferências manuais `away`, `busy`, `do_not_disturb` e
   `invisible` têm precedência enquanto há sessão ativa; `invisible` sempre
   oculta a conta. `pagehide`/desmontagem chamam
   `POST /api/presence/leave?sessionId=...`. Amigos, busca, perfis públicos e
   membros de servidor leem a view, não mais `users.presence_status` diretamente.
2. **Presença "quente" de voz** — em memória, dentro de `VoiceSignalingRegistry`,
   atualizada pela mensagem `presence_update` no próprio WebSocket de
   sinalização. Durante uma chamada, o medidor de microfone do `RoomClient`
   mede RMS na entrada bruta (antes de RNNoise/gate), converte -58…-18 dBFS
   para o nível visual e publica essa mensagem diretamente a cada **80ms**;
   um envio a cada 5s no `WorkspaceClient` funciona apenas como watchdog após reconexões.
   `ListPresence()` expõe isso via
   `[ENDPOINT:GET:/api/voice/presence]`.
3. **Presença fria de voz (Postgres)** — tabela `[TABLE:voice_presence]`,
   escrita por heartbeat REST (`POST /api/voice/{channelId}/presence` a
   cada 1500ms do lado do cliente) e lida com merge por
   `GroupBy...OrderByDescending(LastSeen)` no mesmo endpoint acima —
   serve de *fallback* entre reinícios/réplicas do processo backend.

No cliente, `workspace-client.tsx` mescla ainda um terceiro nível: eventos
WS repassados por `RoomClient` (`onVoicePresenceUpsert`/`Remove`) num `Map`
local (`realtimePresenceRef`), e um `departedPresenceRef` que marca "saiu
agora" por **12 segundos** para não ressuscitar uma linha de
`voice_presence` que ainda não foi apagada pelo `DELETE`/heartbeat. Para não
renderizar todo o workspace a cada amostra, a lista React só é atualizada
quando o usuário começa/para de falar ou quando mute, deafen, perfil ou canal
mudam; o `Map` continua recebendo todas as amostras.

## Reconexão

Cliente (`app/room-client.tsx`), efeito de `activeVoiceChannelId`:

- `connectSocket` nunca deixa duas tentativas em voo (`if
  (signalSocketRef.current) return`), tem timeout próprio para a busca do
  ticket (`TICKET_FETCH_TIMEOUT_MS`, 8s, via `AbortController`) e para a
  abertura do socket (`SOCKET_OPEN_TIMEOUT_MS`, 10s — força `close()` se
  ainda estiver `CONNECTING`).
- **Uma queda de sinalização não derruba peers/mídia local na hora.** No
  primeiro `onclose` de um episódio: marca `signalingPhaseRef = "recovering"`,
  grava o instante da queda e arma `armMeshTeardownTimer`
  (`SIGNALING_RECONNECT_GRACE_MS`, 12s) — só se esse timer disparar (a
  sinalização não voltou a tempo) é que `closeVoiceMesh`/`stopCurrentScreen`/
  `stopCamera` rodam de verdade (`shouldTeardownAfterSignalingLoss`, em
  `app/room-client/connection-recovery.ts`).
- `scheduleReconnect` usa `computeBackoffDelayMs` (exponencial `1000ms *
  2^tentativa`, teto 8s, **com jitter simétrico**), exceto num fechamento por
  `[EVENT:server_draining]`/código 4009, que reconecta quase na hora (jitter
  curto fixo) — o backend já avisou de propósito.
- Toda reconexão pede `?resumeSessionId={sessionId anterior}` — se o backend
  ainda estiver segurando a vaga (ver "Retomada de sessão" acima), o mesmo
  `sessionId` volta e nada muda para os outros participantes.
- `online`, `visibilitychange` (aba voltou visível) e `pageshow` (retomada de
  suspensão do SO) disparam `nudgeReconnect`, que cancela o backoff pendente e
  tenta na hora — não espera o próximo passo do timer se a rede já sinalizou
  que voltou.
- Código de fechamento `4004` (sala removida pelo backend) continua definitivo
  — não reconecta, dispara `onVoiceChannelUnavailable`.
- Botão manual "Tentar novamente" (`RoomClientHandle.retryVoiceConnection`) só
  tem efeito depois que a recuperação automática desiste (`peerStatus ===
  "failed"`).

**ICE restart** (na malha WebRTC, não no WS de sinalização):
`handleIceConnectionState` agenda `restartIcePeer` com delay assimétrico —
o par cujo `sessionId` é "menor" por `localeCompare` reinicia primeiro
(0ms vs +2500ms), e o estado `disconnected` espera 4s a mais que `failed`
antes de agir — para os dois lados não tentarem restart ao mesmo tempo. O
contador de tentativas (`iceRestartAttemptsRef`) só zera depois que a rota
fica `connected`/`completed` por `ICE_STABILITY_WINDOW_MS` (30s) —
`iceRouteIsStable` em `connection-recovery.ts` — para uma rota instável que
oscila a cada poucos segundos não escapar do fallback pra relay
(`shouldForceRelay`, mesmo limiar `ICE_RELAY_FALLBACK_ATTEMPTS`). Se um par
não voltar a `connected` dentro de `PEER_CONNECTIVITY_WATCHDOG_MS`/
`ICE_RESTART_CONNECTIVITY_WATCHDOG_MS` depois de uma oferta inicial ou de um
ICE restart, `armConnectivityWatchdog` recria o `RTCPeerConnection` inteiro
(`removeVoicePeer` + `offerToPeer`) em vez de deixá-lo preso.

**Perfect negotiation:** ofertas simultâneas (glare) são resolvidas por papel
fixo — `isPolitePeer(localSessionId, remoteSessionId)` decide quem cede
(rollback da própria oferta) e quem ignora a oferta recebida, usando a mesma
comparação já usada para o restart assimétrico. A decisão de colisão em si é
pura (`decideOfferCollision` em `connection-recovery.ts`, testada
isoladamente): detecta colisão por `makingOfferRef` (oferta local entre
`createOffer()` e `setLocalDescription` resolver — janela em que
`signalingState` ainda não mudou), `isSettingRemoteAnswerPendingRef`
(aplicando uma resposta) OU qualquer `signalingState !== "stable"` — não só
`"have-local-offer"`. `ignoreOfferRef` também filtra os candidatos ICE de uma
oferta deliberadamente ignorada. `makingOfferRef` é checado antes de
`offerToPeer`/`renegotiatePeer`/`restartIcePeer` criarem uma oferta nova,
impedindo duas ofertas locais concorrentes no mesmo par.
`renegotiatePeer`/`offerToPeer` enfileiram (`pendingRenegotiationRef`) em vez
de desistir quando o par não está `"stable"` (ou já tem oferta em voo), e
disparam de novo assim que `peer.onsignalingstatechange` anuncia `"stable"`.
Falha em `setLocalDescription`/`setRemoteDescription`/envio da oferta é
capturada com diagnóstico (`console.warn`) e reenfileirada, nunca vira uma
promise rejeitada sem tratamento.

**Fila serializada de mensagens recebidas:** `nextSocket.onmessage` só faz o
`JSON.parse` e empurra para uma `AsyncSerialQueue` (`app/room-client/async-message-queue.ts`)
— processamento nunca concorrente, uma mensagem por vez, na ordem de chegada.
Uma mensagem que lança erro (síncrono ou de uma rejeição assíncrona real, ex.:
`setRemoteDescription` falhando no meio) é capturada e logada sem travar as
próximas. Limite de itens pendentes (`maxPending`) descarta com aviso em vez
de crescer sem fim; a fila é descartada (`dispose()`) ao trocar de sala/sair
da chamada.

## Limpeza de conexões antigas

- Backend: fechamento normal (código 1000) remove a vaga na hora; qualquer
  outro motivo linga por `LingerGraceSeconds` antes de remover de verdade (ver
  "Retomada de sessão" acima). `CloseRoomAsync` força o fechamento de
  todos os sockets de uma sala (e cancela vagas adormecidas dela) ao deletar
  servidor/canal.
- Cliente: cleanup do `useEffect` de `activeVoiceChannelId` (saída manual —
  desligou, trocou de canal, desmontou) fecha o socket com código 1000
  (o backend não linga isso de propósito), zera refs, chama `closeVoiceMesh()`,
  `stopCurrentScreen(false)`, `stopCamera(false)`. Um segundo efeito de
  desmonte total para timers de tela, heartbeat de sync, player do YouTube,
  medidor de microfone e o supressor de voz.

## Estados compartilhados (em memória do processo backend)

Salas ativas, tickets pendentes, **vagas adormecidas** (`_lingering`,
retomada de sessão), sessões WS conectadas, presença "quente", contador de
geração por sala (`_roomGeneration`, usado só para decidir se uma retomada
precisa reanunciar `peer_joined`) — todos em `ConcurrentDictionary` estáticos
de `VoiceSignalingRegistry`. `ChatTypingRegistry` é análogo:
`ConcurrentDictionary<string, ConcurrentDictionary<Guid,Entry>>` chaveado por
`"{scope}:{roomId:N}"` (`scope` = `"channel"` ou `"direct"`); `List()` remove
entradas com `SeenAt` mais velho que **4 segundos** na própria leitura (TTL
implícito, sem timer de fundo), e nunca devolve o próprio viewer.

**Decisão de arquitetura pendente (não implementada):** este estado continua
inteiramente em memória de um único processo. Um backplane distribuído
(ex.: Redis) para múltiplas réplicas foi considerado e deliberadamente **não**
implementado nesta rodada — ver `unresolved.md` para o trade-off e o que
precisaria existir antes de escalar horizontalmente.

## Possíveis condições de corrida

1. **Escalabilidade horizontal**: todo o estado acima é de um único
   processo. Se o backend rodar com múltiplas réplicas sem sticky sessions
   ou um backplane compartilhado, sinalização, presença "quente" e
   digitação quebram silenciosamente entre pares conectados a réplicas
   diferentes — nenhum erro visível, só mensagens que nunca chegam. A
   retomada de sessão (`resumeSessionId`) também só funciona se a
   reconexão cair na **mesma réplica** que segurava a vaga adormecida —
   sem sticky sessions, uma réplica atrás de um balanceador round-robin
   perde a vaga e a retomada degrada silenciosamente para "sessão nova"
   (comportamento seguro, só não é o caminho ótimo).
2. **Presença ao trocar de sala pública→pública**: não foi possível
   confirmar (checando só o lado cliente) se `POST
   /api/voice/{channelId}/presence` limpa implicitamente a linha da sala
   anterior no Postgres — o cliente só chama `DELETE /api/voice/presence`
   explicitamente na transição público→privado. Ver
   [unresolved.md](unresolved.md).
3. **Votação de pausa**: a contagem de "total" de participantes conta só
   datachannels com `readyState==="open"` no momento da chamada — se um par
   estiver no meio de uma reconexão ICE, o total pode ficar defasado entre
   quem inicia o pedido de voto e quem responde.
4. **Digitação/presença "quente" sem persistência**: um reinício do
   processo backend limpa instantaneamente tickets, salas e presença
   quente — chamadas ativas no momento do deploy caem sem aviso além da
   queda do próprio socket.

## Testes

`tests/backend/VoiceSignalingTests.cs` cobre `CreateTicket` (entropia,
unicidade, isolamento por sala/canal, emissão em massa, `resumeSessionId`
não confiável sem vaga adormecida real) e o flag `IsDraining`.
`tests/backend/VoiceSignalingConcurrencyTests.cs` dirige `RunAsync` de ponta
a ponta com um `WebSocket` falso (subclasse da classe abstrata do BCL,
`RunAsync`/`TryClaimLingeringSeat` marcados `internal` + `InternalsVisibleTo`
só para isso) — cobre a corrida real de dois/vinte tickets concorrentes pela
mesma vaga (`Task.Run` sem `Barrier`/espera bloqueante de propósito: esse
padrão pode esgotar o thread pool e atrasar a liberação por vários segundos,
fazendo um teste observar a vaga já expirada pelos 15s reais de
`LingerGraceSeconds` por um motivo de agenda do teste, não por um bug —
isso realmente aconteceu numa versão anterior deste arquivo de teste e foi
corrigido removendo o `Barrier`), expiração de reserva sem WebSocket,
retomada bem-sucedida sobrevivendo ao cleanup da reserva antiga, e o relay/
snapshot/deduplicação por versão de `sync_state`. `CloseRoomAsync`,
`ListPresence` e `ChatTypingRegistry` continuam sem teste dedicado.
`tests/connection-recovery.test.mjs` cobre a matemática pura do lado cliente
(politeness, decisão de colisão de oferta, backoff, janela de estabilidade
ICE, agregação de status, teardown por perda de sinalização) e
`tests/async-message-queue.test.mjs` cobre a fila serializada (ordem,
isolamento de erro, rejeição assíncrona real capturada, limite, `clear()`/
`dispose()`). Ver [testing.md](testing.md).
