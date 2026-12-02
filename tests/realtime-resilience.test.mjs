import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);

test("queda do backend não inicia tempestade de peers nem mantém socket meio-aberto", async () => {
  const [room, workspace, backend] = await Promise.all([
    readFile(new URL("frontend/app/room-client.tsx", root), "utf8"),
    readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8"),
    readFile(new URL("backend/Realtime/WorkspaceRealtime.cs", root), "utf8"),
  ]);

  assert.match(room, /SIGNALING_RECONNECT_GRACE_MS = 60_000/);
  assert.match(room, /if \(!voicePeerInfoBySessionRef\.current\.has\(data\.senderSessionId\)\) return/);
  assert.match(room, /iceCandidateMatchesRemoteDescription\(data\.candidate, peer\.remoteDescription\)/);
  assert.match(room, /pending\.length < 128/);
  assert.match(room, /signalSocketRef\.current\?\.readyState !== WebSocket\.OPEN[\s\S]*?pendingRenegotiationRef\.current\.add\(targetSessionId\)[\s\S]*?return/);

  assert.match(workspace, /WORKSPACE_TICKET_TIMEOUT_MS = 8_000/);
  assert.match(workspace, /WORKSPACE_SOCKET_OPEN_TIMEOUT_MS = 10_000/);
  assert.match(workspace, /WORKSPACE_HEARTBEAT_MS = 15_000/);
  assert.match(workspace, /WORKSPACE_STALE_AFTER_MS = 45_000/);
  assert.match(workspace, /nextSocket\.close\(4000, "heartbeat timeout"\)/);
  assert.match(backend, /BuildMessage\("heartbeat_ack", null\)/);
});

