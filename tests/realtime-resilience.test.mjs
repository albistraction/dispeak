import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);

test("queda do backend não inicia tempestade de peers nem mantém socket meio-aberto", async () => {
  const [room, workspace, backend] = await Promise.all([
    readFile(new URL("app/room-client.tsx", root), "utf8"),
    readFile(new URL("app/workspace-client.tsx", root), "utf8"),
    readFile(new URL("backend/WorkspaceRealtime.cs", root), "utf8"),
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
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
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
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");

  assert.match(room, /import \{ VoiceSignalConnection, type SignalConnectCallbacks, type SignalConnectDeps, type SignalSocketLike \} from "\.\/room-client\/voice-signal-connection"/);
  assert.match(room, /const connection = new VoiceSignalConnection<\{ ticket: string; sessionId: string \} & TurnConfiguration>\(\)/);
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
  const connectionModule = await readFile(new URL("app/room-client/voice-signal-connection.ts", root), "utf8");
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
  const workspace = await readFile(new URL("app/workspace-client.tsx", root), "utf8");
  assert.match(workspace, /const leaveOnPageHide = \(event: PageTransitionEvent\) => \{\s*if \(event\.persisted\) return;/);
  assert.match(workspace, /const endOnPageHide = \(event: PageTransitionEvent\) => \{\s*if \(event\.persisted\) return;/);
});

// Roster/sidebar por SESSÃO, não só por usuário — ver app/workspace-client/voice-roster.ts.
test("roster de voz é reconciliado por sessão (duas abas do mesmo usuário não se apagam)", async () => {
  const workspace = await readFile(new URL("app/workspace-client.tsx", root), "utf8");
  const voiceRoster = await readFile(new URL("app/workspace-client/voice-roster.ts", root), "utf8");
  const signaling = await readFile(new URL("backend/VoiceSignaling.cs", root), "utf8");
  const models = await readFile(new URL("backend/Models.cs", root), "utf8");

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
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");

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
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");

  assert.match(room, /const SFU_SUBSCRIBE_MAX_ATTEMPTS = 4;/);
  assert.match(room, /const SFU_SUBSCRIBE_RETRY_BASE_MS = 1_000;/);
  assert.match(room, /const SFU_SUBSCRIBE_RETRY_CAP_MS = 4_000;/);

  assert.match(room, /async function subscribeSfuTracksWithRetry\(sfu: CloudflareSfuSession, tracks: SfuTrackDescriptor\[\], onFirstFailure: \(\) => void\): Promise<MediaStream> \{[\s\S]{0,600}for \(let attempt = 0; ; attempt\+\+\) \{/);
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
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  const types = await readFile(new URL("app/room-client/types.ts", root), "utf8");

  assert.match(types, /\{ type: "request_mesh_fallback"; streamId: string \}/);

  // addScreenTracksToMeshPeer é a ÚNICA rotina que põe a track de tela num
  // par da malha — reaproveitada por quem entra depois (createVoiceMeshPeer),
  // pelo fallback de publicação inteira (publishScreenToMesh) e por este
  // fallback por espectador, sem reinventar a lógica em cada lugar.
  assert.match(room, /function addScreenTracksToMeshPeer\(targetSessionId: string, peer: RTCPeerConnection, stream: MediaStream\)/);
  assert.match(room, /if \(screen && !screenSfuPublicationRef\.current && !screenTransportStartingRef\.current\) addScreenTracksToMeshPeer\(targetSessionId, peer, screen\);/);
  assert.match(room, /for \(const \[sessionId, peer\] of voiceMeshPeersRef\.current\) addScreenTracksToMeshPeer\(sessionId, peer, stream\);/);

  // Caminho "SFU nunca abriu": instantâneo, sem retry possível mesmo.
  assert.match(room, /if \(!sfu\) \{[\s\S]{0,200}requestScreenMeshFallback\(senderSessionId, streamId\)/);
  // Caminho "SFU abriu mas a assinatura falhou": dispara na PRIMEIRA falha
  // (attempt === 0), não depois de esgotar SFU_SUBSCRIBE_MAX_ATTEMPTS.
  assert.match(room, /async function subscribeSfuTracksWithRetry\(sfu: CloudflareSfuSession, tracks: SfuTrackDescriptor\[\], onFirstFailure: \(\) => void\): Promise<MediaStream> \{[\s\S]{0,300}if \(attempt === 0\) onFirstFailure\(\);/);
  assert.match(room, /subscribeSfuTracksWithRetry\(sfu, tracks, \(\) => requestScreenMeshFallback\(senderSessionId, streamId\)\)/);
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
    readFile(new URL("app/room-client.tsx", root), "utf8"),
    readFile(new URL("backend/VoiceSignaling.cs", root), "utf8"),
    readFile(new URL("backend/VoiceRealtimeBackplane.cs", root), "utf8"),
    readFile(new URL("backend/Models.cs", root), "utf8"),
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
