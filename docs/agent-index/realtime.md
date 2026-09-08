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
   nova emissão (sem job de fundo dedicado).
2. Cliente abre `GET /ws/calls/{roomId}?ticket=...` → `AcceptAsync`
   (`VoiceSignaling.cs`:121) consome o ticket (remove do dicionário, valida
   `roomId` e expiração) → upgrade para WebSocket.
3. `RunAsync` registra o `Client` em `_rooms[roomId]`, manda
   `[EVENT:signal_ready]{sessionId,peers[]}` só para quem entrou, e
   `[EVENT:peer_joined]` para os demais da sala.
4. Loop de leitura: buffer de 16KB, `MemoryStream` monta a mensagem completa
   (suporta fragmentação), rejeita payload >256.000 bytes, e qualquer `type`
   desconhecido é **silenciosamente ignorado** (não gera erro nem log —
   risco de mudança de protocolo passar despercebida, ver `unresolved.md`).
5. No `finally` do loop: remove o cliente da sala, avisa os demais com
   `[EVENT:peer_left]`, remove a sala do dicionário se ficou vazia, libera o
   `SemaphoreSlim` de envio.
6. `CloseRoomAsync` (chamado ao deletar servidor/canal em `Program.cs`
   546/556) remove tickets pendentes da sala e fecha à força todos os
   sockets abertos com código **4004** — o cliente trata esse código como
   "sala removida" e não tenta reconectar.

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

Cliente (`app/room-client.tsx`): `scheduleReconnect` com backoff exponencial
`1000ms * 2^tentativa`, até um teto de 8s, reabrindo com um ticket novo a
cada tentativa. Código de fechamento `4004` (sala removida pelo backend) é
tratado como definitivo — não reconecta, dispara
`onVoiceChannelUnavailable`.

**ICE restart** (na malha WebRTC, não no WS de sinalização):
`handleIceConnectionState` agenda `restartIcePeer` com delay assimétrico —
o par cujo `sessionId` é "menor" por `localeCompare` reinicia primeiro
(0ms vs +2500ms), e o estado `disconnected` espera 4s a mais que `failed`
antes de agir — para os dois lados não tentarem restart ao mesmo tempo.

## Limpeza de conexões antigas

- Backend: `finally` do loop de leitura sempre remove o cliente da sala e
  libera semáforos, mesmo em erro; `CloseRoomAsync` força o fechamento de
  todos os sockets de uma sala ao deletar servidor/canal.
- Cliente: cleanup do `useEffect` de `activeVoiceChannelId` fecha o socket
  com código 1000, zera refs, chama `closeVoiceMesh()`,
  `stopCurrentScreen(false)`, `stopCamera(false)`. Um segundo efeito de
  desmonte total para timers de tela, heartbeat de sync, player do YouTube,
  medidor de microfone e o supressor de voz.

## Estados compartilhados (em memória do processo backend)

Salas ativas, tickets pendentes, sessões WS conectadas, presença "quente" —
todos em `ConcurrentDictionary` estáticos de `VoiceSignalingRegistry`.
`ChatTypingRegistry` é análogo: `ConcurrentDictionary<string,
ConcurrentDictionary<Guid,Entry>>` chaveado por `"{scope}:{roomId:N}"`
(`scope` = `"channel"` ou `"direct"`); `List()` remove entradas com
`SeenAt` mais velho que **4 segundos** na própria leitura (TTL implícito,
sem timer de fundo), e nunca devolve o próprio viewer.

## Possíveis condições de corrida

1. **Escalabilidade horizontal**: todo o estado acima é de um único
   processo. Se o backend rodar com múltiplas réplicas sem sticky sessions
   ou um backplane compartilhado, sinalização, presença "quente" e
   digitação quebram silenciosamente entre pares conectados a réplicas
   diferentes — nenhum erro visível, só mensagens que nunca chegam.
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

`tests/backend/VoiceSignalingTests.cs` cobre só `CreateTicket` (entropia,
unicidade, isolamento por sala/canal, emissão em massa). **Não há teste**
para `AcceptAsync`, roteamento de mensagens, `CloseRoomAsync`,
`ListPresence`, nem para `ChatTypingRegistry`. Ver [testing.md](testing.md).