test("polling do chat é single-flight e recua durante 502", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  assert.match(room, /MESSAGE_POLL_MAX_BACKOFF_MS = 30_000/);
  assert.match(room, /TYPING_POLL_MAX_BACKOFF_MS = 12_000/);
  assert.doesNotMatch(room, /window\.setInterval\(loadMessages/);
  assert.doesNotMatch(room, /window\.setInterval\(refreshTyping/);
  assert.match(room, /timer = window\.setTimeout\(\(\) => void loadMessages\(\), delay\)/);
  assert.match(room, /timer = window\.setTimeout\(\(\) => void refreshTyping\(\), delay\)/);
});

// Trava a correção da máquina de conexão de sinalização de voz (época +
// trava de tentativa única + "conectado" só depois de signal_ready) — a
// lógica em si mora em app/room-client/voice-signal-connection.ts, testada
// de ponta a ponta com fakes em tests/voice-signal-connection.test.mjs; aqui
// só travamos que room-client.tsx REALMENTE usa esse módulo do jeito certo,
// por regex sobre o código-fonte (mesmo estilo dos outros testes deste arquivo).
test("connectSocket usa a máquina de conexão por época em vez de checar só signalSocketRef", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");

  assert.match(room, /import \{ VoiceSignalConnection, SIGNAL_LOCAL_CLOSE_CODES, type SignalConnectCallbacks, type SignalConnectDeps, type SignalSocketLike \} from "\.\/room-client\/voice-signal-connection"/);
  assert.match(room, /let connection = new VoiceSignalConnection<\{ ticket: string; sessionId: string \} & TurnConfiguration>\(\)/);
  assert.match(room, /voiceSignalConnectionRef\.current = connection/);

  // Bug real corrigido: NUNCA mais grava o sessionId do TICKET (candidato)
  // direto na ref de sessão confirmada — só handleSignalMessage confirma,
  // depois de decidir resume-vs-nova (decideSessionResumption).
  assert.doesNotMatch(room, /localSessionIdRef\.current = result\.sessionId/);
  assert.doesNotMatch(room, /localSessionIdRef\.current = ticket\.sessionId/);
  assert.match(room, /decideSessionResumption\(previousConfirmedSessionId, data\.sessionId\)/);
  assert.match(room, /localSessionIdRef\.current = data\.sessionId;/);

  // onopen (aqui: onSocketOpen) nunca marca "connected" — só signal_ready
  // (via confirmReady, chamado de dentro de handleSignalMessage) pode.
  assert.match(room, /onSocketOpen: \(socket\) => \{[\s\S]*?signalSocketRef\.current = socket/);
  assert.doesNotMatch(room, /onSocketOpen: \(socket\) => \{[\s\S]{0,400}signalingPhaseRef\.current = "connected"/);
  assert.match(room, /if \(!voiceSignalConnectionRef\.current\?\.confirmReady\(epoch\)\) return;/);
  assert.match(room, /phase === "ready"\) \{[\s\S]{0,400}signalingPhaseRef\.current = "connected";/);

  // Timeout dedicado de signal_ready (distinto do timeout de abertura do
  // socket) e liveness pós-ready (heartbeat sozinho não bastava — ver
  // heartbeat_ack em VoiceSignaling.cs).
  assert.match(room, /SIGNAL_READY_TIMEOUT_MS = 8_000/);
  assert.match(room, /SIGNAL_LIVENESS_STALE_MS = 35_000/);
  assert.match(room, /SIGNAL_HEARTBEAT_MS = 5_000/);
  assert.match(room, /sendHeartbeat\(\);[\s\S]*?setInterval\(sendHeartbeat, SIGNAL_HEARTBEAT_MS\)/);
  assert.match(room, /signalReadyTimeoutMs: SIGNAL_READY_TIMEOUT_MS/);
  assert.match(room, /livenessStaleMs: SIGNAL_LIVENESS_STALE_MS/);

  // Mensagens carregam a época de quem as recebeu — handleSignalMessage
  // recebe epoch explicitamente, não só a mensagem.
  assert.match(room, /async function handleSignalMessage\(data: SignalMessage, epoch: number\)/);
  assert.match(room, /new AsyncSerialQueue<\{ message: SignalMessage; epoch: number \}>/);
});

test("VoiceSignalConnection: época/trava única/fases documentadas no módulo extraído", async () => {
  const connectionModule = await readFile(new URL("frontend/app/room-client/voice-signal-connection.ts", root), "utf8");
  assert.match(connectionModule, /if \(this\.disposed \|\| this\.connecting\) return;/);
  assert.match(connectionModule, /if \(this\.currentSocket && this\.currentSocket\.readyState !== SIGNAL_SOCKET_CLOSED\) return;/);
  assert.match(connectionModule, /confirmReady\(epoch: number\): boolean/);
  assert.match(connectionModule, /if \(!isCurrentSocket\(\)\) return; \/\/ socket obsoleto/);
});

// Page lifecycle: um pagehide que entra no BFCache (event.persisted===true)
// nunca pode apagar presença de voz nem encerrar uma ligação privada que a
// própria página vai retomar pelo pageshow — bug real corrigido nesta rodada
// (o handler de voz não checava `persisted` nenhuma vez antes).
test("pagehide de voz e de ligação privada respeitam event.persisted (BFCache)", async () => {
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  assert.match(workspace, /const leaveOnPageHide = \(event: PageTransitionEvent\) => \{\s*if \(event\.persisted\) return;/);
  assert.match(workspace, /const endOnPageHide = \(event: PageTransitionEvent\) => \{\s*if \(event\.persisted\) return;/);
});

// Roster/sidebar por SESSÃO, não só por usuário — ver app/workspace-client/voice-roster.ts.
test("roster de voz é reconciliado por sessão (duas abas do mesmo usuário não se apagam)", async () => {
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  const voiceRoster = await readFile(new URL("frontend/app/workspace-client/voice-roster.ts", root), "utf8");
  const signaling = await readFile(new URL("backend/Realtime/VoiceSignaling.cs", root), "utf8");
  const models = await readFile(new URL("backend/Contracts/Models.cs", root), "utf8");

  assert.match(workspace, /voiceRosterStoreRef = useRef\(createVoiceRosterStore\(\)\)/);
  assert.match(workspace, /function removeRealtimePresence\(userId: string, sessionId\?: string\)/);
  assert.match(workspace, /reconcileVoiceRosterSnapshot\(voiceRosterStoreRef\.current, result\.members/);
  assert.match(voiceRoster, /export type VoiceRosterStore = Map<string, Map<string, VoiceRosterEntry>>/);
  assert.match(voiceRoster, /export function reconcileVoiceRosterSnapshot/);

  // sessionId chega até o payload de VoicePresence/voice_roster_changed —
  // sem isso a reconciliação por sessão no cliente não teria como funcionar.
  // (CallStartedAt veio depois, opcional, sem quebrar o contrato)
  assert.match(models, /Guid SessionId = default(, DateTimeOffset\? CallStartedAt = null)?\)/);
  assert.match(signaling, /public void Touch\(\) => Interlocked\.Exchange\(ref _lastSeen, DateTimeOffset\.UtcNow\.ToUnixTimeMilliseconds\(\)\)/);
});

// Bug real observado em produção: um blip curto do backend (Railway
// reiniciando) faz o WebSocket de sinalização ficar "ready" por poucos
// segundos e cair (código 1006) antes do ICE ter qualquer chance de
// convergir. Sem checar a estabilidade da sinalização, o watchdog de
// conectividade recriava o RTCPeerConnection repetidamente (visto nos logs
// como "negociação com par não convergiu a tempo" duas vezes seguidas para o
// mesmo par), sem nunca poder ter sucesso — só gerando churn.
test("watchdog de conectividade so recria o peer com sinalizacao estavel", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");

  assert.match(room, /const SIGNAL_STABILITY_WINDOW_MS = 5_000;/);
  assert.match(room, /const signalReadySinceRef = useRef<number \| null>\(null\);/);

  // onPhaseChange: "ready" marca desde quando está estável; qualquer outra
  // fase (nova tentativa, mesmo que rapidíssima) zera a contagem.
  assert.match(room, /if \(phase === "ready"\) \{[\s\S]{0,600}signalReadySinceRef\.current = Date\.now\(\);/);
  assert.match(room, /\} else \{[\s\S]{0,600}signalReadySinceRef\.current = null;/);

  // armConnectivityWatchdog: recriar o peer exige socket aberto E sinalização
  // estável há SIGNAL_STABILITY_WINDOW_MS — reusa a mesma iceRouteIsStable do
  // ICE_STABILITY_WINDOW_MS, não uma checagem paralela inventada.
  assert.match(room, /const signalingStable = iceRouteIsStable\(signalReadySinceRef\.current, Date\.now\(\), SIGNAL_STABILITY_WINDOW_MS\);/);
  assert.match(room, /if \(stillWanted && \(signalSocketRef\.current\?\.readyState !== WebSocket\.OPEN \|\| !signalingStable\)\) \{[\s\S]{0,150}pendingRenegotiationRef\.current\.add\(targetSessionId\)/);
});

// Bug real reportado por usuários: a assinatura de uma transmissão de tela
// pelo SFU (CloudflareSfuSession.subscribe) falhava com "Não foi possível
// concluir a operação" durante um blip curto do backend, e o único retry
// (1,5s depois) ainda caía dentro da mesma janela de instabilidade — a
// transmissão simplesmente não aparecia pro espectador, sem mais tentativas.
// Isso levou gente a migrar pra outra plataforma. A correção troca o retry
// único por várias tentativas com backoff (mesmo helper já usado no polling
// de chat e na reconexão de sinalização — computeBackoffDelayMs).
test("assinatura de transmissão pelo SFU tenta várias vezes com backoff antes de desistir", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");

  assert.match(room, /const SFU_SUBSCRIBE_MAX_ATTEMPTS = 4;/);
  assert.match(room, /const SFU_SUBSCRIBE_RETRY_BASE_MS = 1_000;/);
  assert.match(room, /const SFU_SUBSCRIBE_RETRY_CAP_MS = 4_000;/);

  assert.match(room, /async function subscribeSfuTracksWithRetry\(sfu: CloudflareSfuSession, tracks: SfuTrackDescriptor\[\], onFirstFailure: \(\) => void, options: SfuSubscribeOptions = \{\}\): Promise<MediaStream> \{[\s\S]{0,600}for \(let attempt = 0; ; attempt\+\+\) \{/);
  assert.match(room, /if \(attempt >= SFU_SUBSCRIBE_MAX_ATTEMPTS - 1\) throw error;/);
  assert.match(room, /computeBackoffDelayMs\(attempt, \{ baseMs: SFU_SUBSCRIBE_RETRY_BASE_MS, capMs: SFU_SUBSCRIBE_RETRY_CAP_MS \}\)/);

  assert.doesNotMatch(room, /SFU_SUBSCRIBE_RETRY_DELAY_MS/);
});

// Reclamação real de usuário: o indicador "ao vivo" aparece, mas quem tenta
// assistir recebe só um erro de assinatura do SFU e nunca vê a transmissão —
// mesmo com a ligação de voz (sempre P2P) já aberta com quem está
// transmitindo. A correção: quando a PRIMEIRA tentativa de assinatura pelo
// SFU falha (sessão nunca abriu, ou a chamada HTTP de negociação falhou), o
// espectador já pede a MESMA tela direto pelo par mesh que já existe — não
// espera as tentativas com backoff restantes esgotarem (~8s) para ter
// imagem; o SFU continua tentando se recuperar em paralelo.
test("assinatura da tela pelo SFU falhando pede fallback por P2P já na primeira falha", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const types = await readFile(new URL("frontend/app/room-client/types.ts", root), "utf8");

  assert.match(types, /\{ type: "request_mesh_fallback"; streamId: string \}/);

  // addScreenTracksToMeshPeer é a ÚNICA rotina que põe a track de tela num
  // par da malha — reaproveitada por quem entra depois (createVoiceMeshPeer),
  // pelo fallback de publicação inteira (publishScreenToMesh) e por este
  // fallback por espectador, sem reinventar a lógica em cada lugar.
  assert.match(room, /function addScreenTracksToMeshPeer\(targetSessionId: string, peer: RTCPeerConnection, stream: MediaStream\)/);
  // (o par novo durante a ponte P2P é marcado como sender de ponte — ver retireScreenMeshBridge)
  assert.match(room, /if \(screen && !screenSfuPublicationRef\.current && !screenTransportStartingRef\.current\) \{\s*addScreenTracksToMeshPeer\(targetSessionId, peer, screen\);/);
  assert.match(room, /for \(const \[sessionId, peer\] of voiceMeshPeersRef\.current\) \{[^}]*addScreenTracksToMeshPeer\(sessionId, peer, stream\);/);

  // Caminho "SFU nunca abriu": instantâneo, sem retry possível mesmo.
  assert.match(room, /if \(!sfu\) \{[\s\S]{0,200}requestScreenMeshFallback\(senderSessionId, streamId\)/);
  // Caminho "SFU abriu mas a assinatura falhou": dispara na PRIMEIRA falha
  // (attempt === 0), não depois de esgotar SFU_SUBSCRIBE_MAX_ATTEMPTS.
  assert.match(room, /async function subscribeSfuTracksWithRetry\(sfu: CloudflareSfuSession, tracks: SfuTrackDescriptor\[\], onFirstFailure: \(\) => void, options: SfuSubscribeOptions = \{\}\): Promise<MediaStream> \{[\s\S]{0,300}if \(attempt === 0\) onFirstFailure\(\);/);
  // Na volta ao SFU (sfu-return.ts) a pessoa já está no P2P: só a primeira assinatura pede P2P na primeira falha.
  assert.match(room, /subscribeSfuTracksWithRetry\(sfu, tracks, \(\) => \{ if \(!returning\) requestScreenMeshFallback\(senderSessionId, streamId\); \}, \{/);
  // a mesma rotina serve a webcam pelo SFU (ADR 0003): quem não assina pede a webcam por P2P
  assert.match(room, /camera\?\.id === data\.streamId && peer && !cameraMeshSendersRef\.current\.has\(senderSessionId\)\) \{\s*addCameraTrackToMeshPeer\(senderSessionId, peer, camera\);/);
  assert.match(room, /function requestScreenMeshFallback\(senderSessionId: string, streamId: string\) \{[\s\S]{0,200}dataChannel\?\.readyState === "open"/);

  // Lado do transmissor: recebe o pedido pelo canal de dados já existente com
  // ESTE espectador e só atende se a tela pedida ainda é a que está no ar.
  assert.match(room, /if \(data\.type === "request_mesh_fallback"\) \{[\s\S]{0,700}screen\?\.id === data\.streamId && peer[\s\S]{0,200}addScreenTracksToMeshPeer\(senderSessionId, peer, screen\)/);
});

// Item 3 — "nunca duas plataformas conectadas na mesma conta ao mesmo tempo":
// a conexão mais NOVA expulsa a mais ANTIGA só quando a plataforma (web vs
// desktop) é DIFERENTE — abas/dispositivos da MESMA plataforma continuam
// coexistindo (decisão deliberada, ver teste de roster por sessão acima).
test("exclusividade de voz cross-plataforma: platform viaja no ticket e só expulsa plataforma diferente", async () => {
  const [room, signaling, backplane, models] = await Promise.all([
    readFile(new URL("frontend/app/room-client.tsx", root), "utf8"),
    readFile(new URL("backend/Realtime/VoiceSignaling.cs", root), "utf8"),
    readFile(new URL("backend/Realtime/VoiceRealtimeBackplane.cs", root), "utf8"),
    readFile(new URL("backend/Contracts/Models.cs", root), "utf8"),
  ]);

  // Frontend manda a plataforma no pedido de ticket (reaproveita isConcordDesktop(),
  // já usado para a captura de jogo — não inventa um segundo detector).
  assert.match(room, /body: JSON\.stringify\(\{ platform: isConcordDesktop\(\) \? "desktop" : "web" \}\)/);

  // Backend: Platform chega ao ticket e à sessão em memória, com default "web"
  // para compatibilidade com clientes antigos que não mandam corpo.
  assert.match(backplane, /public sealed record VoiceTicketRecord\([\s\S]*?string Platform = "web"\)/);
  assert.match(models, /public sealed record SignalTicketRequest\(string\? Platform = null\)/);
  assert.match(signaling, /public string Platform \{ get; \} = platform;/);

  // A expulsão só dispara numa sessão NOVA (nunca numa retomada) e só contra
  // plataforma DIFERENTE — nunca entre duas sessões da mesma plataforma.
  assert.match(signaling, /await EvictOtherPlatformSessionsAsync\(current\.UserId, current\.Platform, cancellationToken\);/);
  assert.match(signaling, /!string\.Equals\(entry\.Client\.Platform, platform, StringComparison\.Ordinal\)/);
  assert.match(signaling, /type = "evicted_by_other_platform"/);
  assert.match(signaling, /EvictedByOtherPlatformCloseCode = 4011/);
  // Nunca chamada no ramo de retomada (mesma sessão/plataforma continuando).
  assert.doesNotMatch(signaling, /isResume[\s\S]{0,400}EvictOtherPlatformSessionsAsync/);

  // Frontend: ao ver esse código de fechamento específico, sai da chamada
  // (mesmo caminho de um hangup normal — onVoiceChannelUnavailable) em vez de
  // reconectar (não chama scheduleReconnect neste bloco).
  assert.match(room, /const EVICTED_BY_OTHER_PLATFORM_CLOSE_CODE = 4011;/);
  assert.match(room, /if \(info\.code === EVICTED_BY_OTHER_PLATFORM_CLOSE_CODE\) \{[\s\S]{0,900}onVoiceChannelUnavailable\(\);\s*return;\s*\}/);
  assert.doesNotMatch(room, /if \(info\.code === EVICTED_BY_OTHER_PLATFORM_CLOSE_CODE\) \{[\s\S]{0,900}scheduleReconnect/);
});

// Persistência da chamada e da transmissão (2026-11-01). O comportamento está
// coberto pelos módulos puros (call-connection-state, stream-recovery,
// voice-roster) e pelo xunit (VoiceSessionPersistenceTests, SfuSessionRegistryTests);
// aqui ficam só os invariantes de ligação no room-client/workspace/backend.
test("lease perdido (4012) fecha o socket no backend e o cliente entra de novo sem retomada", async () => {
  const [room, backend] = await Promise.all([
    readFile(new URL("frontend/app/room-client.tsx", root), "utf8"),
    readFile(new URL("backend/Realtime/VoiceSignaling.cs", root), "utf8"),
  ]);
  assert.match(backend, /public const int SessionLostCloseCode = 4012;/);
  assert.match(backend, /var renewed = await _backplane\.RenewSessionAsync\(/);
  assert.match(backend, /if \(!renewed && await _backplane\.GetSessionAsync\(/);
  assert.match(backend, /type = "heartbeat_ack", rosterActive/);
  assert.match(room, /const SESSION_LOST_CLOSE_CODE = 4012;/);
  // 4012 e 4010 (retomada expirada) forçam sessão nova; o comportamento está em connection-recovery.test.mjs
  // (closeCodeForcesFreshSession, resumeSessionIdFor) — aqui só a ligação no room-client.
  assert.match(room, /if \(closeCodeForcesFreshSession\(info\.code\)\) \{\s*forceFreshSessionRef\.current = true;/);
  assert.match(room, /getResumeSessionId: \(\) => resumeSessionIdFor\(\{ signalingPhase: signalingPhaseRef\.current, forceFreshSession: forceFreshSessionRef\.current, confirmedSessionId: localSessionIdRef\.current \}\)/);
});

test("signal_ready decide a retomada ANTES de reenviar intenções e republica a tela numa sessão nova", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const start = room.indexOf('if (data.type === "signal_ready") {');
  const block = room.slice(start, room.indexOf('if (data.type === "peer_joined") {', start));
  assert.ok(block.indexOf("decideSessionResumption(") < block.indexOf("flushPendingSignalIntents()"), "flush depois da decisão de retomada");
  assert.match(block, /pendingSignalIntentsRef\.current\.resolve\("screen_media"\)/);
  assert.match(block, /screenSignalStateRef\.current = null/);
  assert.match(block, /republishScreenForNewSession\(/);
  assert.ok(block.indexOf("republishScreenForNewSession(") < block.indexOf("await offerToPeer("), "republica antes de ofertar aos pares");
});

test("saída da presença de voz leva a sessão da aba (RT-01) e o roster usa a época", async () => {
  const [workspace, program] = await Promise.all([
    readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8"),
    readFile(new URL("backend/Endpoints/VoiceEndpoints.cs", root), "utf8"),
  ]);
  assert.match(workspace, /voicePresenceLeavePath\(sessionId, "\/api\/voice\/presence\/leave"\)/);
  assert.match(workspace, /api\(voicePresenceLeavePath\(voiceSessionId\), \{ method: "DELETE" \}\)/);
  assert.match(workspace, /resetRevisions\(voiceRosterRevisionRef\.current\);/);
  assert.match(workspace, /isStaleRevision\(voiceRosterRevisionRef\.current, channelId, data\.revision, epoch\)/);
  assert.match(program, /signaling\.MarkSessionLeftAsync\(user\.Id, sessionId\)/);
  assert.match(program, /app\.MapPost\("\/api\/voice\/presence\/leave", async \(string\? sessionId,/);
});

test("registro SFU no backplane (ARQ-08) e 400 tipado no proxy", async () => {
  const [registry, program, sfu] = await Promise.all([
    readFile(new URL("backend/Realtime/SfuSessionRegistry.cs", root), "utf8"),
    readFile(new URL("backend/Endpoints/VoiceEndpoints.cs", root), "utf8"),
    readFile(new URL("frontend/app/cloudflare-sfu.ts", root), "utf8"),
  ]);
  assert.doesNotMatch(registry, /ConcurrentDictionary/, "estado do SFU não pode ficar num dicionário do processo");
  assert.match(registry, /IVoiceRealtimeBackplane backplane/);
  assert.match(program, /code = validation\.Code/);
  assert.match(program, /code = SfuSessionRegistry\.SessionInvalidCode/);
  assert.match(sfu, /throw new SfuProxyError\(/);
});

test("recuperação da tela: vigia do envio no afinador, ponte P2P e desistência explícita", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  assert.match(room, /checkOutboundStall\(sfuSender, sfuReport, sfuPublication\)/);
  assert.match(room, /evaluateOutboundStall\(outboundStallRef\.current, readOutboundProbe\(/);
  // A2: a recuperação da SESSÃO não tem mais "keepTrying" (teto curto); a minha tela segue no retry contínuo.
  assert.doesNotMatch(room, /keepTrying/);
  assert.match(room, /screenRepublishStep\(\{ wantsSfu: screenWantsSfu\(stream\)/);
  assert.match(room, /onExhausted: \(\) => \{[^]*?startScreenMeshBridge\(streamToRepublish\);\s*scheduleScreenPublishRetry\(streamToRepublish, 0\);/);
  assert.match(room, /function failScreen\(reason: string, notify = true\) \{[\s\S]{0,600}stopCurrentScreen\(true\)[\s\S]{0,300}kind: "error"/);
  assert.match(room, /if \(sessionDead \|\| !sfu\.activity\.watching\) \{/, "publicação que falhou não fecha a sessão que a pessoa assiste");
  assert.doesNotMatch(room, /Transmissão migrada para P2P\./, "não anuncia migração sem pares");
  const desktop = room.slice(room.indexOf("async function startDesktopGameCapture("), room.indexOf("async function publishCapturedScreenStream("));
  assert.match(desktop, /catch \(caught\) \{[\s\S]{0,300}await stopCurrentScreen\(true\)[\s\S]{0,120}bridge\.stopGameCapture\(\)/);
});

// Revisão independente de 2026-11-01 (A3, M3, M4, S1, S5, M1): invariantes de ligação. O
// comportamento das decisões está em tests/call-connection-state.test.mjs e
// tests/stream-recovery.test.mjs.
test("publicação da tela: época conferida depois de cada await, ponte com timer em ref e só senders de ponte", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const retry = room.slice(room.indexOf("function scheduleScreenPublishRetry("), room.indexOf("function handleSfuRepublishRequest("));
  assert.match(retry, /const epoch = bumpScreenPublishEpoch\(\);/);
  assert.match(retry, /await ensureSfuSession\(\);\s*if \(!sfu\) \{\s*if \(epoch !== screenPublishEpochRef\.current\) return;/, "A3: recheca a época depois de ensureSfuSession");
  assert.match(retry, /if \(!screenPublishCurrent\(epoch, stream, sfu\) \|\| screenSfuPublicationRef\.current\) \{ retryLater\(\); return; \}/);
  assert.match(retry, /await sfu\.publish\(stream, screenPublishOptions\(\)\);\s*if \(!screenPublishCurrent\(epoch, stream, sfu\) \|\| screenSfuPublicationRef\.current\) \{ void sfu\.unpublish\(publication\)/, "A3: publicação obsoleta é desfeita");
  const transport = room.slice(room.indexOf("async function publishScreenTransport("), room.indexOf("function addScreenTracksToMeshPeer("));
  assert.match(transport, /const epoch = bumpScreenPublishEpoch\(\);/);
  assert.match(transport, /if \(!screenPublishCurrent\(epoch, stream, sfu\)\) \{ void sfu\.unpublish\(publication\)\.catch\(\(\) => undefined\); return "superseded"; \}/);
  assert.match(transport, /if \(sessionDead && sfu\.activity\.watching && sfuSessionRef\.current === sfu\) recoverSession = sfu;/, "S5: sessão morta que servia transmissões assistidas é recuperada");
  assert.match(room, /function beginSfuRecovery\([^]*?const epoch = bumpScreenPublishEpoch\(\);/, "a recuperação invalida tentativas em voo");
  assert.match(room, /async function republishScreenForNewSession\(stream: MediaStream, voiceSessionId: string\) \{[^]*?if \(localSessionIdRef\.current !== voiceSessionId\) return;/, "M4: republicação amarrada à sessão de voz que a disparou");
  assert.match(room, /republishScreenForNewSession\(screenToRepublish, data\.sessionId\)/);
  const retire = room.slice(room.indexOf("function retireScreenMeshBridge("), room.indexOf("function scheduleScreenPublishRetry("));
  assert.match(retire, /screenBridgeRetireTimerRef\.current = window\.setTimeout\(/, "M3: timer em ref");
  assert.match(retire, /screenStreamRef\.current\?\.id !== streamId/, "M3: amarrado ao stream");
  assert.match(retire, /const bridged = \[\.\.\.screenMeshBridgeSessionsRef\.current\];/, "M3: só os senders marcados como ponte");
  assert.doesNotMatch(retire, /screenMeshSendersRef\.current\.clear\(\)/);
  assert.match(room, /screenMeshBridgeSessionsRef\.current\.delete\(senderSessionId\);/, "fallback pedido por espectador não é ponte");
  for (const fn of ["function closeVoiceMesh(", "async function stopCurrentScreen("]) {
    const body = room.slice(room.indexOf(fn), room.indexOf(fn) + 2500);
    assert.match(body, /clearScreenBridgeRetire\(\);/, `${fn} limpa a retirada pendente da ponte`);
    assert.match(body, /bumpScreenPublishEpoch\(\);/, `${fn} invalida publicações em voo`);
  }
  assert.match(room, /if \(screenErrorTimerRef\.current !== null\) window\.clearTimeout\(screenErrorTimerRef\.current\);\s*clearScreenPublishRetry\(\);\s*clearScreenBridgeRetire\(\);/, "S1: timers limpos no desmonte");
});

test("4012 repetido não vira laço e o servidor renova o lease com o socket aberto (M1)", async () => {
  const [room, backend, program] = await Promise.all([
    readFile(new URL("frontend/app/room-client.tsx", root), "utf8"),
    readFile(new URL("backend/Realtime/VoiceSignaling.cs", root), "utf8"),
    readFile(new URL("backend/Program.cs", root), "utf8"),
  ]);
  assert.match(room, /sessionLostRetry\(sessionLostAtRef\.current, Date\.now\(\)\)/);
  assert.match(room, /if \(sessionLost\?\.repeated\) setNotice\(\{ kind: "warning"/);
  assert.match(backend, /var leaseKeeper = KeepLeaseWhileOpenAsync\(/);
  assert.match(backend, /private async Task KeepLeaseWhileOpenAsync\(/);
  assert.match(program, /KeepAliveTimeout = TimeSpan\.FromSeconds\(20\)/, "socket meio-aberto é derrubado: 'aberto' quer dizer vivo");
});

// Regressão (2026-12-02): o 4010 "Retomada expirada" caía no caminho genérico e a próxima tentativa repetia o MESMO
// resumeSessionId para sempre. Executa a mesma decisão que o room-client usa (closeCodeForcesFreshSession → forceFresh).
test("4010 faz o próximo resumeSessionId ser vazio (entra como sessão nova)", async () => {
  const { closeCodeForcesFreshSession, resumeSessionIdFor } = await import("../frontend/app/room-client/connection-recovery.ts");
  let forceFreshSession = false;
  const onClose = (code) => { if (closeCodeForcesFreshSession(code)) forceFreshSession = true; };
  onClose(1006);
  assert.equal(resumeSessionIdFor({ signalingPhase: "recovering", forceFreshSession, confirmedSessionId: "sessao-antiga" }), "sessao-antiga", "queda comum: retoma");
  onClose(4010);
  assert.equal(resumeSessionIdFor({ signalingPhase: "recovering", forceFreshSession, confirmedSessionId: "sessao-antiga" }), "");
});
