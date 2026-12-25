# Tempo real — WebSocket, presença e digitação

`[MODULE:PRESENCE]` `[MODULE:VOICE]`

## Responsabilidade

Cobre tudo que não é polling HTTP simples: a conexão WebSocket de
sinalização WebRTC ([`backend/Realtime/VoiceSignaling.cs`](../../backend/Realtime/VoiceSignaling.cs)
+ [`frontend/app/room-client.tsx`](../../frontend/app/room-client.tsx)), a presença "quente"
de quem está em voz, o indicador de digitação
([`backend/Realtime/ChatTypingRegistry.cs`](../../backend/Realtime/ChatTypingRegistry.cs)) e,
desde a migração descrita em "Hub de workspace" abaixo, o hub de tempo real
da SESSÃO DE USUÁRIO ([`backend/Realtime/WorkspaceRealtime.cs`](../../backend/Realtime/WorkspaceRealtime.cs)),
que substitui o antigo polling de chamada privada/amizades/DMs/membros/
menções/presença de voz global por eventos empurrados. Mensagens de chat em
si (corpo/histórico) e digitação continuam por polling HTTP — só o
**gatilho de refetch** dessas outras fatias virou push.

## Conexões WebSocket

Duas rotas de upgrade, comportamento idêntico, só o path muda:
`[ENDPOINT:GET:/ws/voice/{channelId}]` (definida, sem consumidor confirmado
— ver [api.md](api.md)) e `[ENDPOINT:GET:/ws/calls/{roomId}]` (a rota
realmente usada pelo frontend, tanto para voz de canal quanto para chamada
privada). Handler: `VoiceSignalingRegistry.RunAsync`
([`VoiceSignaling.cs`](../../backend/Realtime/VoiceSignaling.cs):134).

## Criação e encerramento

1. Cliente pede `POST /api/calls/{roomId}/signal-ticket` (autenticado) →
   backend gera token hex de 256 bits (`RandomNumberGenerator`) com expiração
   de **45 segundos** e o guarda no backplane. O consumo é atômico e de uso
   único, inclusive entre réplicas. Aceita `?resumeSessionId=` opcional (ver
   "Retomada de sessão sem derrubar a malha" abaixo).
2. Cliente abre `GET /ws/calls/{roomId}?ticket=...` → `AcceptAsync`
   (`VoiceSignaling.cs`) consome o ticket (remove do dicionário, valida
   `roomId` e expiração) → upgrade para WebSocket. Recusa com **503** se o
   backend estiver em `IsDraining` (graceful shutdown em andamento — o
   cliente trata como falha transitória e tenta de novo com backoff).
3. `RunAsync` registra o socket na sala local e a sessão/lease no roster
   global do backplane, manda `[EVENT:signal_ready]{sessionId,peers[]}` só
   para quem entrou, e
   `[EVENT:peer_joined]` para os demais da sala — **exceto numa retomada**
   (sessionId reaproveitado de uma vaga adormecida): nesse caso os demais já
   tinham essa sessionId no roster deles o tempo todo, então não há
   `peer_joined` para reanunciar, a menos que o roster tenha mudado durante o
   sono (alguém entrou sem saber dessa sessão — ver `_roomGeneration`).
4. Loop de leitura: buffer de 16KB, `MemoryStream` monta a mensagem completa
   (suporta fragmentação), rejeita payload >256.000 bytes, e qualquer `type`
   desconhecido é **silenciosamente ignorado** (não gera erro nem log —
   risco de mudança de protocolo passar despercebida, ver `unresolved.md`).
   O cliente envia `[EVENT:heartbeat]` dedicado a cada **10 segundos**; cada
   mensagem recebida também renova o lease global de **30 segundos**.
5. No `finally` do loop, a saída bifurca por como o socket fechou:
   - **Fechamento normal** (`WebSocketCloseStatus.NormalClosure`, código 1000
     — o próprio cliente saiu de propósito): remoção imediata,
     `[EVENT:peer_left]` para a sala na hora.
   - **Qualquer outro motivo** (queda de rede, exceção, aba fechada sem clean
   close): a vaga "adorme" por `LingerGraceSeconds` (75s) em vez de ser
     removida — ver próxima seção.
   - **Lease perdido** (2026-11-01): `RenewSessionAsync` devolvendo `false`
     (não exceção) com o registro já sumido do roster global (>30 s sem
     mensagem — aba estrangulada na bandeja, suspensão, Redis fora por mais
     que o TTL) fecha o socket com **4012** (`SessionLostCloseCode`, "Sessão
     perdida") e remove a sessão de vez, publicando `peer_left` +
     `RosterChanged(Left)`. Antes o retorno era ignorado: o cliente seguia
     recebendo `heartbeat_ack`, "Voz conectada", e invisível para quem
     entrasse depois. `false` com o registro presente (outra conexão
     reivindicou/transferiu a mesma sessionId) continua sem fechar nada. Uma
     **exceção** transitória do backplane continua tolerada (ver
     "Reconexão"). O TTL do lease tem um seam de teste
     (`SessionLeaseTtlOverrideForTests`). Também: `MarkSessionLingeringAsync`
     sem registro nenhum (lease já expirado) agora remove com `peer_left` em
     vez de só apagar o socket local em silêncio.
   - **O servidor renova o lease enquanto o socket está aberto** (revisão de
     2026-11-01, `KeepLeaseWhileOpenAsync`, a cada TTL/3): atividade real do
     socket conta como vida, mesmo com o cliente calado (WebView2 na bandeja
     com timers estrangulados). Sem isso, cada heartbeat atrasado chegava com o
     lease vencido e virava 4012 → `peer_left` → reentrada, em laço. O
     `KeepAliveTimeout` de 20 s do `UseWebSockets` (Ping com resposta
     obrigatória, que o navegador dá sozinho) derruba o socket meio-aberto,
     então "aberto" quer dizer vivo. Na prática o 4012 só acontece quando o
     registro SUMIU de verdade (Redis reiniciado/limpo, queda do Redis maior
     que o TTL de 30 s — ver [current-state.md](../architecture/current-state.md)).
6. `CloseRoomAsync` (chamado ao deletar servidor/canal em `Endpoints/ServerEndpoints.cs`/`ChannelEndpoints.cs`)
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

1. Socket cai sem `NormalClosure` → `BeginLingerOrRemoveAsync` muda a sessão
   global de `active` para `lingering` por compare-and-set e agenda a remoção
   definitiva em `LingerGraceSeconds` (75s). O registro guarda dono e geração;
   a sessão não aparece como ativa no roster durante esse intervalo.
2. Cliente (`room-client.tsx`) **não** chama `closeVoiceMesh()` ao perder o
   socket — mostra "Reconectando", mantém peers/mídia local, e tenta
   reconectar com `POST .../signal-ticket?resumeSessionId={sessionId antigo}`.
3. `CreateTicketAsync` tenta `TryClaimSessionForReconnectAsync`: uma única
   requisição concorrente muda `active` **ou** `lingering` para `claimed` e incrementa a
   geração. O TTL do claim é o menor entre o prazo restante da vaga e o do
   ticket, mas nunca menos que `MinimumClaimGraceMs` (15s, ver ponto 6) — na
   prática, pedir um ticket normalmente não amplia os 75s originais, exceto
   nesse piso mínimo deliberado.
   Existe uma janela anterior importante: o navegador pode receber o código
   `1006` antes de o `ReceiveAsync` do backend observar o fechamento e trocar
   `active → lingering`. Por isso a operação também reivindica `active`
   atomicamente: invalida a geração do transporte antigo e emite o ticket
   para a **mesma** `sessionId`, sem esperar o TTL. Só uma tentativa paralela
   que já encontre `claimed` recebe **409 retryable** com `Retry-After: 1`.
   Isso impede tanto o loop infinito de 409 quanto sessões fantasmas e a
   cascata `peer_left/peer_joined` + renegociação vista em produção.
4. Ao consumir o ticket, `RunAsync` ativa a vaga com
   `TryTransferSessionAsync`. Na mesma réplica, reaproveita o `Client` e faz
   `Rebind`; cada binding físico tem uma geração local monotônica e o socket
   substituído é abortado. O loop/finally antigo detecta que perdeu o binding
   e não pode lingar, remover nem renovar a conexão nova. Em outra réplica,
   assume a mesma `sessionId`, abre um `Client` local e
   publica `session_transfer_away` para o dono antigo encerrar o socket velho.
   A geração impede qualquer cleanup atrasado de apagar a posse nova.
5. Nenhum `peer_left`/`peer_joined` é emitido numa retomada válida, mas ela
   emite `RosterChanged(Updated)` para o hub de workspace (2026-11-01): um
   snapshot REST tirado durante o linger (`ListPresence` exige socket aberto)
   tirava a sessão da sidebar dos outros e nenhum `Joined` vinha devolvê-la.
   Na retomada vinda de outra réplica, o `Client` novo herda mudo/surdo/tela
   do registro global antes do evento. Se claim,
   ticket ou transferência expirar/perder a corrida de verdade, o socket é
   recusado e a vaga é removida definitivamente.
6. **Bug real corrigido (relatado em produção como "chamada desconectando
   aleatoriamente e tocando o som de saída, sem nenhum erro no console" —
   depois de já ter corrigido o watchdog de ICE do mesh e o timeout de
   assinatura do SFU, que eram outros dois problemas distintos):**
   `RemoveDefinitivelyAsync` (timer antigo de `BeginLingerOrRemoveAsync`), ao
   encontrar a vaga já `claimed` (ticket emitido, handshake do WebSocket ainda
   em voo), removia a sessão IMEDIATAMENTE usando a geração atual da
   reivindicação — publicando `peer_left` (e logo um `peer_joined` com
   sessionId novo) para uma retomada que ia terminar de se conectar instantes
   depois. Ficou muito mais fácil de acontecer com a latência maior até o
   backend desde a migração pro Railway: (a) o claim reivindicado perto do
   fim da janela de 75s ficava com TTL efetivo perto de zero — a própria
   CHAVE expirava do armazenamento antes do handshake terminar, mesmo sem
   nenhuma remoção ativa (daí `MinimumClaimGraceMs`, o piso do ponto 3); (b)
   mesmo com a chave viva, o timer antigo não dava nenhuma chance ao
   handshake em voo — daí `ClaimHandshakeGraceSeconds`
   (`VoiceSignalingRegistry`, 15s, calibrado com folga sobre o
   `SOCKET_OPEN_TIMEOUT_MS` de 10s do cliente): ao achar `claimed`,
   `RemoveDefinitivelyAsync` agora espera essa folga fixa e reconfere antes de
   decidir — se a retomada completou nesse meio-tempo (`state` virou
   `active`), não faz nada; senão, remove de verdade e publica `peer_left`
   normalmente (uma reivindicação abandonada continua sendo limpa). Testes:
   `Timer_antigo_de_linger_nao_derruba_retomada_claimed_que_termina_dentro_da_folga`
   e `Reivindicacao_abandonada_ainda_assim_publica_peer_left_apos_a_folga`
   (`tests/backend/VoiceSignalingConcurrencyTests.cs`),
   `Reivindicacao_de_vaga_e_atomica_e_usa_piso_minimo_quando_a_janela_original_e_curta`
   (`tests/backend/VoiceRealtimeBackplaneTests.cs`). Corrigido tanto no
   backplane em memória (`VoiceBackplaneStore`) quanto no Redis (script Lua
   `ClaimLingeringScript`) — os dois precisam da mesma regra.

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
sincronizado da sala, lido de `IVoiceRealtimeBackplane` pela chave da sala.
O condutor anuncia início/fim/pausa/troca de mídia pelo evento
`[EVENT:sync_state]` (WebSocket, não só pelo datachannel) — o datachannel
continua sendo o caminho rápido e mais frequente para a posição a cada
heartbeat (`SYNC_HEARTBEAT_MS`), mas nunca é a única fonte de verdade: a cada
`SYNC_WS_HEARTBEAT_EVERY` ticks a posição também viaja pelo WebSocket, e
play/pause/seek do condutor (`announceSyncNow`) sempre viajam pelos dois
caminhos ao mesmo tempo (ver [media-and-webrtc.md](media-and-webrtc.md)).

Cada `sync_state` carrega `epoch` (reaproveita o `session.id`, um
`crypto.randomUUID()` gerado uma vez por sessão/troca de condutor — nunca
reaproveitado) e `revision` (monotônica só dentro do mesmo epoch). O backend
valida: mesmo epoch do snapshot vigente → só o `ConductorSessionId` daquele
epoch pode escrever, e `revision` menor que a já aplicada é descartada
(mensagem atrasada); epoch diferente → só uma mensagem de **início** pode
abrir um epoch novo (é assim que "trocar de condutor" funciona: quem inicia
uma sessão nova vira o condutor dela), uma de **fim** com epoch diferente do
vigente é sempre uma sobra atrasada de uma geração anterior e é ignorada.
Um epoch já substituído ou encerrado nunca volta a valer, mesmo que uma
mensagem atrasada dele chegue depois — guardado em `_retiredSyncEpochs`
(um único epoch "aposentado" por sala, o imediatamente anterior ao vigente).
Quem entra depois ou está retomando recebe o snapshot em `signal_ready` sem
precisar esperar a malha WebRTC/datachannel se formar.

Em produção multi-instância (`REDIS_URL` configurada — ver "Backplane
multi-instância" abaixo), a mesma operação atômica no backplane decide se a
escrita é aceita e atualiza o snapshot; não existe cache local concorrente.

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
[`VoiceSignaling.cs`](../../backend/Realtime/VoiceSignaling.cs) e o tipo
`SignalMessage` em `frontend/app/room-client.tsx`):

| Direção | Tipo | Campos | Roteamento |
|---|---|---|---|
| servidor→cliente | `[EVENT:signal_ready]` | `sessionId, peers[]` (cada par com `screenSharing` e `media[]` = anúncio de tela/webcam guardado: `kind, streamId, sfuSessionId, sfuTracks, e2ee`) | só para quem acabou de entrar; `media` é a fonte da verdade (ver "Anúncio de tela") |
| servidor→cliente | `[EVENT:peer_joined]` | `sessionId`, `screenSharing`, `media[]` | broadcast para a sala, exceto o remetente |
| servidor→cliente | `[EVENT:peer_left]` | `sessionId` | broadcast para a sala |
| cliente→servidor→cliente | `[EVENT:presence_update]` | `level, muted, outputMuted` | servidor rebroadcast como `presence_state` para toda a sala exceto o remetente |
| servidor→cliente | `[EVENT:presence_state]` | `sessionId, level, muted, outputMuted` | — |
| cliente→servidor→par | `[EVENT:offer]` / `[EVENT:answer]` | `description, targetSessionId` | roteado 1:1, servidor anexa `senderSessionId` |
| cliente→servidor→par | `[EVENT:ice_candidate]` | `candidate, targetSessionId` | roteado 1:1 |
| cliente→servidor→sala | `[EVENT:media_stop]` | `kind (screen|camera), streamId`; o servidor anexa `senderSessionId` e, no linger, `reason: "linger"` | fim de uma tela/webcam; apaga o anúncio guardado só se for do mesmo stream. Também é a resposta de quem transmite a um pedido de stream que não é o atual. O backend publica sozinho (`reason: "linger"`) quando o socket de quem transmite cai |
| cliente→servidor→sala | `[EVENT:sfu_media_state]` | `kind (screen|camera),active,streamId,sfuSessionId,sfuTracks[] (cada uma com simulcast?),e2ee` | anuncia/encerra tela ou webcam pelo SFU (webcam desde o [ADR 0003](../adr/0003-simulcast-e-webcam-pelo-sfu.md)); `e2ee: true` = os quadros vêm cifrados ([ADR 0004](../adr/0004-criptografia-ponta-a-ponta-no-sfu.md)) — só a flag, a chave nunca passa pelo backend; servidor anexa identidade do remetente |
| cliente→servidor→sala | `[EVENT:sync_state]` | `active,version,id?,mediaUrl?,mediaTitle?,kind?,positionSeconds?,paused?` | início/fim (não heartbeat) da sessão sincronizada; servidor cacheia por sala e replica em `signal_ready`; `version` deduplica mensagem atrasada |
| cliente→servidor | `[EVENT:heartbeat]` | `media?: {screenSharing, syncSession, syncSessionConductor}` (desde 2026-12-02; só vale com os três booleanos, senão é ignorado) | renova o lease de 30s da sessão **e** o `LastSeen` local (`Client.Touch()`) usado por `ListPresence()`; não é retransmitido para a sala. `media` é o estado VERDADEIRO de quem envia (`buildSignalHeartbeat` em `frontend/app/room-client/media-presence.ts`: tela = intenção + faixa de vídeo `live`): se divergir do guardado, o backend aplica como um `presence_update` sem mexer em nível/mudo (manda `presence_state` à sala e `Updated` à sidebar); igual = nada. Fecha o selo "Ao vivo" fantasma de qualquer transição perdida, com ou sem microfone. No mesmo tick o cliente para a transmissão se a intenção diz que transmite e a faixa já acabou |
| servidor→cliente | `[EVENT:heartbeat_ack]` | `rosterActive` (bool, desde 2026-11-01) | resposta direta ao heartbeat acima — o cliente usa isto (mais qualquer outra mensagem) como sinal de vida para o watchdog de liveness pós-`ready` (ver "Reconexão"); `rosterActive: true` = o lease global foi renovado agora (presença confirmada pelo servidor), `false` = o socket vive mas o roster não confirmou (falha transitória do backplane) e o dock mostra "Conexão instável". Cliente antigo ignora o campo |
| cliente→servidor→par | `[EVENT:sfu_republish_request]` | `targetSessionId, streamId, sfuSessionId?` | 1:1 como `offer`; o servidor anexa `senderSessionId`. Quem assiste recebeu "Track remota indisponível" (o registro SFU de quem transmite sumiu do proxy) e pede a republicação; quem transmite reanuncia a publicação atual (pedido sobre outra `sfuSessionId`) ou recupera a sessão SFU e republica. Cooldown de 8 s nos dois lados — ver [media-and-webrtc.md](media-and-webrtc.md#persistência-da-transmissão-2026-11-01) |
| servidor→cliente | `[EVENT:server_draining]` | — | broadcast para toda a sala pouco antes de um graceful shutdown fechar o socket com o código 4009 |

## Eventos (datachannel `"concord-control"`, sobre a malha WebRTC — não sobre o WS de sinalização)

Definidos em `WireMessage` (`frontend/app/room-client.tsx`):
`vote_request`, `vote`, `vote_result`, `playback_state`, `screen_state`
(legado), `media_state` (substitui `screen_state` para anunciar
tela/webcam), `screen_source_state` (`minimized`: quem transmite pelo app desktop
minimizou a janela; quem assiste troca o "Carregando…" por um aviso — vem do
`sourceMinimized` do `capture.stats` nativo e é reenviado na abertura do canal),
`sync_start`, `sync_state`, `sync_ready`, `sync_stop`, `[EVENT:e2ee_key]` (`keyId` 0–255, `key` = 16 bytes em
base64: a chave de quem transmite pelo SFU, enviada a cada canal que abre e de novo a cada rotação) e
`[EVENT:e2ee_key_request]` (uma faixa assinada chegou cifrada com chave desconhecida), e
`[EVENT:watch_state]` (2026-11-12, `streams`: a lista inteira dos streamIds das telas que o remetente tem abertas;
enviado a cada mudança e a cada canal que abre, apagado com o par em `removeVoicePeer`; quem transmite toca o som de
"começou a assistir") alimenta o olho com o número de quem assiste no quadradinho e no cabeçalho do palco
(`frontend/app/room-client/stream-viewers.ts`) — só presença, o backend não conhece o tipo e nenhuma mídia muda de caminho, e
`[EVENT:media_state_request]` (2026-11-13, sem campos: quem clicou em Assistir não tem o anúncio da tela de
quem ainda diz transmitir, e quem transmite responde com o `media_state` da tela atual, o mesmo de quando o canal abre;
a sessão mais nova de cada pessoa vence no snapshot do `signal_ready`, `snapshotReplayOrder` em `screen-announcements.ts`), e
`[EVENT:quality_report_request]` (`reportId`, `streamId`; relatório automático de transmissão ruim,
[ADR 0006](../adr/0006-relatorio-automatico-de-qualidade.md)): quem detectou pede ao outro lado a parte dele do log de
estatísticas — quem assiste manda só ao canal de quem transmite; quem transmite manda a todos e só quem assiste aquela
tela responde. Quem desligou o relatório ignora. Desde 2026-11-12 leva `kind` opcional (`"quality"` quando ausente,
ou `"watch_failed"`): quem clicou em Assistir uma tela e ela nunca abriu pede a quem transmite a parte dele, que responde
na hora com o anel "out" da tela (se houver) e uma linha `sender-state` (transmitindo, anúncio, publicação no SFU,
e2ee), usando o `streamId` do pedido (`frontend/app/room-client/watch-report.ts`). Vai pelo datachannel porque é 1:1 com quem transmite e já existe; o
backend não conhece o tipo. As duas de E2EE só valem
pelo datachannel: `handleE2eeWire` as trata antes de `handleWireMessage`, e o backend não conhece os tipos
([ADR 0004](../adr/0004-criptografia-ponta-a-ponta-no-sfu.md)). `media_state` ganhou `e2ee` e, nas faixas,
`simulcast`. Detalhe completo em [media-and-webrtc.md](media-and-webrtc.md).

O anúncio de tela SFU usa o WebSocket (`sfu_media_state`) e não depende de
um datachannel direto existir. Ao receber `peer_joined`, o transmissor
reenvia o estado atual, garantindo que quem entra depois assine a mesma
publicação sem reiniciá-la. `media_state` permanece no datachannel para o
fallback mesh e compatibilidade durante atualização de clientes.

### Anúncio de tela: fonte da verdade no backend (2026-11-12)

Corrige as "transmissões fantasmas" (decisão em `.claude/docs/arquitetura.md`,
"Transmissões fantasmas"). No backend (`[SYMBOL:VoiceMediaAnnouncement]`,
`IVoiceRealtimeBackplane.SetSessionMediaAnnouncementAsync`):

- `sfu_media_state` ativo grava o anúncio no registro da sessão (um por
  `kind`); inativo e `media_stop` limpam só se o `streamId` bater.
- `presence_update` com `screenSharing: false` limpa o anúncio de tela no
  mesmo passo atômico da presença (memória e Lua).
- `MarkSessionLingeringAsync` limpa os anúncios e o `ScreenSharing`;
  `BeginLingerOrRemoveAsync` publica `media_stop` (`reason: "linger"`) do que
  estava guardado e um `RosterChanged(Updated)` sem tela para a sidebar.
- `POST /api/voice/{channelId}/presence` só mexe na presença quente da sessão
  de `?sessionId=` (RT-01); sem ela, em nenhuma.

No cliente (`frontend/app/room-client/screen-announcements.ts`, um mapa só):
`signal_ready` aplica `peers[].media` como `sfu_media_state` e descarta o que
o snapshot desmente (sessão ausente, stream diferente, tela pela malha de quem
diz não transmitir); `presence_state` com `screenSharing: false` apaga as
telas daquela sessão; `media_stop` com `reason: "linger"` só tira a capa do que
não está sendo assistido; numa retomada, quem transmite reanuncia tela e webcam
do SFU. Quem transmite responde `media_stop` a `sfu_republish_request` ou
`request_mesh_fallback` de stream que não é o atual (no máximo um por stream a
cada 3 s); quem espera o "Assistir" falha na hora. A conversão do
`sfu_media_state` preserva `e2ee`; anúncio sem o campo exige quadro cifrado.
Testes: `tests/screen-announcements.test.mjs` e os cinco testes de
"Transmissões fantasmas" em `tests/backend/VoiceSignalingConcurrencyTests.cs`.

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
   para o nível visual e publica essa mensagem diretamente a cada **80ms** —
   essa é a fonte mais fina para quem já está na malha da sala, mas depende de
   `requestAnimationFrame`, que navegadores suspendem numa aba em segundo
   plano. Por isso o `[EVENT:heartbeat]` (10s, sempre por `setInterval`, nunca
   por RAF) também chama `Client.Touch()` — renova só o `LastSeen` local sem
   mexer em nível/mudo/etc., o bastante para `ListPresence()` continuar
   enxergando a sessão como viva mesmo com a aba oculta. O antigo envio
   redundante a cada 5s no `WorkspaceClient` ("watchdog" pós-reconexão) foi
   removido: não fazia nada que o próprio `presence_update` de 80ms e a
   reconciliação de `signal_ready` já não cobrissem.
   `ListPresence()` expõe isso via `[ENDPOINT:GET:/api/voice/presence]`; o
   corte de "sessão viva" é de **15 segundos** (folga sobre os 10s do
   heartbeat — um corte mais curto excluía sessões saudáveis toda vez que só
   o heartbeat, não `presence_update`, estava renovando `LastSeen`).
3. **Presença fria de voz (Postgres)** — tabela `[TABLE:voice_presence]`,
   lida com merge por `GroupBy...OrderByDescending(LastSeen)` no endpoint
   acima. Só recebe uma escrita **única** no momento de entrar na sala
   (`registerVoice`, `POST /api/voice/{channelId}/presence`) — o heartbeat
   periódico que existia (1500ms) foi removido junto da migração para o hub
   de workspace (ver abaixo); a linha volta a expirar pelo próprio
   `DELETE FROM voice_presence WHERE last_seen < now() - interval '10
   seconds'` embutido em `ListVoicePresenceAsync` se ninguém mais a tocar.
   Isso é um trade-off deliberado: a fonte de verdade para presença "quente"
   entre reinícios/réplicas na mesma instância passou a ser o evento
   `voice_roster_changed` do hub de workspace (originado do roster em
   memória de `VoiceSignalingRegistry`, não do Postgres); o Postgres deixou
   de precisar ficar fresco para esse caminho.

No cliente, `workspace-client.tsx` mescla ainda um terceiro nível: eventos WS
repassados por `RoomClient` (`onVoicePresenceUpsert`/`Remove`) e eventos do
hub (`voice_roster_changed`) num roster **por sessão**, não só por usuário —
ver [`frontend/app/workspace-client/voice-roster.ts`](../../frontend/app/workspace-client/voice-roster.ts).
Corrige um bug real: antes o `Map` era `userId → {member, receivedAt}`, então
QUALQUER saída (uma aba entre várias, uma sessão adormecida sobreposta por uma
retomada) apagava a pessoa inteira da sidebar mesmo com outra sessão dela
ainda ativa — o "pisca-pisca" relatado em produção. Agora é
`userId → Map<sessionKey, {member, receivedAt}>` (`sessionKey` = `sessionId`
real, ou um slot único de compatibilidade para payload sem `sessionId`); a UI
continua mostrando uma linha por usuário (a sessão mais recentemente
atualizada representa a conta), mas uma saída só remove a sessão que saiu de
verdade. `departedPresenceRef` continua marcando "saiu agora" por **12
segundos** para não ressuscitar uma linha atrasada, e `refreshVoiceRoster`
(seed inicial/resync após reconexão do hub) agora faz reconciliação
AUTORITATIVA de verdade (`reconcileVoiceRosterSnapshot`): remove quem não está
mais no snapshot (nunca deixa fantasma) sem apagar uma sessão que chegou por
push depois do snapshot ter começado a ser buscado (comparação por
`receivedAt >= fetchStartedAt`). `voice_roster_changed` carrega `revision`
monotônica por canal (ver abaixo) como segunda linha de defesa contra um
evento entregue fora de ordem, **e `rosterEpoch`** (2026-11-01, um valor por
processo do backend — `VoiceSignalingRegistry.RosterEpoch`): a numeração
recomeça em 1 num restart/deploy, e o cliente que já tinha visto a revisão 40
descartava todo `joined`/`left` novo como "atrasado" (quem entrava não
aparecia, quem saía virava fantasma). Agora a revisão só se compara dentro da
mesma época (`isStaleRevision(..., epoch)`; a última revisão é guardada por
(canal, época), então duas origens intercaladas não apagam a numeração uma da
outra), e o `resyncAll` do hub zera as
revisões (`resetRevisions`) antes do snapshot REST.

**Saída de uma aba (RT-01, 2026-11-01).** `POST /api/voice/presence/leave`
(beacon de `pagehide`) e `DELETE /api/voice/presence` aceitam
`?sessionId=` (a sessão de voz confirmada da aba, `RoomClientHandle.getVoiceSessionId`)
e marcam só essa sessão (`VoiceSignalingRegistry.MarkSessionLeftAsync`); a
presença fria por usuário (Postgres) só é apagada se não sobrou outra sessão
viva. **Saída explícita não linga (2026-11-05):** a marca também vale para a
sinalização. Fechar a aba fecha o WebSocket com 1001, que antes caía no
linger de 75s sem `peer_left`: a sala e a sidebar mostravam um fantasma (às
vezes ainda "transmitindo") que só um F5 tirava, porque o snapshot REST já
o descartava. Agora o `finally` de `RunAsync` remove de vez uma sessão marcada
(`Client.LeftExplicitly`), e um beacon que chega com a vaga já lingando
encerra a janela na hora (`LingerEpisode`: timer e saída disputam um
`TryEnd`, só um remove). Uma queda de rede de verdade, sem aviso da aba,
continua com os 75s para retomar. Só alcança sessões desta instância. Antes `MarkUserLeft(userId)` zerava o `LastSeen` de TODAS as sessões do
usuário: fechar uma aba tirava da sidebar a outra que continuava na chamada.
**Compatibilidade:** sem `sessionId` (bundle antigo ainda aberto numa aba, ou
nenhuma sessão confirmada) a rota mantém o comportamento antigo (todas as
sessões) — remover esse caminho só quando nenhum cliente antigo puder estar
aberto. Para não renderizar todo o workspace a cada
amostra, a lista React só troca de referência quando o que a UI mostra para o
usuário realmente muda (mesma otimização de antes, agora ciente de sessão).

## Hub de workspace (sessão de usuário)

`backend/Realtime/WorkspaceRealtime.cs` (`WorkspaceRealtimeRegistry`) + o efeito de
conexão em `frontend/app/workspace-client.tsx` substituem o polling REST periódico
que existia para: chamada privada (`GET /api/private-calls/active` a cada
1s, **sem nenhuma guarda** — o pior caso), amizades/DMs (`/api/friends` +
`/api/direct` a cada 4s), membros de servidor (`/api/servers/{id}/members`
a cada 4s quando o painel estava aberto), menções (`/api/notifications` a
cada 3s) e presença de voz global fora da sala ativa (`/api/voice/presence`
a cada 3s).

**Conexão** — mesmo padrão de ticket de curta duração já usado pela
sinalização de voz (`POST /api/workspace/signal-ticket`, token opaco de 256
bits, uso único, 45s de TTL) seguido de `GET /ws/workspace?ticket=...`. Uma
conexão por aba/dispositivo logado (não por sala) — todas as conexões do
mesmo usuário recebem os mesmos eventos. **Deliberadamente sem vaga
"adormecida"/retomada**: ao contrário da malha de voz, uma queda deste
socket não tem nenhum efeito colateral visível a outros usuários (não existe
par remoto observando esta conexão), então não há nada a preservar — o
cliente reabre com um ticket novo e, numa reconexão real (não na primeira
conexão da montagem), chama `resyncAll()` para resincronizar cada fatia por
REST uma vez, em vez de o servidor tentar reenviar eventos perdidos. Além do
keep-alive nativo, o cliente envia `[EVENT:heartbeat]` a cada 15s e o backend
responde `[EVENT:heartbeat_ack]`; 45s sem nenhuma resposta/evento força o
fechamento do socket meio-aberto. Busca do ticket e abertura do WS têm timeout
próprio (8s/10s), e `online`, `visibilitychange` e `pageshow` antecipam a
próxima tentativa.

**Eventos** (`{type, payload?}`): o único evento cliente→servidor é
`heartbeat`, respondido por `heartbeat_ack`. Entre os eventos de negócio, a
maioria carrega só o `type` — `call_changed`, `social_changed`,
`members_changed` (payload opcional `{serverId}`), `roles_changed` (payload
`{serverId}`, enviado a todo membro do servidor por `NotifyRolesChanged` em
`backend/Endpoints/ServerRoleEndpoints.cs` depois de qualquer mudança de cargo), `mention_changed`
— e o cliente decide qual REST já existente refazer
(`refreshCall`/`refreshSocial`/`refreshMembers`/`refreshMentions`; `roles_changed`
só refaz os membros se for do servidor aberto, `frontend/app/workspace-client.tsx:630`). Só
`voice_roster_changed`, `[EVENT:direct_message]` e os dois eventos de perfil (abaixo) carregam dado. `direct_message` (2026-11-12,
`backend/Endpoints/DirectEndpoints.cs`, a cada mensagem direta nova, para os dois participantes — inclusive quem
enviou, nas outras abas) leva só `{conversationId, messageId, userId, createdAt}`, nunca o texto: o cliente sobe a
conversa no topo da lista (`frontend/app/workspace-client/direct-order.ts`), recarrega a lista se a conversa for
desconhecida e toca o som de mensagem direta quando não é a conversa aberta. `voice_roster_changed` carrega (`{kind: "joined"|"updated"|"left",
revision: number, rosterEpoch: string, member: VoiceMember}`), porque a origem
(`VoiceSignalingRegistry.RosterChanged`) já tem o snapshot em mãos e o
cliente já tinha `upsertRealtimePresence`/`removeRealtimePresence` prontos
para aplicá-lo incrementalmente (o mesmo caminho usado pela presença P2P da
sala ativa) — reenviar um evento "genérico" aqui só para depois refazer o
mesmo GET seria estritamente pior. `member.sessionId` identifica a CONEXÃO
(não só a conta) — necessário para o cliente reconciliar por sessão (ver
acima); `revision` é monotônica por canal, incrementada a cada
Joined/Updated/Left.

**Perfil ao vivo** (2026-12-22): `[EVENT:profile_changed]` (`{userId, displayName, avatarUrl, bannerUrl, bio,
accentColor}`, de `PATCH /api/profile`) vai a colegas de servidor, amigos, pedidos pendentes e às outras abas da
própria pessoa (`ListProfileAudienceIdsAsync`); nunca leva e-mail nem presença. `[EVENT:server_changed]` (`{serverId,
name, description, iconUrl, bannerUrl, accentColor}`, de `PATCH /api/servers/{serverId}`) vai aos membros e ao autor.
Os dois carregam o dado: `frontend/app/workspace-client/profile-sync.ts` corrige cada lista no lugar, sem GET. O perfil
trocado no meio da chamada também passa por `VoiceSignalingRegistry.UpdateUserIdentityAsync` (memória, backplane,
`presence_state` e `voice_roster_changed`); sem isso o próximo evento de voz devolvia a foto antiga. A mudança de status
passou a enviar também `social_changed` aos amigos. Numa reconexão, `refreshProfiles` recupera avisos perdidos.
Limitação: sessão de voz em outra réplica só se atualiza ao entrar de novo.

**Salas, remoção e presença** (2026-12-23): `[EVENT:channels_changed]` (`{serverId}`) sai ao criar, renomear ou remover
sala e o cliente recarrega só as salas daquele servidor (`applyServerChannels`). `[EVENT:server_removed]` (`{serverId}`)
vai a quem foi removido por `DELETE /api/servers/{serverId}/members/{memberId}`: o cliente sai da voz e tira o servidor da
barra; `VoiceSignalingRegistry.DisconnectUserAsync` fecha a voz com 4004, só nesta réplica. O heartbeat de presença e a
saída (`backend/Endpoints/ProfileEndpoints.cs`) enviam `members_changed` e `social_changed` quando a presença efetiva
MUDA. O que muda só pelo tempo (90 s sem sinal de vida, 5 min sem interação) é avisado por
[`PresenceExpiryService`](../../backend/Services/PresenceExpiryService.cs), que compara as presenças a cada 15 s em cada
réplica: quem cai sem fechar o app aparece offline em até ~105 s.

**Origem dos eventos** — a maioria nasce direto no handler REST que já
mutava o dado (ex.: `POST /api/friends/requests` empurra `social_changed`
depois de gravar o pedido). Duas exceções:
- `call_changed` também dispara de um `Task.Delay(61s)` agendado a cada
  chamada criada (`ExpireRingingCallIfStaleAsync`), substituindo o efeito
  colateral incidental que o antigo poll de `GET /api/private-calls/active`
  fazia (expirar uma chamada tocando havia mais de 60s) — sem ninguém mais
  chamando esse endpoint em loop, precisava de um jeito explícito de expirar.
- `voice_roster_changed` nasce em `VoiceSignalingRegistry` (evento
  `RosterChanged`, ver `TryClaimGlobalBroadcast` — só dispara em
  join/saída/mudo/surdo/tela/sessão sincronizada/transição de "falando",
  nunca a cada amostra de nível de 80ms) e é entregue ao hub de workspace por
  [`backend/Realtime/VoiceRosterBridge.cs`](../../backend/Realtime/VoiceRosterBridge.cs), que
  escopa a quem tem acesso ao servidor daquele canal
  (`ListServerMemberUserIdsForChannelAsync`) e empurra via
  `WorkspaceRealtimeRegistry.PushToUsersAsync`.
  **Bug real corrigido nesta rodada**: a versão anterior disparava um
  `_ = Task.Run(...)` INDEPENDENTE por evento, direto em `Program.cs` — sem
  nenhuma relação de ordem entre eles, uma consulta de membros mais lenta para
  um "Joined" podia ser ultrapassada por um "Left" mais rápido do mesmo canal,
  entregando ao cliente a sequência errada (pisca-pisca de sessão). Agora
  `RosterChanged` só escreve num `Channel<VoiceRosterChange>` (não bloqueante,
  `TryWrite`) e um **único** consumidor de fundo (`Task.Run` de vida inteira
  do processo, não um por evento) processa estritamente na ordem de chegada —
  uma falha ao resolver um evento (`catch` + log) nunca trava os próximos.
  Testado com latências artificiais em
  [`VoiceRosterBridgeTests.cs`](../../tests/backend/VoiceRosterBridgeTests.cs).

**Decisão de arquitetura**: o hub NÃO passa pelo `IVoiceRealtimeBackplane`
(Redis) — é local ao processo, como o roster de `VoiceSignalingRegistry`
sem backplane. Numa implantação multi-instância, um usuário conectado a uma
réplica diferente da que originou o evento simplesmente não o recebe até a
próxima ação própria dele reabrir a conexão contra a réplica certa (mesma
lacuna já aceita e documentada para `ListPresence()`/rota REST legada de
presença — ver [unresolved.md](unresolved.md)). Escolhido deliberadamente
para manter este primeiro corte simples; se REDIS_URL para o backplane de
voz já estiver em produção, estender `WorkspaceRealtimeRegistry` para
publicar/assinar pelo mesmo Redis é o próximo passo natural.

## Testes do hub de workspace

`tests/rendered-html.test.mjs` cobre por regex sobre o código-fonte: o
endpoint de ticket e o upgrade WS, a ausência de retomada/linger
(`WorkspaceRealtime.cs` não referencia `LingerCts`/`resumeSessionId`), o
efeito de conexão com backoff e `resyncAll` no frontend, a ausência dos
antigos `setInterval` de 1s/3s/4s, o evento `RosterChanged`/
`TryClaimGlobalBroadcast` em `VoiceSignalingRegistry`, e as assinaturas
`Task<Guid?> RespondFriendRequestAsync`/`Task<IReadOnlyList<Guid>>
CreateChannelMentionsAsync`/`Task<PrivateCall?> ExpireRingingCallIfStaleAsync`
que passaram a devolver os destinatários certos para o push. Não há teste
de integração real do WebSocket (mesma limitação de cobertura que
`VoiceSignaling.cs` tinha antes de `VoiceSignalingConcurrencyTests.cs` —
aqui não há um cenário multi-sessão complexo o bastante para justificar o
mesmo investimento ainda).

## Reconexão

Cliente (`frontend/app/room-client.tsx`), efeito de `activeVoiceChannelId`, delegando a
máquina de conexão em si a
[`frontend/app/room-client/voice-signal-connection.ts`](../../frontend/app/room-client/voice-signal-connection.ts)
(`VoiceSignalConnection`, testado com fakes em
`tests/voice-signal-connection.test.mjs`):

**Bugs reais corrigidos nesta rodada** (relatados como "chamada desconecta e
volta sozinha", "participante piscando na sidebar"):
1. O `connectSocket` antigo só verificava `if (signalSocketRef.current)
   return` — essa ref só era preenchida DEPOIS do fetch do ticket resolver.
   No intervalo entre "começou a buscar o ticket" e "socket criado", `online`,
   `visibilitychange`, `pageshow` e o timer de backoff podiam todos chamar
   `connectSocket()` de novo, cada um com seu PRÓPRIO ticket — várias sessões
   simultâneas do mesmo usuário no backend, malha reconstruída à toa.
2. O ticket-fetch escrevia `localSessionIdRef.current = result.sessionId`
   ANTES do `signal_ready` confirmar — como o `sessionId` final do
   `signal_ready` é sempre o mesmo que o ticket promete, a comparação
   "anterior vs. novo" de `handleSignalMessage` (decidir retomada-vs-nova
   sessão) ficava sempre comparando o candidato desta MESMA tentativa contra
   si mesmo, nunca contra o último id CONFIRMADO de uma tentativa anterior —
   incapaz de detectar de verdade uma retomada que falhou.
3. `onopen` marcava `connected` na hora — confirma só o upgrade HTTP, não que
   o backend aceitou o ticket, ativou a sessão ou entregou o roster.

**Arquitetura da correção** — época monotônica + trava de tentativa única:
- `VoiceSignalConnection.connect(deps, callbacks)` é idempotente: `connecting`
  é setado SINCRONAMENTE antes de qualquer `await`, e um socket já
  aberto/abrindo faz qualquer chamada extra virar no-op — dez chamadores
  simultâneos (`online`+`visibilitychange`+`pageshow`+backoff) nunca produzem
  mais de um fetch de ticket em voo. Cada tentativa aceita ganha uma `epoch`
  nova; todo callback interno (ticket resolvido, `onopen`, `onmessage`,
  `onerror`, `onclose`, os dois timeouts) confere a identidade do socket e a
  época ANTES de repassar qualquer coisa ao chamador — um socket substituído
  nunca processa mais nada, nem entra na fila serializada do chamador
  (`AsyncSerialQueue`, agora carregando `{message, epoch}`).
- **Sessão candidata ≠ sessão confirmada.** `onTicket(ticket, candidateSessionId, epoch)`
  NUNCA grava o id em `localSessionIdRef` — só o expõe para diagnóstico. Só
  `handleSignalMessage` (ao processar um `signal_ready` da época vigente)
  decide `decideSessionResumption(previousConfirmadoAntes, data.sessionId)`
  (`frontend/app/room-client/connection-recovery.ts`) e SÓ ENTÃO grava
  `localSessionIdRef.current = data.sessionId`.
- **Fases**: `idle → fetching-ticket → opening-socket → awaiting-signal-ready
  → ready`. `onopen` só avança para `awaiting-signal-ready` (mapeado para
  `signalingPhaseRef = "connecting"`, preservando `"recovering"` se já
  estava). Só `confirmReady(epoch)` — chamado por `handleSignalMessage` depois
  de validar o `signal_ready` — marca `ready`
  (`signalingPhaseRef = "connected"`, zera o backoff, cancela o timer de
  teardown da malha). `confirmReady` com época obsoleta é no-op.
- Timeout dedicado de `signal_ready` (`SIGNAL_READY_TIMEOUT_MS`, 8s): se o
  socket abriu mas o backend nunca confirmou a sessão, fecha só ESTA
  tentativa — o backoff normal reconecta.
- Keepalive em duas camadas abaixo da janela de ociosidade observada no edge
  do Railway: o cliente envia `heartbeat` **imediatamente no `onopen`** e a
  cada `SIGNAL_HEARTBEAT_MS` (5s); o middleware ASP.NET também envia controle
  WebSocket a cada 5s. A segunda camada continua funcionando quando uma aba em
  segundo plano sofre throttling severo dos timers JavaScript.
- Liveness pós-`ready` (`SIGNAL_LIVENESS_STALE_MS`, 35s): se nenhuma mensagem (inclusive `heartbeat_ack`, novo — ver "Formato
  das mensagens") chegar dentro do prazo, o socket é considerado meio-aberto
  (proxy engoliu o FIN sem entregar `close`) e é fechado para forçar uma
  recuperação controlada, sem esperar o timeout nativo do navegador.
- Falha transitória de Redis/backplane durante a renovação do lease ou o
  roteamento de uma mensagem é isolada dentro do loop de `RunAsync`: é logada,
  mas não escapa da requisição e não transforma uma oscilação do plano de
  controle em fechamento WebSocket `1006`. Para `heartbeat`, o processo ainda
  responde `heartbeat_ack` e tenta renovar o lease novamente no próximo ciclo;
  áudio/vídeo continuam P2P/SFU e não dependem do Redis para transportar bytes.
- Timeout próprio para a busca do ticket (`TICKET_FETCH_TIMEOUT_MS`, 8s, via
  `AbortController` combinado com o abort da própria conexão) e para a
  abertura do socket (`SOCKET_OPEN_TIMEOUT_MS`, 10s — força `close()` se ainda
  estiver `CONNECTING`).
- **Uma queda de sinalização não derruba peers/mídia local na hora.** No
  primeiro `onSocketClose` de um episódio (identificado por
  `localSessionIdRef.current` já não estar vazio — ou seja, alguma tentativa
  desta montagem já confirmou sessão alguma vez): marca
  `signalingPhaseRef = "recovering"`, grava o instante da queda e arma
  `armMeshTeardownTimer` (`SIGNALING_RECONNECT_GRACE_MS`, 60s) — só se esse
  timer disparar (a sinalização não voltou a tempo) é que
  `closeVoiceMesh`/`stopCurrentScreen`/`stopCamera` rodam de verdade
  (`shouldTeardownAfterSignalingLoss`, em `frontend/app/room-client/connection-recovery.ts`).
- `scheduleReconnect` usa `computeBackoffDelayMs` (exponencial `1000ms *
  2^tentativa`, teto 8s, **com jitter simétrico**), exceto num fechamento por
  `[EVENT:server_draining]`/código 4009, que reconecta quase na hora (jitter
  curto fixo) — o backend já avisou de propósito.
- Toda reconexão pede `?resumeSessionId={sessionId anterior}` — lido de
  `localSessionIdRef.current` (o último CONFIRMADO) só quando
  `signalingPhaseRef === "recovering"`. Se o backend ainda estiver segurando a
  vaga (ver "Retomada de sessão" acima), o mesmo `sessionId` volta e nada
  muda para os outros participantes.
- `online`, `visibilitychange` (aba voltou visível) e `pageshow` (retomada de
  suspensão do SO) disparam `nudgeReconnect`, que cancela o backoff pendente e
  chama `connection.connect(...)` — a própria trava de tentativa única decide
  se isso produz uma tentativa nova ou vira no-op.
- Código de fechamento `4004` (sala removida pelo backend) continua definitivo
  — não reconecta, dispara `onVoiceChannelUnavailable`.
- Código **4012** (lease perdido, ver "Criação e encerramento"):
  `forceFreshSessionRef` faz a próxima tentativa ir **sem**
  `resumeSessionId` (jitter largo de 1–6 s, para uma queda do Redis que
  derruba todos de uma vez não virar avalanche; um **segundo 4012 em menos de
  5 min** espera ~1 min, mostra um aviso com "Tentar agora" e deixa o dock em
  "Conexão instável"/"Sem conexão — tentando de novo" pela janela inteira —
  `sessionLostRetry` em `call-connection-state.ts`); o `signal_ready` vem
  com sessionId nova, a malha é reconstruída (os outros já receberam
  `peer_left` da sessão antiga e recebem `peer_joined` da nova) e a tela é
  republicada de propósito.
- **A voz nunca desiste sozinha** (2026-11-01): backoff de 1 a 8 s
  (`VOICE_RECONNECT_BACKOFF`), sem limite de tentativas. Depois do teardown de
  60 s (`teardownAfterSignalingLoss`) a chamada fica em `offline-retrying` —
  a malha velha é desmontada e a tela para com aviso, mas a pessoa continua na
  sala e o dock mostra "Sem conexão — tentando de novo", sem toast a cada
  tentativa. O botão "Tentar novamente" (`RoomClientHandle.retryVoiceConnection`)
  só antecipa a próxima tentativa.
- **Estado em camadas** (`frontend/app/room-client/call-connection-state.ts`,
  `RoomClientHandle.getCallConnectionState` + prop
  `onCallConnectionStateChange`): voz (`idle|connecting|connected|degraded|
  recovering|offline-retrying`, com `nextRetryAt`), presença
  (`confirmed|unconfirmed` — `signal_ready` e `heartbeat_ack.rosterActive`),
  SFU (`idle|connecting|connected|recovering|failed`) e tela
  (`idle|starting|live|recovering|mesh-fallback|stopped` + motivo). O dock do
  workspace mostra "Voz conectada" só com voz conectada **e** presença
  confirmada; senão "Conectando…", "Reconectando…", "Conexão instável" ou "Sem
  conexão — tentando de novo", sempre com o botão de desconectar — ninguém sai
  da chamada em silêncio. Antes "conectado" era só a intenção local
  (`isConnectedToVoice = Boolean(activeVoiceChannelId)`).
- `signal_ready` decide retomada-vs-nova **antes** de reenviar as intenções
  pendentes (`flushPendingSignalIntents`); numa sessão nova o anúncio de tela
  pendente é descartado (apontava para a publicação SFU morta).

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
(rollback da própria oferta quando necessário) e quem ignora a oferta
recebida, usando a mesma comparação do restart assimétrico. A decisão pura
`decideOfferCollision` segue o padrão canônico: há prontidão para oferta
quando não existe oferta local em construção e o estado é `stable` **ou** uma
resposta remota está sendo aplicada. Assim, `isSettingRemoteAnswerPendingRef`
abre a janela segura para a próxima oferta em vez de criar uma colisão falsa.
O rollback só ocorre no peer educado e fora de `stable`.
`ignoreOfferRef` também filtra os candidatos ICE de uma
oferta deliberadamente ignorada. `makingOfferRef` é checado antes de
`offerToPeer`/`renegotiatePeer`/`restartIcePeer` criarem uma oferta nova,
impedindo duas ofertas locais concorrentes no mesmo par.
`renegotiatePeer`/`offerToPeer` enfileiram (`pendingRenegotiationRef`) em vez
de desistir quando o par não está `"stable"` (ou já tem oferta em voo), e
disparam de novo assim que `peer.onsignalingstatechange` anuncia `"stable"`.
Falha em `setLocalDescription`/`setRemoteDescription`/envio da oferta é
capturada com diagnóstico (`console.warn`) e reenfileirada. Se o WebSocket
volta enquanto há `have-local-offer`, `signal_ready` reenvia a descrição
local e rearma o watchdog; se ainda não havia oferta, a renegociação pendente
é retomada assim que o peer volta a `stable`.

**Fila serializada de mensagens recebidas:** `nextSocket.onmessage` só faz o
`JSON.parse` e empurra para uma `AsyncSerialQueue` (`frontend/app/room-client/async-message-queue.ts`)
— processamento nunca concorrente, uma mensagem por vez, na ordem de chegada.
Uma mensagem que lança erro (síncrono ou de uma rejeição assíncrona real, ex.:
`setRemoteDescription` falhando no meio) é capturada e logada sem travar as
próximas. Limite de itens pendentes (`maxPending`) descarta com aviso em vez
de crescer sem fim; a fila é descartada (`dispose()`) ao trocar de sala/sair
da chamada.

### Persistência da conexão (2026-12-02, "preso em Reconectando, só F5 resolve")

Causas corrigidas na raiz (testes em `tests/async-message-queue.test.mjs`,
`tests/voice-signal-connection.test.mjs`, `tests/connection-recovery.test.mjs`,
`tests/realtime-resilience.test.mjs`):

- **Fila com prazo por item.** Fechar um `RTCPeerConnection` com
  `createOffer`/`setLocalDescription`/`setRemoteDescription` pendente deixa a
  promise pendente para sempre; a fila esperava sem prazo, morria, e o próximo
  `signal_ready` nunca era processado (o `lastActivityAt` era atualizado antes
  da fila, então o liveness não percebia). Agora `AsyncSerialQueue` tem
  `itemTimeoutMs` (`SIGNAL_QUEUE_ITEM_TIMEOUT_MS`, 10 s): o item vencido é
  avisado (`Concord:` + contador no relatório de conexão) e a fila segue;
  `isStale` descarta itens de uma época que já não vale.
- **`signal_ready` confirmado na chegada.** `onMessage` chama
  `connection.confirmReady(epoch)` antes de empurrar para a fila, então o prazo
  de 8 s nunca vence por causa de um item lento na frente. FE-07 continua:
  "conectado" só depois de um `signal_ready` de verdade; a reconciliação da
  malha segue na fila, em ordem, e o `confirmReady` repetido é no-op.
- **Tentativa que lança não trava.** Uma exceção em `onTicket` (ex.:
  `setConfiguration` recusando a configuração ICE) ou em `createSocket`
  deixava `connecting = true` para sempre. Agora vira `onTicketFailed`; e
  `installIceConfiguration`/`forceRelayConfiguration` têm try/catch por par.
- **Socket abandonado, não esperado.** Os prazos de liveness, de
  `signal_ready` e de abertura soltam os handlers, chamam `close()` de melhor
  esforço e disparam `onSocketClose` na hora com um código local
  (`SIGNAL_LOCAL_CLOSE_CODES`: 4900 liveness, 4901 signal_ready, 4902
  abertura, 4903 socket preso fechando, 4905 reinício do vigia). Com o TCP
  morto o `onclose` levava ~1 min ou nunca vinha, e `online`/`visibilitychange`/
  `pageshow` eram engolidos porque `connect()` só aceitava socket `CLOSED`;
  agora `connect()` também abandona um socket preso em `CLOSING`. O backend
  trata 4900+ como queda (linger), não como saída.
- **Falha do ticket classificada** (`classifyTicketFailure` em
  `connection-recovery.ts`): 401 → sai da chamada pedindo login; 403/404 → sai
  como no 4004; 409/429 → respeita `retryAfterMs`/`Retry-After` (lido em
  `ApiError.retryAfterMs`); 409 de retomada depois do linger (75 s) → entra com
  sessão nova; o resto segue o backoff.
- **4010 "Retomada expirada" → sessão nova** (`closeCodeForcesFreshSession`,
  igual ao 4012); antes repetia o mesmo `resumeSessionId` para sempre.
  `getResumeSessionId` usa `resumeSessionIdFor`.
- **Vigia de chamada presa** (`shouldHardResetVoice`, a cada
  `STUCK_VOICE_CHECK_MS` = 5 s e nos eventos `online`, `visibilitychange`,
  `pageshow`, `focus` e `resume` do Page Lifecycle): fora de "connected" há
  mais de 90 s, ou conectada sem presença confirmada há mais de 60 s → refaz
  tudo com sessão nova (conexão e fila novas, `closeVoiceMesh({ keepSignalIntents: true })`,
  `forceFreshSessionRef`); a mesma fase de tentativa há mais de 30 s → troca só
  a conexão, mantendo a retomada (sessão nova só depois do linger). Nunca sem
  rede, e no máximo uma vez a cada 90 s. O microfone continua; a tela ainda
  capturada é republicada pelo caminho de sessão nova do `signal_ready`
  (`localSessionIdRef` fica como "a última confirmada" justamente para isso).
- **Relatório de conexão presa** (`frontend/app/room-client/connection-report.ts`,
  ADR 0006 extensão de 2026-12-02): `observeConnectionEpisode` registra o
  episódio (fase, tentativa, `readyState`, código e motivo do fechamento,
  status do ticket, retomada, itens vencidos da fila, reinício, pares por
  estado, visibilidade, `navigator.onLine`) e, quando a chamada volta, manda
  uma vez se durou ≥ 45 s ou exigiu reinício (`kind: "connection"`, mesmo
  opt-out `dispeak-stream-quality-report`, toast "Relatório de conexão
  enviado"). Nunca IP, candidato ICE, SDP, token ou URL.

## Ciclo de vida da página (BFCache, aba oculta)

`frontend/app/workspace-client.tsx` registra `pagehide` para dois efeitos colaterais
de rede best-effort: sair da presença de voz (`POST /api/voice/presence/leave`)
e encerrar uma ligação privada (`POST /api/private-calls/{id}/end`). **Bug
real corrigido nesta rodada**: o handler de presença de voz não checava
`event.persisted` — `pagehide` dispara não só ao fechar a aba de verdade, mas
também ao entrar no BFCache (navegação para trás/frente, um app mobile que
suspende a aba trocando de app), casos em que `event.persisted === true` e a
página volta pelo `pageshow` segundos depois (ver `nudgeReconnect` do hub)
sem que a sinalização ou a malha WebRTC tenham necessariamente caído. Sem a
checagem, um `pagehide` temporário apagava a presença de uma chamada que ia
ser retomada — a pessoa "sumia" da sidebar sem ter saído. Os dois handlers
agora recebem `event: PageTransitionEvent` e retornam cedo se
`event.persisted`, no mesmo padrão já usado pelo `pagehide` da presença geral
(`POST /api/presence/leave`, mais acima nesta seção).

## Limpeza de conexões antigas

- Backend: fechamento normal (código 1000) remove a vaga na hora; qualquer
  outro motivo chama `BeginLingerOrRemoveAsync` por `LingerGraceSeconds`
  (75s)
  antes de remover de verdade (ver
  "Retomada de sessão" acima). `CloseRoomAsync` força o fechamento de
  todos os sockets de uma sala (e cancela vagas adormecidas dela) ao deletar
  servidor/canal.
- Cliente: cleanup do `useEffect` de `activeVoiceChannelId` (saída manual —
  desligou, trocou de canal, desmontou) fecha o socket com código 1000
  (o backend não linga isso de propósito), zera refs, chama `closeVoiceMesh()`,
  `stopCurrentScreen(false)`, `stopCamera(false)`. Paradas ocorridas durante
  uma queda temporária ficam na `SignalIntentQueue`; numa saída definitiva,
  não são carregadas para a próxima sala. Um segundo efeito de
  desmonte total para timers de tela, heartbeat de sync, player do YouTube,
  medidor de microfone e o supressor de voz.

## Estados compartilhados

O socket .NET e o `Client` que o envolve continuam locais à réplica. Roster,
presença de voz, tickets, leases, vaga `lingering`/`claimed`, geração de posse
e snapshot sincronizado ficam no `IVoiceRealtimeBackplane`. Sem `REDIS_URL`,
o backplane em memória mantém tudo no processo; com Redis, o estado é global
e usa TTL mais compare-and-set por proprietário/geração.

`ChatTypingRegistry` continua local ao processo:
`ConcurrentDictionary<string, ConcurrentDictionary<Guid,Entry>>` chaveado por
`"{scope}:{roomId:N}"` (`scope` = `"channel"` ou `"direct"`); `List()` remove
entradas com `SeenAt` mais velho que **4 segundos** na própria leitura (TTL
implícito, sem timer de fundo), e nunca devolve o próprio viewer.

**Backplane multi-instância (`IVoiceRealtimeBackplane`, `backend/Realtime/VoiceRealtimeBackplane.cs`).**
`RouteSignalAsync` publica quando o alvo não está na instância local, e cada
réplica assina uma vez para entregar envelopes aos sockets que possui. A
mesma fonte compartilhada alimenta `signal_ready`, presença e retomada. As
operações de claim, transferência, renovação, presença e remoção são
atômicas; uma rotina atrasada da réplica anterior não consegue sobrescrever
ou apagar a geração atual. Detalhe completo em
[`arquitetura.md`](../../.claude/docs/arquitetura.md#backplane-de-sinalização-multi-instância-ivoicerealtimebackplane).

## Possíveis condições de corrida

1. **Escalabilidade horizontal ainda exige validação real**: o contrato e as
   corridas entre réplicas estão cobertos com duas registries e store
   compartilhado em memória, mas a suíte Redis real é pulada sem
   `REDIS_URL_TEST`. Antes de escalar no Railway, valide Redis/Valkey real,
   Pub/Sub, Lua/TTL e o roteamento de WebSockets sob deploy. Digitação segue
   local à réplica; o roster/presença usado pela sinalização já é global.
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
4. **Reinício/deploy**: com Redis, tickets, roster, snapshot e o registro do
   proxy SFU sobrevivem ao processo pelo próprio TTL, e o cliente retoma a
   mesma sessão em outra réplica. Sem Redis, esse estado é local e um restart
   força sessão nova; a revisão do roster recomeça numa `rosterEpoch` nova (o
   cliente não a descarta) e os 400 tipados do proxy SFU levam quem transmite
   a republicar. Digitação sempre some no restart, por ser efêmera e local.
5. **Pedido de republicação SFU** (`sfu_republish_request`) chega a quem
   transmite enquanto ele já está recuperando: ignorado (uma recuperação por
   vez; cooldown de 8 s). Vários espectadores pedindo ao mesmo tempo viram uma
   única recuperação.

## Testes

`tests/backend/VoiceSignalingTests.cs` cobre `CreateTicketAsync` (entropia,
unicidade, isolamento por sala/canal, emissão em massa, `resumeSessionId`
não confiável sem vaga adormecida real) e o flag `IsDraining`.
`tests/backend/VoiceSignalingConcurrencyTests.cs` dirige `RunAsync` de ponta
a ponta com `WebSocket` falso e duas registries: cobre vinte claims
concorrentes com um único vencedor, retomada na mesma instância sem
`peer_left`, transferência de ownership para outra instância e entrega do
snapshot sincronizado a um participante tardio conectado noutra réplica.
`tests/backend/VoiceRealtimeBackplaneTests.cs` cobre o contrato de
`IVoiceRealtimeBackplane` (`InMemoryVoiceRealtimeBackplane`): relay entre
duas instâncias simuladas compartilhando um `InMemorySignalBus`, isolamento
por sala, claim atômico sem extensão de TTL, ativação/renovação, proteção
contra presença atrasada, limpeza de snapshot e parsing de `REDIS_URL` de
provedor. Um teste de integração
(`RedisVoiceRealtimeBackplane_conecta_e_reporta_saude_quando_ha_um_servidor_real`)
só roda de verdade contra um Redis real se a variável `REDIS_URL_TEST`
estiver definida no ambiente de teste — sem Redis disponível, o teste é
pulado explicitamente (não finge sucesso). `ListPresence` (heartbeat renova
`LastSeen`/responde `heartbeat_ack`, `Snapshot()` sempre carrega `SessionId`)
ganhou cobertura nova em `VoiceSignalingConcurrencyTests.cs` nesta rodada;
`ChatTypingRegistry` continua sem teste dedicado.
`tests/backend/VoiceSessionPersistenceTests.cs` (2026-11-01) cobre o lease
expirado fechando com 4012 e publicando `peer_left`, a exceção transitória do
backplane mantendo o socket (`heartbeat_ack` com `rosterActive=false`), a
retomada emitindo `Updated`, a `rosterEpoch` por processo, a saída de uma aba
marcando só a própria sessão (RT-01) e o roteamento 1:1 de
`sfu_republish_request`. `tests/call-connection-state.test.mjs` cobre a
máquina de estados em camadas e os rótulos do dock.
`tests/backend/VoiceRosterBridgeTests.cs` cobre a entrega ORDENADA de
`RosterChanged` ao hub de workspace mesmo com latências artificiais variáveis
por evento, isolamento de falha e `revision`/`sessionId` no payload.
`tests/connection-recovery.test.mjs` cobre a matemática pura do lado cliente
(politeness, decisão de colisão de oferta, backoff, filtragem de candidato por
ICE ufrag, janela de estabilidade ICE, agregação de status, teardown por
perda de sinalização e `decideSessionResumption`) e
`tests/async-message-queue.test.mjs` cobre a fila serializada (ordem,
isolamento de erro, rejeição assíncrona real capturada, limite, `clear()`/
`dispose()`). `tests/voice-signal-connection.test.mjs` cobre a máquina de
conexão por época com fetch/socket/timers falsos (single-flight sob dez
chamadas concorrentes, descarte de resultado de época obsoleta inclusive
durante `dispose()`, socket antigo nunca processa mensagem depois de
substituído, `onopen` nunca marca pronto, timeout de `signal_ready`).
`tests/voice-roster.test.mjs` cobre a reconciliação de presença por sessão
(duas abas do mesmo usuário, snapshot autoritativo sem fantasma nem
apagar sessão mais nova, revisão por canal). `tests/realtime-resilience.test.mjs`
trava os timeouts/heartbeat do hub, a preservação do peer durante queda do
backend, o descarte de sessão obsoleta, o backoff single-flight do polling de
chat, o uso real de `VoiceSignalConnection`/`decideSessionResumption` em
`room-client.tsx`, `pagehide` de voz/ligação privada respeitando
`event.persisted` e a reconciliação por sessão em `workspace-client.tsx`. Ver
[testing.md](testing.md).
