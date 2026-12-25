import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);
// Program.cs (pipeline) + Endpoints/*.cs (rotas): o host HTTP inteiro do backend.
const backendHostSource = async () => {
  const endpoints = (await readdir(new URL("backend/Endpoints/", root))).filter((name) => name.endsWith(".cs")).sort();
  return (await Promise.all(["Program.cs", ...endpoints.map((name) => `Endpoints/${name}`)].map((name) => readFile(new URL(`backend/${name}`, root), "utf8")))).join("\n");
};

// A CSP e a meta dispeak-config saem do process.env da REQUISIÇÃO (ADR 0002): o teste troca as variáveis entre
// chamadas do mesmo worker buildado, o que só passa se nada ficou congelado no build.
const RUNTIME_ENV_KEYS = ["API_URL", "MEDIA_CDN_URL", "NEXT_PUBLIC_API_URL", "NEXT_PUBLIC_MEDIA_CDN_URL"];
async function renderWithEnv(env, path = "/", extraHeaders = {}) {
  const saved = Object.fromEntries(RUNTIME_ENV_KEYS.map((key) => [key, process.env[key]]));
  for (const key of RUNTIME_ENV_KEYS) { if (key in env) process.env[key] = env[key]; else delete process.env[key]; }
  try {
    const workerUrl = new URL("../frontend/dist/server/index.js", import.meta.url);
    workerUrl.searchParams.set("test", `${process.pid}`);
    const { default: worker } = await import(workerUrl.href);
    const response = await worker.fetch(
      new Request(`http://localhost${path}`, { headers: { accept: "text/html", ...extraHeaders } }),
      { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
      { waitUntil() {}, passThroughOnException() {} },
    );
    return { response, html: await response.text(), csp: response.headers.get("content-security-policy") ?? "" };
  } finally {
    for (const key of RUNTIME_ENV_KEYS) { if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key]; }
  }
}
const connectSrcOf = (csp) => csp.match(/connect-src ([^;]*)/)?.[1];
const STATIC_CSP = "default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob: https://www.youtube.com; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; media-src 'self' blob: https: http:; connect-src CONNECT; object-src 'none'; frame-src https://www.youtube.com https://www.youtube-nocookie.com; base-uri 'self'; form-action 'self'";

test("renders the landing at / and the account gate at /?entrar=1", async () => {
  const landing = await renderWithEnv({}, "/");
  assert.match(landing.html, /Assista junto com seus amigos, conversando por voz./);
  assert.match(landing.html, /Demonstração com dados fictícios/);
  assert.match(landing.html, /href="\/\?entrar=1"/);
  assert.doesNotMatch(landing.html, /Consultando o servidor/);
  const desktop = await renderWithEnv({}, "/", { "user-agent": "Mozilla/5.0 Edg/130 DispeakDesktop" });
  assert.doesNotMatch(desktop.html, /Sua sala. Sua turma. Ninguém de fora./);
  const { response, html, csp } = await renderWithEnv({ API_URL: "https://backend-concord-chat-production.up.railway.app" }, "/?entrar=1");
  assert.equal(response.status, 200);
  assert.match(html, /Dispeak/);
  assert.match(html, /Consultando o servidor/);
  assert.match(csp, /wss:\/\/backend-concord-chat-production\.up\.railway\.app/);
  assert.match(csp, /wasm-unsafe-eval/);
  assert.match(csp, /frame-src https:\/\/www\.youtube\.com https:\/\/www\.youtube-nocookie\.com/);
  assert.match(csp, /script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob: https:\/\/www\.youtube\.com/);
});

test("CSP monta o wss: do connect-src a partir da API_URL de runtime, sem domínio fixo nem afrouxar o resto", async () => {
  const production = await renderWithEnv({ API_URL: "https://backend-concord-chat-production.up.railway.app/" });
  assert.equal(production.csp, STATIC_CSP.replace("CONNECT", "'self' https: wss://backend-concord-chat-production.up.railway.app http://localhost:* ws://localhost:*"));

  // trocar a variável no mesmo build troca a origem: a homologação não vaza para a produção e vice-versa
  const staging = await renderWithEnv({ API_URL: "https://backend-concord-chat-homologacao.up.railway.app" });
  assert.equal(connectSrcOf(staging.csp), "'self' https: wss://backend-concord-chat-homologacao.up.railway.app http://localhost:* ws://localhost:*");
  assert.doesNotMatch(staging.csp, /production/);

  // transição: deploy antigo só com NEXT_PUBLIC_API_URL continua liberando o próprio backend
  const legacy = await renderWithEnv({ NEXT_PUBLIC_API_URL: "https://backend-legado.up.railway.app" });
  assert.equal(connectSrcOf(legacy.csp), "'self' https: wss://backend-legado.up.railway.app http://localhost:* ws://localhost:*");

  // dev (padrão localhost) e API_URL malformada: só o que já era liberado, nenhum wss: externo
  for (const env of [{}, { API_URL: "não é url" }, { API_URL: "ftp://backend.exemplo" }]) {
    const { csp } = await renderWithEnv(env);
    assert.equal(csp, STATIC_CSP.replace("CONNECT", "'self' https: http://localhost:* ws://localhost:*"), JSON.stringify(env));
    assert.doesNotMatch(connectSrcOf(csp), /wss:/);
  }

  const worker = await readFile(new URL("frontend/worker/index.ts", root), "utf8");
  assert.doesNotMatch(worker, /backend-concord-chat-(production|homologacao)/);
});

test("layout entrega a configuração de runtime numa meta, por requisição", async () => {
  const { html } = await renderWithEnv({ API_URL: "https://api.exemplo.com", MEDIA_CDN_URL: "https://cdn.exemplo.com" });
  assert.match(html, /<meta name="dispeak-config" content="\{&quot;apiUrl&quot;:&quot;https:\/\/api\.exemplo\.com&quot;,&quot;mediaCdnUrl&quot;:&quot;https:\/\/cdn\.exemplo\.com&quot;\}"\/>/);
  const other = await renderWithEnv({ API_URL: "https://outra.exemplo.com" });
  assert.match(other.html, /&quot;apiUrl&quot;:&quot;https:\/\/outra\.exemplo\.com&quot;/);
  assert.doesNotMatch(other.html, /api\.exemplo\.com/);
});

test("recuperação de senha usa token opaco, resposta não enumerável e encerra sessões antigas", async () => {
  const account = await readFile(new URL("frontend/app/account-gate.tsx", root), "utf8");
  const apiClient = await readFile(new URL("frontend/app/api-client.ts", root), "utf8");
  const models = await readFile(new URL("backend/Contracts/Models.cs", root), "utf8");
  const database = await readFile(new URL("backend/Data/Database.cs", root), "utf8");
  const email = await readFile(new URL("backend/Integrations/EmailSender.cs", root), "utf8");
  const program = await readFile(new URL("backend/Endpoints/AuthEndpoints.cs", root), "utf8");

  assert.match(models, /record ForgotPasswordRequest\(string Email\)/);
  assert.match(models, /record ResetPasswordRequest\(string Token, string Password\)/);
  assert.match(database, /CREATE TABLE IF NOT EXISTS password_reset_tokens/);
  assert.match(database, /PasswordHasher\.HashToken\(token\)/);
  assert.match(database, /AddMinutes\(30\)/);
  assert.match(database, /used_at IS NULL AND expires_at>now\(\)/);
  assert.match(database, /DELETE FROM sessions WHERE user_id=@user/);
  assert.match(program, /MapPost\("\/api\/auth\/forgot-password"/);
  assert.match(program, /IsPasswordResetConfigured/);
  assert.match(program, /Status503ServiceUnavailable/);
  assert.match(program, /MapPost\("\/api\/auth\/reset-password"/);
  assert.match(program, /Se existir uma conta aprovada com esse e-mail/);
  assert.doesNotMatch(program, /forgot-password[\s\S]{0,1800}emailSent/);
  assert.match(program, /RequireRateLimiting\("password-reset-request"\)/);
  assert.match(email, /reset-password=.*Uri\.EscapeDataString\(delivery\.Token\)/);
  assert.match(account, /Esqueceu sua senha?/);
  assert.match(account, /Confirmar nova senha/);
  assert.match(account, /As senhas não coincidem/);
  assert.match(apiClient, /"\/api\/auth\/forgot-password", "\/api\/auth\/reset-password"/);
});

test("keeps provider credentials outside the app and enables screen audio", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const rtcConfig = await readFile(new URL("frontend/app/room-client/rtc-config.ts", root), "utf8");
  const account = await readFile(new URL("frontend/app/account-gate.tsx", root), "utf8");
  const adminPanel = await readFile(new URL("frontend/app/features/account/admin-panel.tsx", root), "utf8");
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  const backend = await backendHostSource();
  const communities = await readFile(new URL("backend/Data/Database.Communities.cs", root), "utf8");
  const signaling = await readFile(new URL("backend/Realtime/VoiceSignaling.cs", root), "utf8");
  const packageJson = await readFile(new URL("frontend/package.json", root), "utf8");
  assert.doesNotMatch(room, /paramountplus\.com\/br/);
  const shareDialog = await readFile(new URL("frontend/app/room-client/screen-share-dialog.tsx", root), "utf8");
  assert.match(room, /<ScreenShareDialog open=\{shareModal\}[^\n]*channelName=\{channel\.name\}/);
  assert.match(room, /getDisplayMedia/);
  assert.match(room, /audio: shareAudio \? displayAudioConstraints\(supportedAudioConstraints\) : false/);
  assert.match(room, /frameRate: \{ ideal: 30, max: 30 \}/);
  assert.match(room, /isConcordDesktop\(\)/);
  assert.match(shareDialog, /grid grid-cols-2 gap-x-2 gap-y-3 sm:grid-cols-3">\s*\{desktop\.sources\.map/);
  assert.match(room, /source\.kind === desktopTab/);
  assert.match(room, /sources: desktopFilteredSources, tab: desktopTab/);
  assert.match(shareDialog, /role="tablist" aria-label="Tipo de fonte"/);
  assert.match(shareDialog, /\[\{ value: 480, label: "480p" \}, \{ value: 720, label: "720p" \}, \{ value: 1080, label: "1080p" \}\]/);
  assert.match(shareDialog, /<SourceThumbnail source=\{selected\} className="w-full shrink-0 sm:w-64" \/>/);
  assert.match(room, /ensureConcordDesktopBridge/);
  assert.match(room, /startDesktopGameCapture/);
  assert.match(room, /stopGameCapture/);
  assert.match(account, /api\/auth\/register/);
  assert.match(adminPanel, /api\/admin\/approve/);
  assert.match(workspace, /Parar transmissão de tela/);
  assert.match(workspace, /history\.pushState/);
  assert.match(workspace, /addEventListener\("popstate"/);
  assert.match(room, /changeMicrophone/);
  assert.match(workspace, /api\/servers/);
  // o antigo "inbox" de servidores virou a barra vertical (ServerRail) + o menu do servidor no topo da lista de canais
  assert.match(workspace, /<ServerRail items=\{serverInboxItems\}/);
  assert.match(workspace, /server-menu-trigger/);
  assert.match(workspace, /serverInboxItems/);
  assert.match(workspace, /aria-controls="server-menu-panel"/);
  assert.match(workspace, /function selectServer\(target: Server\) \{[\s\S]*?setWorkspaceMode\("servers"\);[\s\S]*?setDirectId\(""\);/);
  assert.match(workspace, /serverMenuOpen && !target\.closest\("\.server-menu-panel, \.server-menu-trigger"\)/);
  assert.match(workspace, /Criar sala/);
  assert.match(workspace, /Salas de texto/);
  assert.match(workspace, /Salas de voz/);
  assert.match(workspace, /deleteTarget\.kind === "server" \? "Excluir servidor\?" : deleteTarget\.kind === "leave-server" \? "Sair do servidor\?" : deleteTarget\.kind === "channel" \? "Remover sala\?" : deleteTarget\.kind === "member" \? "Remover do servidor\?" : "Desfazer amizade\?"/);
  assert.match(workspace, /Remover sala de texto/);
  assert.match(workspace, /Remover sala de voz/);
  assert.match(workspace, /Remover definitivamente/);
  assert.match(workspace, /server\.ownerId === user\.id \|\| user\.role === "admin"/);
  assert.match(workspace, /target\?\.serverId \?\? \(serverId \|\| result\.servers\[0\]\?\.id \|\| ""\)/);
  // eco, AGC e noiseSuppression nativo saem do modo de processamento (micProcessing em voice-settings.ts)
  assert.match(room, /echoCancellation: processing\.echoCancellation,/);
  assert.match(room, /noiseSuppression: processing\.noiseSuppression,/);
  assert.match(room, /autoGainControl: processing\.autoGainControl,/);
  assert.match(workspace, /api\/voice\/presence/);
  assert.match(workspace, /ml-7 grid py-px">\{voiceMembers/);
  assert.match(workspace, /voice-dock/);
  assert.match(workspace, /Entrar com microfone mudo/);
  assert.match(workspace, /Entrar com som mudo/);
  assert.match(await readFile(new URL("frontend/app/workspace-client/settings-layer.tsx", root), "utf8"), /ariaLabel="Configurações pessoais"/);
  assert.match(workspace, /Desligado/);
  assert.match(workspace, /Padrão/);
  assert.match(workspace, /Forte/);
  assert.match(workspace, /Não altera filmes nem transmissões\./);
  assert.match(workspace, /dispeak-voice-settings/);
  assert.match(workspace, /applyVoiceSettings/);
  assert.match(workspace, /Mutar microfone/);
  assert.match(workspace, /Mutar som/);
  assert.match(room, /setOutputMuted/);
  assert.match(room, /broadcast-panel/);
  assert.match(room, /hidden=\{!broadcastActive\}/);
  assert.match(room, /chatOpenDuringBroadcast \? "Ocultar chat" : "Abrir chat"/);
  assert.match(room, /broadcastActive && chatOpenDuringBroadcast \? "md:grid md:grid-cols-\[minmax\(0,1fr\)_360px\] md:grid-rows-1"/);
  assert.match(room, /vote_result/);
  assert.match(room, /playback_state/);
  assert.match(room, /applyPlaybackState/);
  assert.match(room, /Retomar vídeo/);
  assert.match(room, /screen_state/);
  assert.match(room, /signal-ticket/);
  assert.match(room, /new WebSocket/);
  assert.match(rtcConfig, /stun:stun\.cloudflare\.com:3478/);
  assert.match(rtcConfig, /stun:stun\.l\.google\.com:19302/);
  assert.match(room, /scheduleReconnect/);
  assert.match(room, /createOffer\(\{ iceRestart: true \}\)/);
  assert.match(room, /ice_candidate/);
  assert.match(room, /removeTrack/);
  assert.doesNotMatch(room, /Conclua Conectar amigo/);
  assert.doesNotMatch(room, /Conectar amigo/);
  assert.match(room, /voiceMeshAudiosRef/);
  assert.match(room, /Ativar voz/);
  // o áudio da tela de cada pessoa assistida toca num <audio> próprio (um por transmissão, nunca dobrado)
  assert.match(room, /const screenAudiosRef = useRef\(new Map<string, HTMLAudioElement>\(\)\);/);
  assert.match(backend, /IExceptionHandlerFeature/);
  assert.match(backend, /TraceId/);
  assert.match(backend, /UseWebSockets/);
  assert.match(backend, /signal-ticket/);
  assert.match(backend, /MapDelete\("\/api\/servers\/\{serverId:guid\}"/);
  assert.match(backend, /MapDelete\("\/api\/channels\/\{channelId:guid\}"/);
  assert.match(backend, /api\/app-version/);
  assert.match(backend, /api\/desktop\/manifest/);
  assert.match(communities, /DeleteServerAsync/);
  assert.match(communities, /DeleteChannelAsync/);
  assert.match(communities, /owner_id=@user OR @admin/);
  assert.match(signaling, /CloseRoomAsync/);
  assert.match(signaling, /WebSocketCloseStatus\)4004/);
  assert.match(room, /info\.code === 4004/);
  assert.match(workspace, /onVoiceChannelUnavailable/);
  assert.match(signaling, /targetSessionId/);
  assert.match(signaling, /peer_left/);
  assert.doesNotMatch(packageJson, /livekit/i);
  assert.match(room, /voiceMeshPeersRef/);
  // Cadeia do microfone em app/room-client/voice-chain.ts (buildVoiceChain,
  // a mesma que scripts/voice-bench.mjs mede); RNNoise num processador próprio.
  const voiceChain = await readFile(new URL("frontend/app/room-client/voice-chain.ts", root), "utf8");
  assert.match(room, /rnnoise_simd\.wasm\?url/);
  assert.match(room, /chain = await buildVoiceChain\(context, source, settings,/);
  assert.doesNotMatch(voiceChain, /createDynamicsCompressor/);
  assert.match(room, /destination\.channelCount = 1/);
  assert.match(voiceChain, /createVoiceGateNode\(context, \{ \.\.\.voiceGateConfig\(settings\), reportLevels: /);
  assert.match(room, /disposeVoiceSuppressor/);
  const shareScreenSource = room.slice(room.indexOf("async function shareScreen"), room.indexOf("async function stopSharing"));
  assert.doesNotMatch(shareScreenSource, /createVoiceSuppressor|microphoneConstraints/, "o áudio da tela não pode passar pelos filtros de voz");
  const suppressorSource = room.slice(room.indexOf("async function createVoiceSuppressor"), room.indexOf("function workletUrl"));
  // Cadeia transparente (2026-10-28): nada de EQ fixo cortando a faixa da voz.
  assert.doesNotMatch(suppressorSource + voiceChain, /proximityCut|clickCut|presenceBoost|deEss/, "EQ fixo na cadeia do microfone deixava a voz abafada");
  assert.match(voiceChain, /softClip\.curve = softLimiterCurve\(\);/);
  assert.match(room, /if \(answer\.sdp\) answer\.sdp = tuneOpusSdp\(answer\.sdp\);/);
  assert.match(room, /sampleRate: \{ ideal: 48000 \},\s*sampleSize: \{ ideal: 16 \},/);
  assert.match(suppressorSource, /const context = new AudioContext\(\{ sampleRate: 48000 \}\);/);
  assert.match(room, /async function tuneMicEncoding\(sender: RTCRtpSender\)/);
  assert.match(room, /parameters\.encodings\[0\]\.maxBitrate = MIC_MAX_BITRATE_BPS/);
  assert.match(room, /void tuneMicEncoding\(micSender\)/);
});

test("emite TURN temporário somente pelo backend autenticado", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const rtcConfig = await readFile(new URL("frontend/app/room-client/rtc-config.ts", root), "utf8");
  const backend = await readFile(new URL("backend/Endpoints/VoiceEndpoints.cs", root), "utf8");
  const turnService = await readFile(new URL("backend/Integrations/CloudflareTurnService.cs", root), "utf8");
  const sfu = await readFile(new URL("frontend/app/cloudflare-sfu.ts", root), "utf8");
  const frontendEnv = await readFile(new URL("frontend/.env.example", root), "utf8");

  assert.match(backend, /CloudflareTurnService/);
  assert.match(backend, /api\/voice\/\{channelId:guid\}\/ice-servers/);
  assert.match(room, /safeTurnServers/);
  assert.match(room, /turnExpiresAt/);
  assert.match(room, /peer\.setConfiguration\(forcedRelay \? \{ \.\.\.nextConfig, iceTransportPolicy: "relay" \} : nextConfig\)/);
  assert.match(rtcConfig, /\{ urls: "stun:stun\.cloudflare\.com:3478" \}[\s\S]*\{ urls: "stun:stun\.l\.google\.com:19302" \}/);
  assert.match(room, /iceServers: meshIceServers\(safeStunServers\(configuration\.iceServers\), turnServers\)/);
  assert.match(rtcConfig, /return \[stun\[0\], \.\.\.turnServers, \.\.\.stun\.slice\(1\)\];/);
  // STUN vem do backend (ICE_STUN_URLS) junto com o TURN; o SFU usa o mesmo STUN e o mesmo TURN da malha (ADR 0002, ADR 0003)
  assert.match(backend, /iceServers = stun\.With\(ice\.IceServers\)/);
  assert.match(sfu, /static async create\(roomId: string, iceServers: RTCIceServer\[\] = \[\], keys: E2eeKeyStore \| null = null\)/);
  assert.match(room, /CloudflareSfuSession\.create\(roomId, sfuIceServers\(rtcConfigRef\.current\), e2eeKeys\(\)\)/);
  assert.match(room, /sfuSessionRef\.current\?\.updateIceServers\(sfuIceServers\(nextConfig\)\)/);
  assert.doesNotMatch(sfu, /iceServers: \[\{ urls: "stun:/);
  // TLS na 443 (firewall que só libera HTTPS), não o primeiro turns: da lista (a Cloudflare lista a 5349 antes)
  assert.match(rtcConfig, /const secure = tls\.find\(\(url\) => portOf\(url\) === "443"\)/);
  assert.doesNotMatch(rtcConfig, /secureTcp = available\.find\(\(url\) => \/\^turns:\/i\.test\(url\)\)/);
  assert.doesNotMatch(rtcConfig, /stun[1-4]\.l\.google\.com|stun01\.sipphone|stun\.ekiga|stunserver\.org/);
  assert.match(turnService, /CLOUDFLARE_TURN_KEY_ID/);
  assert.match(turnService, /CLOUDFLARE_TURN_API_TOKEN/);
  assert.match(turnService, /generate-ice-servers/);
  assert.doesNotMatch(frontendEnv, /CLOUDFLARE_TURN|TURN_API_TOKEN/);
  assert.doesNotMatch(room, /CLOUDFLARE_TURN|TURN_API_TOKEN/);
});

test("toca eventos da sala, separa a tarja e controla o volume da tela", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const rtcConfig = await readFile(new URL("frontend/app/room-client/rtc-config.ts", root), "utf8");
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  const sounds = await readFile(new URL("frontend/app/ui-sounds.ts", root), "utf8");
  const styles = await readFile(new URL("frontend/app/globals.css", root), "utf8");

  for (const event of ["voice-enter", "voice-leave", "stream-start", "mic-mute", "mic-unmute", "audio-mute", "audio-unmute"]) {
    assert.match(sounds, new RegExp(`"${event}"`));
  }
  assert.match(workspace, /playUiSound\("voice-enter"\)/);
  assert.match(workspace, /playUiSound\("voice-leave"\)/);
  assert.match(workspace, /playUiSound\(next \? "mic-mute" : "mic-unmute"\)/);
  assert.match(workspace, /playUiSound\(next \? "audio-mute" : "audio-unmute"\)/);
  assert.match(room, /playUiSound\("stream-start"\)/);
  assert.match(rtcConfig, /stun:stun\.cloudflare\.com:3478/);
  assert.doesNotMatch(room, /username:\s*"xxxx"|credential:\s*"yyyy"/);

  // o palco da chamada tem cabeçalho sobreposto: o player-shell vem logo depois dele
  assert.match(room, /<\/header>\s*<div ref=\{playerShellRef\} className="player-shell/);
  assert.doesNotMatch(styles, /\.stream-spec\s*\{[^}]*position:\s*absolute/);
  // (2026-11-09) volume por transmissão: cada tela tem o seu (stream-volume.ts); o do player sincronizado continua único
  assert.match(room, /label: "o player sincronizado", onChange: changeScreenVolume, onToggleMute: toggleMediaAudio/);
  assert.match(room, /function streamVolumeControl\(source/);
  assert.match(room, /audio\.volume = volume;\s*audio\.muted = volume === 0;/);
  assert.match(room, /remoteTrackStreamsRef/);
  assert.match(room, /pendingRemoteAudioTimersRef/);
  assert.match(room, /audio\.srcObject = new MediaStream\(tracks\)/);
  assert.match(room, /for \(const audio of screenAudiosRef\.current\.values\(\)\) if \(audio\.srcObject && !audio\.muted\) plays\.push\(audio\.play\(\)\);/);
  assert.match(room, /syncPlayer\.volume = screenVolumeRef\.current/);
  assert.match(room, /syncPlayer\.muted = screenVolumeRef\.current === 0/);
  assert.match(room, /syncPlaybackExpected\(\)/);
  assert.ok(
    room.indexOf('broadcastWire({ type: "screen_state", active: true })', room.indexOf("async function shareScreen")) <
      room.indexOf("for (const [sessionId, peer]", room.indexOf("async function shareScreen")),
    "o receptor deve saber da tela antes de receber a nova faixa de áudio",
  );
  assert.match(room, /toggleMediaAudio/);
  assert.match(room, /broadcastActive && <BrandMark className="pointer-events-none absolute bottom-16 right-4 z-\[3\] h-8 w-9 opacity-25" \/>/);
});

test("republica a tela após reconexão e remove presença abandonada", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  const backend = await backendHostSource();
  const signaling = await readFile(new URL("backend/Realtime/VoiceSignaling.cs", root), "utf8");

  assert.match(room, /screenSharingRef\.current && !screenSfuPublicationRef\.current\) void renegotiatePeer\(targetSessionId\)/);
  assert.match(room, /if \(publication && stream\) sendSfuMediaState\(true, stream\.id, publication\)/);
  assert.match(signaling, /type == "sfu_media_state"/);
  assert.match(workspace, /REALTIME_PRESENCE_GRACE_MS = 12_000/);
  assert.doesNotMatch(workspace, /Date\.now\(\) - Date\.parse\(member\.lastSeen\)/);
  assert.match(workspace, /cache: "no-store"/);
  assert.match(workspace, /addEventListener\("pagehide", leaveOnPageHide\)/);
  assert.match(workspace, /navigator\.sendBeacon/);
  assert.match(workspace, /member\.userId !== user\.id \|\| item\.id === activeVoiceChannelId/);
  assert.ok(
    workspace.indexOf('setActiveVoiceChannelId("");', workspace.indexOf("async function leaveVoice")) <
      workspace.indexOf('api(voicePresenceLeavePath(voiceSessionId), { method: "DELETE"', workspace.indexOf("async function leaveVoice")),
    "a interface deve remover o próprio usuário antes de esperar a rede",
  );
  assert.match(backend, /api\/voice\/presence\/leave/);
  assert.match(backend, /no-store, no-cache, must-revalidate/);
  assert.match(backend, /db\.ListVoicePresenceAsync\(user\.Id, ct\)/);
  assert.match(backend, /Concat\(signaling\.ListPresence\(\)\.Where\(member => accessibleChannels\.Contains\(member\.ChannelId\)\)\)/);
  // O POST periódico de heartbeat pro banco (databaseHeartbeat, 1500ms) e o
  // watchdog redundante do WebSocket de voz (websocketHeartbeat, 5000ms)
  // saíram: o hub de workspace (ver abaixo) e o presence_update de 80ms que já
  // existia dentro da sala cobrem isso sem poll — só a chamada de registro
  // única ao entrar (registerVoice) continua.
  assert.doesNotMatch(workspace, /databaseHeartbeat|websocketHeartbeat/);
  assert.match(room, /type: "presence_update"/);
  assert.match(signaling, /Socket\.State == WebSocketState\.Open/);
  assert.match(signaling, /AddSeconds\(-15\)/);
  assert.match(signaling, /room\.TryRemove\(client\.SessionId, out _\)/);
  assert.match(room, /chat-first-shell relative flex h-full min-h-0 flex-col overflow-hidden/);
  assert.match(room, /<div className=\{`thin-scroll min-h-0 flex-1 overflow-y-auto [^`]*`\} ref=\{chatLogRef\} onScroll=\{handleChatScroll\}>/);
  assert.match(workspace, /onClick=\{toggleMicrophoneControl\}/);
  assert.match(workspace, /onClick=\{toggleOutputControl\}/);
  assert.match(workspace, /void \(activeVoicePrivate \? endPrivateCall\(\) : leaveVoice\(\)\)/);
  assert.match(workspace, /from "@remixicon\/react"/);
  assert.match(workspace, /RiMicOffFill/);
  assert.match(workspace, /RiVolumeMuteFill/);
  assert.match(workspace, /RiPhoneFill className="h-4 w-4 rotate-\[135deg\]"/);
  assert.match(workspace, /mediaState\.camera \? <RiVideoOnFill className="h-5 w-5" \/> : <RiVideoOffFill className="h-5 w-5" \/>/);
  assert.match(workspace, /toggleScreenShare\(\)\}><RiCastFill className="h-5 w-5" \/>/);
  assert.match(workspace, /toggleSyncSession\(\); \}\}><RiMovieFill className="h-5 w-5 shrink-0" \/>/);
  assert.match(workspace, /onClick=\{\(\) => void toggleQuickNoiseSuppression\(\)\}><RiVoiceprintFill className="h-5 w-5" \/>/);
  assert.doesNotMatch(workspace, /dock-mic|dock-speaker|dock-hangup/);
  // O badge de qualidade "HD" (ícone HdDisplay, de uma iteração intermediária
  // em Iconoir) não sobreviveu à migração final para @remixicon/react — hoje
  // o player não mostra mais nenhum indicador de qualidade sobre o vídeo,
  // só o seletor de perfil no modal de transmitir (ver teste "limita o upload
  // da malha e otimiza a tela para vídeo"). Garantia ajustada para continuar
  // provando que os ícones de controle do player são do remixicon atual.
  // (2026-11-09) os controles do player moram no MediaController único (room-client/media-controller.tsx)
  const mediaController = await readFile(new URL("frontend/app/room-client/media-controller.tsx", root), "utf8");
  assert.match(mediaController, /RiFullscreenFill/);
  assert.doesNotMatch(workspace, /lucide-react|@phosphor-icons|iconoir-react/);
  assert.doesNotMatch(room, /lucide-react|@phosphor-icons|iconoir-react/);
  assert.doesNotMatch(mediaController, /lucide-react|@phosphor-icons|iconoir-react/);
  assert.match(room, /<MediaController variant="player" label=\{playerLabel\}/);
  assert.doesNotMatch(room, /showLocalMediaControls/);
  assert.match(room, /displayAudioConstraints\(supportedAudioConstraints\)/);
  assert.match(room, /windowAudio: shareAudio \? "window" : "exclude"/);
  assert.match(room, /stoppedBroadcastsRef\.current\.add\(broadcastId\)/);
  assert.match(room, /item\.stream\.active \|\| item\.stream\.getVideoTracks\(\)\.every/);
  // a substituição (mesma pessoa OU mesma sessão) mora no mapa único de anúncios (room-client/screen-announcements.ts)
  assert.match(room, /announcementsRef\.current\.announce\(\{ id: key, sessionId: senderSessionId, userId: senderUserId/);
  assert.match(await readFile(new URL("frontend/app/room-client/screen-announcements.ts", root), "utf8"), /item\.userId === incoming\.userId \|\| item\.sessionId === incoming\.sessionId/);
  assert.match(room, /removeRemoteBroadcastsByOwner\(senderSessionId, data\.kind, data\.streamId\)/);
  // Esta garantia checava o auto-select antigo ("se nada estiver selecionado,
  // escolhe a primeira transmissão sozinho"). Esse comportamento foi removido
  // de propósito pelo fluxo de clique explícito em "Assistir" — ver
  // liveWatchRef/requestLiveWatch e a cobertura em "mantém as fontes
  // independentes..." e "só abre transmissão remota depois do clique
  // explícito em Assistir", que já travam a ausência dessa condição.
  assert.doesNotMatch(room, /!selectedViewRef\.current && !syncSessionRef\.current/);
  assert.match(room, /presence_update", level, muted, outputMuted/);
  assert.match(workspace, /onClick=\{\(\) => void openProfile\(member\.userId\)\} aria-label=\{`Ver perfil de/);
  assert.match(workspace, /aria-label="Áudio totalmente mutado"/);
  assert.match(workspace, /if \(next\) \{\s*activeRoomRef\.current\?\.setMuted\(true\)/);
  assert.match(signaling, /outputMuted/);
  assert.match(signaling, /type = "presence_state"/);
  assert.match(signaling, /TrySendAsync/);
  assert.ok((signaling.match(/TrySendRawAsync\(client/g) ?? []).length >= 2, "entrada e saída não podem falhar por causa de outro socket encerrado");
  assert.match(await readFile(new URL("frontend/app/workspace-client/server-rail.tsx", root), "utf8"), /<BrandMark className="h-8 w-8" \/>/);
});

test("mantém servidores privados e libera chat somente depois da amizade", async () => {
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  const backend = await backendHostSource();
  const database = await readFile(new URL("backend/Data/Database.cs", root), "utf8");
  const communities = await readFile(new URL("backend/Data/Database.Communities.cs", root), "utf8");
  const direct = await readFile(new URL("backend/Data/Database.Direct.cs", root), "utf8");

  assert.match(database, /CREATE TABLE IF NOT EXISTS server_members/);
  assert.match(database, /CREATE TABLE IF NOT EXISTS friend_requests/);
  assert.match(communities, /JOIN server_members m ON m\.server_id=s\.id/);
  assert.match(direct, /friend_requests f WHERE f\.status='accepted'/);
  assert.match(backend, /MapPost\("\/api\/servers\/\{serverId:guid\}\/invites"/);
  assert.match(backend, /MapPost\("\/api\/invites\/\{token\}\/accept"/);
  assert.match(backend, /MapPatch\("\/api\/profile"/);
  assert.match(workspace, /api\/friends\/requests/);
  assert.match(workspace, /api\/invites\/\$\{encodeURIComponent\(invite\)\}\/accept/);
  assert.match(workspace, /profile-card-popover/);
  assert.match(workspace, /avatarUrl: profileUser\.avatarUrl/);
});

test("separa @nome imutável do nome de exibição e avisa novas solicitações", async () => {
  const account = await readFile(new URL("frontend/app/account-gate.tsx", root), "utf8");
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  const backend = await backendHostSource();
  const database = await readFile(new URL("backend/Data/Database.cs", root), "utf8");
  const social = await readFile(new URL("backend/Data/Database.Social.cs", root), "utf8");

  assert.match(account, /Nome de exibição/);
  assert.match(account, /name="username"/);
  assert.match(account, /Seu @nome permanente/);
  assert.match(database, /idx_users_username_unique ON users\(lower\(username\)\)/);
  assert.match(database, /DROP INDEX IF EXISTS idx_users_display_name_unique/);
  assert.match(backend, /MapGet\("\/api\/users\/search"/);
  assert.match(backend, /MapPatch\("\/api\/profile\/status"/);
  assert.doesNotMatch(backend, /MapGet\("\/api\/users"/);
  assert.match(social, /lower\(u\.username\)=lower\(@username\)/);
  assert.doesNotMatch(social, /UPDATE users SET username/);
  assert.doesNotMatch(social, /ORDER BY u\.display_name LIMIT 50/);
  assert.match(workspace, /Nenhuma conta é exibida até você fazer uma busca/);
  assert.match(workspace, /Não encontramos esse usuário/);
  assert.match(workspace, /own-profile-popover/);
  assert.match(workspace, /PRESENCE_LABELS/);
  assert.match(workspace, /presence-menu-trigger/);
  assert.match(workspace, /Copiar ID do usuário/);
  assert.match(workspace, /Abrir chamada de voz/);
  assert.doesNotMatch(workspace, /Buscar pelo nome único/);
  assert.doesNotMatch(workspace, /<h2>Seus amigos<\/h2>/);
  assert.match(workspace, /notification-bell/);
  assert.match(workspace, /incomingRequestIdsRef/);
  assert.match(workspace, /playUiSound\("message"\)/);
});

test("reportar bug, notificações e tema ficam na ponta direita de todo cabeçalho, não no rodapé da barra de servidores", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const types = await readFile(new URL("frontend/app/room-client/types.ts", root), "utf8");
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");

  assert.match(types, /headerActions\?: ReactNode;/);
  assert.match(workspace, /const headerActions = <span className="header-actions ml-auto[^"]*">\s*<IconButton size="sm" className=\{`bug-report-trigger [\s\S]*?aria-label="Reportar um bug" title="Reportar um bug"><RiBugFill className="h-5 w-5" \/><\/IconButton>\s*<IconButton size="sm" className="notification-bell relative"[\s\S]*?aria-expanded=\{notificationsOpen\}[\s\S]*?title="Notificações"[\s\S]*?<IconButton size="sm" onClick=\{toggleTheme\}/);
  // canal e conversa privada (RoomClient) + Amigos + estado vazio sem servidor
  assert.equal((workspace.match(/headerActions=\{headerActions\}/g) ?? []).length, 2);
  // a barra de Amigos ganhou abas, mas as ações continuam na ponta direita dela
  assert.match(workspace, /<h1 className="shrink-0 text-base font-medium leading-5">Amigos<\/h1>[\s\S]*?Adicionar amigo<\/button>\s*<\/div>\s*\{headerActions\}<\/header>/);
  assert.match(workspace, /<b className="text-base font-semibold md:hidden">Dispeak<\/b>\{headerActions\}<\/header>/);
  // canal, conversa privada e o cabeçalho sobreposto ao palco da chamada (que esconde o normal)
  assert.equal((room.match(/\{headerActions\}/g) ?? []).length, 2);
  // o rodapé da ServerRail só guarda os controles de voz da sidebar recolhida
  const railFooter = workspace.match(/<ServerRail [\s\S]*?: undefined\} \/>/)?.[0] ?? "";
  assert.ok(railFooter.includes("Controles de voz"));
  assert.doesNotMatch(railFooter, /notification-bell|toggleTheme/);
  // painel abre ancorado no canto superior direito, logo abaixo do cabeçalho de 49px
  assert.match(workspace, /notification-panel fixed inset-x-2 top-\[57px\][^"]*max-h-\[70svh\][^"]*sm:left-auto sm:w-80/);
  assert.doesNotMatch(workspace, /notification-panel fixed bottom-3/);
  assert.match(workspace, /\.notification-panel, \.notification-bell/);
});

test("notifica menções válidas e oferece autocomplete por membros da conversa", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  const backend = await backendHostSource();
  const database = await readFile(new URL("backend/Data/Database.cs", root), "utf8");
  const notifications = await readFile(new URL("backend/Data/Database.Notifications.cs", root), "utf8");

  assert.match(database, /CREATE TABLE IF NOT EXISTS chat_mentions/);
  assert.match(notifications, /JOIN server_members member/);
  assert.match(notifications, /JOIN direct_participants member/);
  assert.match(backend, /ExtractMentionUsernames/);
  assert.match(backend, /MapGet\("\/api\/notifications"/);
  assert.match(backend, /MapPost\("\/api\/notifications\/\{notificationId:guid\}\/read"/);
  assert.match(room, /mention-suggestions/);
  assert.match(room, /renderMessageBody/);
  assert.match(workspace, /mentionNotifications/);
  assert.match(workspace, /openMentionNotification/);
});

test("limita o upload da malha e otimiza a tela para vídeo", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const rtcConfig = await readFile(new URL("frontend/app/room-client/rtc-config.ts", root), "utf8");
  const quality = await readFile(new URL("frontend/app/screen-quality.ts", root), "utf8");

  // a matemática do orçamento vive em screen-quality.ts e tem teste próprio em
  // screen-quality.test.mjs; aqui só se garante que o componente está ligado nela
  assert.match(room, /from "\.\/screen-quality"/);
  assert.match(room, /screenEncodingFor\(peerCount, fractionLost, screenProfileRef\.current, screenTargetFpsRef\.current\)/);
  // o teto automático (prioridade da voz / upload, room-client/voice-priority.ts) parte do mesmo encoding.maxBitrate
  assert.match(room, /outgoing\.maxBitrate = effectiveScreenKbps\(encoding\.maxBitrate \/ 1000, /);
  assert.match(room, /outgoing\.scaleResolutionDownBy = encoding\.scaleResolutionDownBy;/);
  assert.match(room, /outgoing\.networkPriority = "high"/);
  assert.match(room, /parameters\.degradationPreference = screenDegradationPreference\(screenProfileRef\.current, desktopGameCaptureActiveRef\.current\);/);
  assert.match(room, /maxFramerate = encoding\.maxFramerate/);
  assert.match(quality, /game \? "maintain-framerate" : "maintain-resolution"/);

  // tela otimizada para movimento, não para texto; áudio fora do processamento de voz
  assert.match(room, /contentHint = desktopGameCaptureActiveRef\.current \|\| screenProfileRef\.current === "game" \|\| screenTargetFpsRef\.current > 30 \? "motion" : "detail"/);
  assert.match(room, /contentHint = "music"/);

  // os dois perfis aparecem na interface e a escolha persiste neste navegador
  const shareDialog = await readFile(new URL("frontend/app/room-client/screen-share-dialog.tsx", root), "utf8");
  assert.match(shareDialog, /Máxima nitidez — até 8 Mbps/);
  assert.match(shareDialog, /Jogo do Windows — áudio isolado, até 4,5 Mbps/);
  assert.match(room, /dispeak-screen-profile/);

  // adaptação por par usando a perda relatada pelo receptor
  assert.match(room, /remote-inbound-rtp/);
  assert.match(room, /fractionLost/);

  // um par que entra no meio da transmissão precisa redistribuir o orçamento na
  // hora, senão o upload estoura o teto até o próximo ciclo do afinador
  assert.match(room, /connectionState === "connected" && screenSharingRef\.current\) void tuneScreenSenders\(\)/);

  // o afinador precisa parar junto com a transmissão e no desmonte
  assert.match(room, /clearInterval\(screenTuneTimerRef\.current\)/);
  assert.ok((room.match(/stopScreenTuning\(\)/g) ?? []).length >= 3, "stopScreenTuning deve ser chamado ao parar a transmissão e ao desmontar");

  // a topologia continua P2P em malha: nada de servidor de mídia
  assert.match(room, /voiceMeshPeersRef/);
  assert.match(rtcConfig, /stun:stun\.l\.google\.com:19302/);
});

test("ICE restart força relay-only após falhas repetidas e recria o canal de controle", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const rtcConfig = await readFile(new URL("frontend/app/room-client/rtc-config.ts", root), "utf8");
  const arquitetura = await readFile(new URL(".claude/docs/arquitetura.md", root), "utf8");

  // começa sempre permitindo direto + relay; só escala pra relay-only depois
  // de falhar repetidamente com um par específico, nunca de saída
  assert.match(rtcConfig, /iceTransportPolicy: "all"/);
  assert.match(rtcConfig, /const ICE_RELAY_FALLBACK_ATTEMPTS = 2/);
  assert.match(room, /const iceRestartAttemptsRef = useRef\(new Map<string, number>\(\)\)/);

  // o fallback é por par (RTCPeerConnection.setConfiguration), não global —
  // outro par ou uma sessão de chamada nova não herdam o relay forçado.
  // shouldForceRelay é a mesma decisão extraída para app/room-client/connection-recovery.ts
  // (testada em isolamento em tests/connection-recovery.test.mjs).
  assert.match(room, /import \{[^}]*shouldForceRelay[^}]*\} from "\.\/room-client\/connection-recovery"/);
  assert.match(room, /shouldForceRelay\(attempts, ICE_RELAY_FALLBACK_ATTEMPTS\) && peer\.getConfiguration\(\)\.iceTransportPolicy !== "relay"/);
  assert.match(room, /peer\.setConfiguration\(\{ \.\.\.rtcConfigRef\.current, iceTransportPolicy: "relay" \}\)/);

  // a renovação periódica de credenciais TURN não pode desfazer um relay já
  // forçado no meio da recuperação de um par
  assert.match(room, /const forcedRelay = peer\.getConfiguration\(\)\.iceTransportPolicy === "relay"/);
  assert.match(room, /peer\.setConfiguration\(forcedRelay \? \{ \.\.\.nextConfig, iceTransportPolicy: "relay" \} : nextConfig\)/);

  // o contador só zera depois de ICE_STABILITY_WINDOW_MS de estabilidade real
  // (iceRouteIsStable), não na hora que volta a "connected" — uma rota que
  // oscila connected/disconnected a cada poucos segundos nunca deve resetar de
  // graça, senão o fallback pra relay nunca é alcançado numa rota flapping.
  assert.match(room, /const ICE_STABILITY_WINDOW_MS = 30_000/);
  assert.match(room, /iceStableSinceRef\.current\.set\(targetSessionId, Date\.now\(\)\)/);
  assert.match(room, /iceRouteIsStable\(stableSince, Date\.now\(\), ICE_STABILITY_WINDOW_MS\)\) iceRestartAttemptsRef\.current\.delete\(targetSessionId\)/);

  // o datachannel de controle roda sobre o mesmo DTLS\/SCTP do ICE e pode
  // fechar numa falha; sem recriar, chat/voto/sync ficam mudos mesmo com o
  // áudio de volta
  assert.match(room, /controlChannel\.readyState === "closed" \|\| controlChannel\.readyState === "closing"/);
  assert.match(room, /bindControlChannel\(targetSessionId, peer\.createDataChannel\("concord-control", \{ ordered: true \}\)\)/);

  assert.match(arquitetura, /ICE_RELAY_FALLBACK_ATTEMPTS/);
});

test("sessão sincronizada carrega uma URL direta sem upload de arquivo", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");

  // a matemática mora em playback-sync.ts e tem teste próprio; aqui é a ligação
  assert.match(room, /from "\.\/playback-sync"/);
  assert.match(room, /receiveSyncState|correctSyncDrift/);

  // protocolo de controle: só posição trafega, nunca mídia
  for (const tipo of ["sync_start", "sync_state", "sync_ready", "sync_stop"]) {
    assert.match(room, new RegExp(`type: "${tipo}"`), `falta a mensagem ${tipo}`);
  }
  assert.doesNotMatch(room, /sync_state[^}]*stream/, "sync_state não pode carregar mídia");

  // o condutor fornece uma URL de mídia; não existe mais upload/object URL
  assert.match(room, /id="sync-url"/);
  assert.match(room, /normalizeMediaUrl/);
  assert.match(room, /mediaUrl/);
  assert.doesNotMatch(room, /id="sync-file"|syncFile|sync-file/);
  assert.doesNotMatch(room, /URL\.createObjectURL/);

  // só o condutor emite; seguidor nunca vira fonte
  assert.match(room, /function announceSyncNow\(\) \{\s*const session = syncSessionRef\.current;\s*if \(!session\?\.conductor\) return;/);
  assert.match(room, /if \(!session \|\| session\.conductor\) return;/);

  // deriva corrigida continuamente pelo timeupdate, não só no heartbeat
  assert.match(room, /onTimeUpdate=/);

  // quem entra depois recebe a origem e o estado atuais pelo canal desse par
  assert.match(room, /dataChannel\.send\(JSON\.stringify\(\{\s*type: "sync_start"/);
  assert.match(room, /dataChannel\.send\(JSON\.stringify\(\{\s*type: "sync_start",[\s\S]*?kind: session\.kind,/,
    "quem entra depois precisa receber o tipo YouTube, não tentar abrir o link como vídeo direto");
  assert.match(room, /const youtubePlayer = session\.kind === "youtube" \? youtubePlayerRef\.current : null/);
  assert.match(room, /container\.appendChild\(mount\);\s*youtubePlayerRef\.current = new YT\.Player\(mount,/,
    "cada sessão precisa de um mount novo dentro de um invólucro React estável");
  assert.match(room, /shouldReloadSyncMedia/);
  assert.match(room, /onLoadedMetadata=\{handleSyncMetadata\}/);
  assert.match(room, /onDurationChange=\{handleSyncMetadata\}/,
    "MP4 fragmentado pode publicar a duração só depois de loadedmetadata");
  assert.match(room, /function handleSyncMetadata\(\)[\s\S]*applyPendingSyncState\(\)/);
  assert.match(room, /normalizeCatalogPlaybacks\(title\.playbacks\)/,
    "fontes duplicadas do mesmo episódio não podem virar dois passos na fila");
  assert.match(room, /effectiveSyncDuration > 0 \? formatPosition\(effectiveSyncDuration\) : "--:--"/,
    "duração ainda desconhecida não deve parecer um vídeo de zero segundos");

  // ninguém recebe controles nativos: o condutor controla a linha do tempo e
  // cada usuário controla localmente volume, PiP e tela cheia
  assert.match(room, /controls=\{false\}/);
  // um controlador só por player (MediaController): volume local, PiP e tela cheia de cada um, a linha do condutor no começo da barra
  assert.match(room, /<MediaController variant="player" label=\{playerLabel\}/);
  assert.match(room, /leading=\{viewingSyncSession && syncSession\?\.conductor \? <>/);
  assert.match(room, /toggleMediaAudio/);
  assert.match(room, /togglePlayerFullscreen/);
  assert.match(room, /togglePictureInPicture/);
  assert.match(room, /const viewingSyncSession = Boolean\(syncSession && selectedBroadcastId === "sync"\)/);
  assert.match(room, /const viewingRemoteBroadcast = Boolean\(selectedRemoteBroadcast\)/);
  assert.match(room, /const showViewerControls = watchingBroadcast;/);
  // em tela cheia com voz a barra de chamada também some com o mouse parado (inclusive para o condutor)
  // (2026-11-09) o controlador some com o mouse parado para todo mundo, menos o condutor fora da tela cheia
  assert.match(room, /const playerControlsAutoHide = !\(viewingSyncSession && conductingSyncSession\) \|\| fullscreenCallBar;/);
  assert.match(room, /autoHide=\{playerControlsAutoHide\}/);
  const controllerSource = await readFile(new URL("frontend/app/room-client/media-controller.tsx", root), "utf8");
  assert.match(controllerSource, /MEDIA_CONTROLLER_IDLE_MS/);
  assert.match(controllerSource, /surface\.addEventListener\("pointermove", onActivity\)/);
  // O auto-hide da barra de controles virou opacidade/translate condicional
  // em Tailwind (sem classes CSS dedicadas "auto-hide"/"is-hidden"); o teto
  // continua sempre overflow-hidden (chat-first-content), as fontes
  // alternativas viram uma fileira com scroll horizontal (overflow-x-auto) no
  // lugar do antigo CSS grid, e a centralização do vídeo é o comportamento
  // padrão de object-contain, sem override de object-position dedicado.
  assert.match(controllerSource, /\$\{visible \? "opacity-100" : "opacity-0"\}/);
  assert.match(room, /chat-first-content flex min-h-0 flex-1 flex-col overflow-hidden/);
  // a fileira de membros do Foco (CallMembersRow) mora em call-grid.tsx desde 2026-10-30
  assert.match(await readFile(new URL("frontend/app/room-client/call-grid.tsx", root), "utf8"), /flex shrink-0 gap-2 overflow-x-auto" hidden=\{hidden\} aria-label="Outras fontes disponíveis"/);
  assert.match(room, /ref=\{streamVideoRef\} autoPlay playsInline muted controls=\{false\} className=\{`absolute inset-0 h-full w-full object-contain/);
  assert.match(room, /else if \(lastSyncRef\.current && !lastSyncRef\.current\.paused\)/);

  // URL sincronizada e WebRTC vivem em players distintos. Assim uma nova
  // transmissão não desmonta nem reinicia o filme que já estava em andamento.
  assert.match(room, /const streamVideoRef = useRef<HTMLVideoElement>\(null\)/);
  assert.match(room, /ref=\{videoRef\}[\s\S]*ref=\{streamVideoRef\}/);
  assert.doesNotMatch(room, /videoRef\.current\.srcObject = (?:stream|item\.stream)/);
  assert.match(room, /function selectSyncView\(\)/);
  assert.match(room, /function selectBroadcast\(item: RemoteBroadcast\)/);
  // a sessão sincronizada entra na grade/faixa como um quadradinho próprio (focusId "sync")
  assert.match(room, /buildCallTiles\(isConnectedToVoice \? callParticipants : EMPTY_CALL_PARTICIPANTS, callSources, syncSession \? syncSession\.mediaTitle : null\)/);
  assert.match(room, /if \(focusId === "sync"\) \{ selectSyncView\(\); return; \}/);

  // o heartbeat precisa parar ao encerrar e no desmonte
  assert.ok((room.match(/stopSyncHeartbeat\(\)/g) ?? []).length >= 3, "stopSyncHeartbeat faltando em algum caminho");
});

test("Watch Together do YouTube reaproveita o protocolo genérico de sincronia sem quebrar o player de URL direta", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const roomTypes = await readFile(new URL("frontend/app/room-client/types.ts", root), "utf8");
  const playbackSync = await readFile(new URL("frontend/app/playback-sync.ts", root), "utf8");
  const worker = await readFile(new URL("frontend/worker/index.ts", root), "utf8");

  // a URL direta continua existindo do jeito que já era: <video> tocando arquivo
  assert.match(room, /function startSyncSession\(rawUrl: string, preferredTitle\?: string\)/);
  assert.match(room, /player\.src = mediaUrl/);
  assert.match(room, /kind: "video"/);

  // YouTube é um caminho novo, não substitui o antigo — nunca extrai vídeo,
  // só controla o player oficial embutido via IFrame Player API
  assert.match(playbackSync, /export function extractYouTubeVideoId/);
  assert.match(room, /function startYoutubeSync\(rawUrl: string\)/);
  assert.match(room, /https:\/\/www\.youtube\.com\/iframe_api/);
  assert.match(room, /new YT\.Player\(mount/);
  assert.doesNotMatch(room, /ytdl|youtube-dl|extractStream|\.m3u8/i, "não pode existir extração de stream do YouTube");

  // os dois caminhos compartilham o mesmo protocolo de sinalização (P2P, nunca backend)
  assert.match(roomTypes, /kind\?: SyncKind/);
  assert.match(roomTypes, /type SyncKind = "video" \| "youtube"/);
  assert.match(room, /function receiveSyncState\(positionSeconds: number, paused: boolean\)/);
  assert.match(room, /if \(session\.kind === "youtube"\) applyPendingYoutubeState\(\);\s*else applyPendingSyncState\(\);/);

  // seguidor de YouTube também nunca vira fonte, mesma regra do player nativo
  assert.match(room, /function applyPendingYoutubeState\(\)[\s\S]*if \(!player \|\| !session \|\| session\.conductor \|\| !reference\) return;/);
  assert.match(room, /playerVars: \{ controls: conductor \? 1 : 0/);

  // player oficial embutido, nunca contorna anúncio nem DRM
  assert.doesNotMatch(room, /adblock|skipAd|removeAd/i);

  // CSP precisa liberar a origem do YouTube para o iframe e o script da API
  assert.match(worker, /frame-src https:\/\/www\.youtube\.com https:\/\/www\.youtube-nocookie\.com/);
  assert.match(worker, /script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob: https:\/\/www\.youtube\.com/);

  assert.match(room, /ref=\{youtubeContainerRef\} className=\{`absolute inset-0 h-full w-full/);
});

test("mantém as fontes independentes, elimina transmissões fantasmas e organiza as ferramentas do chat", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const signaling = await readFile(new URL("backend/Realtime/VoiceSignaling.cs", root), "utf8");
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");

  assert.match(room, /const stoppedBroadcastsRef = useRef\(new Set<string>\(\)\)/);
  assert.match(room, /function upsertRemoteBroadcast\(incoming: RemoteBroadcast\)/);
  assert.match(room, /item\.userId === incoming\.userId && item\.kind === incoming\.kind/);
  assert.match(room, /function commitRemoteBroadcasts\(next: RemoteBroadcast\[\]\)/);
  assert.match(room, /remoteBroadcastsRef\.current = next;\s*setRemoteBroadcasts\(next\)/);
  assert.match(room, /function discardRemoteBroadcastResources[\s\S]*item\.stream\.getTracks\(\)\.forEach\(\(track\) => track\.stop\(\)\)/);
  assert.match(room, /item\.userId === senderUserId && item\.kind === data\.kind/);
  assert.match(room, /function removeRemoteBroadcast\(broadcastId: string\)/);
  assert.match(room, /function removeRemoteBroadcastsByOwner\(sessionId: string, kind: "screen" \| "camera", streamId = ""\)/);
  assert.match(room, /if \(!state\.active\) return \{ type: "media_stop", kind: "screen", streamId: state\.streamId \}/);
  assert.match(room, /sendSignal\(\{ type: "media_stop", kind: "camera", streamId: stream\.id \}, "camera_media", buildCameraMediaIntent\)/);
  assert.match(signaling, /if \(type == "media_stop"\)/);
  assert.match(signaling, /senderSessionId = sender\.SessionId/);
  assert.match(room, /function selectFallbackSource\(/);
  assert.match(room, /event\.track\.addEventListener\("ended"/);
  // A faixa de vídeo que termina remove a transmissão — a menos que o mesmo MediaStream já tenha
  // uma faixa viva (a tela voltou do fallback P2P para o SFU e trocou as faixas no lugar).
  assert.match(room, /event\.track\.kind === "video"\) \{\s*if \(!stream\.getVideoTracks\(\)\.some\(\(track\) => track\.readyState === "live"\)\) removeRemoteBroadcast\(broadcastId\)/);
  // a faixa de baixo nunca repete a fonte ampliada (sem segundo <video> para o mesmo stream)
  assert.match(room, /const callStripTiles = \(streamsOnly \? splitView\.screens : displayTiles\)\.filter\(\(tile\) => tile\.focusId !== selectedBroadcastId && tile\.id !== pinnedTile\?\.id\)/);
  assert.match(room, /for \(const item of remoteBroadcasts\) callSources\.push\(\{ id: item\.id/);
  assert.match(room, /if \(selectedViewRef\.current === incoming\.id \|\| replacesSelected\) selectBroadcast/);
  assert.doesNotMatch(room, /if \(\(!selectedViewRef\.current && !syncSessionRef\.current\) \|\| selectedViewRef\.current === incoming\.id/);
  assert.match(room, /liveWatchRef/);
  assert.match(room, /watchLive: requestLiveWatch/);
  assert.match(workspace, /Entrar na voz sozinho não inicia nenhum player/);
  assert.match(room, /function selectFallbackSource\(\) \{[\s\S]*setSelectedBroadcastId\(""\)/);
  // só toca o áudio da tela que está sendo vista: a ampliada, as da grade, as de outra janela e a do miniplayer (nunca com a sessão ampliada)
  // a regra de quais telas tocam (inclusive a fixada no Foco) é executada em tests/stream-popout.test.mjs
  assert.match(room, /const audibleScreenIds = audibleScreenIdsFor\(\{ screenIds: remoteBroadcasts\.filter\(\(item\) => item\.kind === "screen"\)/);

  // Par que cai (ou fecha a aba sem avisar via media_state) precisa liberar a
  // faixa remota, senão o quadradinho na matriz pode reter o último quadro.
  assert.match(room, /function removeVoicePeer\(sessionId: string, options\?: \{ preserveIceRestartState\?: boolean \}\)[\s\S]*for \(const item of remoteBroadcastsRef\.current\) if \(item\.sessionId === sessionId\) discardRemoteBroadcastResources\(item\);[\s\S]*commitRemoteBroadcasts\(remainingBroadcasts\);/);

  assert.match(room, /chatMediaTab === "gifs"/);
  assert.match(room, /chatMediaTab === "stickers"/);
  assert.match(room, /chatMediaTab === "emoji"/);
  assert.match(room, /Buscar figurinha/);
  assert.match(room, /\+ Criar figurinha/);
  assert.match(room, /media-picker absolute bottom-full right-2\.5 z-\[400\] mb-2 flex h-\[min\(690px,calc\(100dvh-180px\)\)\] w-\[min\(592px,calc\(100%-20px\)\)\] min-h-\[360px\] flex-col overflow-hidden rounded-xl/);
  assert.match(room, /<nav className="flex shrink-0 border-b border-stone-200 dark:border-stone-800" aria-label="Tipo de mídia">/);
  assert.match(room, /thin-scroll grid min-h-0 flex-1 grid-cols-4 gap-1 overflow-y-auto px-2 pb-2">/);
});

test("oferece múltiplas telas, webcam, conversas privadas e mídia no chat", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const mediaTile = await readFile(new URL("frontend/app/room-client/media-tile.tsx", root), "utf8");
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  const program = await backendHostSource();
  const database = await readFile(new URL("backend/Data/Database.cs", root), "utf8");
  const direct = await readFile(new URL("backend/Data/Database.Direct.cs", root), "utf8");
  const worker = await readFile(new URL("frontend/worker/index.ts", root), "utf8");
  const mediaProxy = await readFile(new URL("backend/Integrations/MediaProxyService.cs", root), "utf8");

  assert.match(room, /type: "media_state"/);
  assert.match(room, /navigator\.mediaDevices\.getUserMedia\(\{ video: true, audio: false \}\)/);
  assert.match(worker, /Permissions-Policy", "camera=\(self\), microphone=\(self\), display-capture=\(self\)/);
  assert.doesNotMatch(worker, /Permissions-Policy", "camera=\(\)/);
  assert.match(room, /videoTrack\.applyConstraints\(\{/);
  assert.match(room, /Permissão da webcam negada/);
  assert.match(room, /Nenhuma webcam foi encontrada/);
  assert.match(room, /A webcam está ocupada ou bloqueada por outro aplicativo/);
  assert.match(room, /toggleCamera: \(\) =>/);
  assert.match(workspace, /aria-label=\{mediaState\.camera \? "Desligar webcam" : "Ligar webcam"\}/);
  // várias telas/webcams ao mesmo tempo: cada uma vira um quadradinho, e a ampliada sai da faixa
  assert.match(room, /!callGridActive && callStripTiles\.length > 0 && <CallMembersRow tiles=\{callStripTiles\} onSelect=\{selectCallTile\}/);
  assert.match(room, /if \(screenStreamRef\.current\) callSources\.push\(\{ id: "local-screen"/);
  assert.match(room, /if \(cameraStreamRef\.current\) callSources\.push\(\{ id: "local-camera"/);
  assert.match(mediaTile, /function MediaTile/);
  assert.match(mediaTile, /<CallTile tile=\{\{ kind: "stream"/);
  assert.match(room, /Webcam publicada/);
  assert.match(room, /messageScope === "direct"/);
  assert.match(room, /mediaKind: "sticker"/);
  assert.match(room, /complete-emoji-picker/);
  assert.match(workspace, /Chats privados/);
  assert.match(workspace, /isCurrentCall && <small [^>]*>\{privateCall\?\.status === "ringing" \? "chamando" : "em ligação"\}/);
  assert.match(workspace, /connectPrivateVoice/);
  assert.match(program, /api\/calls\/\{roomId:guid\}\/signal-ticket/);
  assert.match(program, /api\/direct\/\{conversationId:guid\}\/messages/);
  assert.match(program, /api\/stickers/);
  assert.match(program, /api\/media\/proxy/);
  assert.match(direct, /CanAccessCallAsync/);
  assert.match(database, /CREATE TABLE IF NOT EXISTS direct_messages/);
  assert.match(database, /CREATE TABLE IF NOT EXISTS user_stickers/);
  assert.match(worker, /img-src 'self' data: blob: https:/);
  assert.match(mediaProxy, /addresses\.Any\(IsPrivate\)/);
  assert.doesNotMatch(mediaProxy, /image\/svg/);
});

test("só abre transmissão remota depois do clique explícito em Assistir", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  const roomTypes = await readFile(new URL("frontend/app/room-client/types.ts", root), "utf8");

  assert.match(roomTypes, /watchLive\(userId: string, kind: "screen" \| "camera" \| "sync"\): void/);
  assert.match(roomTypes, /getLivePreview\(userId: string, kind: "screen" \| "camera"\): MediaStream \| null/);
  assert.match(room, /const liveWatchRef = useRef<LiveWatchState>\(LIVE_WATCH_IDLE\)/);
  assert.match(room, /watchLive: requestLiveWatch/);
  assert.match(room, /getLivePreview/);
  // "Assistir" abre o player NA HORA em "Conectando…" e o pedido sobrevive ao
  // desmonte da malha antiga (closeVoiceMesh não apaga mais o pedido).
  const closeMesh = room.slice(room.indexOf("function closeVoiceMesh()"), room.indexOf("function broadcastWire("));
  assert.doesNotMatch(closeMesh, /liveWatch/);
  assert.match(room, /const broadcastOpen = focusedBroadcast \|\| liveWatchActive \|\| callGridActive \|\| Boolean\(pinnedTile\);/);
  assert.match(room, /role=\{liveWatch\.phase === "failed" \? "alert" : "status"\}/);
  assert.match(room, /Tentar de novo/);
  assert.match(room, /function leaveVoice\(\) \{\s*cancelLiveWatch\(\);/);
  assert.match(room, /function playStreamVideo\(video: HTMLVideoElement\)/);
  assert.match(workspace, /if \(pending\.watch\) roomRef\.current\?\.watchLive\(pending\.watch\.userId, pending\.watch\.kind\);\s*void enterVoice\(channel\)/);
  assert.doesNotMatch(workspace, /"Abrindo a transmissão…"/);
  assert.match(room, /if \(selectedViewRef\.current === incoming\.id \|\| replacesSelected\) selectBroadcast/);
  assert.doesNotMatch(room, /if \(\(!selectedViewRef\.current && !syncSessionRef\.current\) \|\| selectedViewRef\.current === incoming\.id/);
  assert.match(room, /function selectFallbackSource\(\) \{[\s\S]*setSelectedBroadcastId\(""\)/);
  assert.match(room, /className="live-source-picker/);
  assert.match(room, /<MediaTile className="w-full" stream=\{item\.stream\}[\s\S]*Webcam ao vivo/);
  assert.match(room, /Escolha o que assistir/);
  assert.match(workspace, /className="live-activity-popover/);
  assert.match(workspace, /<LiveActivityPreview activity=\{activityPopover\}/);
  assert.match(workspace, />Ao vivo<\/span>/);
  assert.match(workspace, /Entrar na voz sozinho não inicia nenhum player/);
  assert.match(workspace, /onClick=\{\(\) => void watchLive\(activityPopover, "screen"\)\}/);
  assert.match(workspace, /onClick=\{\(\) => void watchLive\(activityPopover, "sync"\)\}/);
});

test("ligações privadas tocam e só conectam o destinatário depois do aceite", async () => {
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  const sounds = await readFile(new URL("frontend/app/ui-sounds.ts", root), "utf8");
  const program = await backendHostSource();
  const database = await readFile(new URL("backend/Data/Database.cs", root), "utf8");
  const direct = await readFile(new URL("backend/Data/Database.Direct.cs", root), "utf8");

  assert.match(workspace, /> Amigos/);
  assert.match(workspace, /workspaceMode === "friends"/);
  assert.match(workspace, /privateCall\?\.status === "ringing" && privateCall\.calleeId === user\.id && <Dialog open onClose=\{\(\) => void rejectPrivateCall\(\)\} title="Ligação recebida"/);
  assert.match(workspace, /Ligação recebida/);
  assert.match(workspace, /acceptPrivateCall/);
  assert.match(workspace, /rejectPrivateCall/);
  assert.match(workspace, /endPrivateCall/);
  assert.match(workspace, /call-ring/);
  assert.match(workspace, /call-outgoing/);
  assert.match(workspace, /await connectPrivateVoice\(target\)/);
  assert.match(program, /api\/direct\/\{conversationId:guid\}\/calls/);
  assert.match(program, /api\/private-calls\/active/);
  assert.match(program, /"accept" or "reject" or "end"/);
  assert.match(database, /CREATE TABLE IF NOT EXISTS private_calls/);
  assert.match(direct, /status='accepted'/);
  assert.match(direct, /callee_id=@user AND status='ringing'/);
  assert.match(direct, /interval '60 seconds'/);
  assert.match(sounds, /"call-ring"/);
  assert.match(sounds, /"call-outgoing"/);
});

test("persiste imagens, GIFs e figurinhas no Cloudflare R2 sem expor segredos", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const roomTypes = await readFile(new URL("frontend/app/room-client/types.ts", root), "utf8");
  const mediaCdn = await readFile(new URL("frontend/app/room-client/media-cdn.ts", root), "utf8");
  const apiClient = await readFile(new URL("frontend/app/api-client.ts", root), "utf8");
  const program = await backendHostSource();
  const storage = await readFile(new URL("backend/Integrations/CloudflareR2Service.cs", root), "utf8");
  const giphy = await readFile(new URL("backend/Integrations/GiphyGifService.cs", root), "utf8");
  const frontendEnv = await readFile(new URL("frontend/.env.example", root), "utf8");
  const backendEnv = await readFile(new URL("backend/.env.example", root), "utf8");

  assert.match(program, /api\/media\/upload/);
  assert.match(program, /api\/media\/import/);
  assert.match(program, /CurrentUser/);
  assert.match(room, /new FormData\(\)/);
  // anexos do chat (imagem colada/arrastada/escolhida e mensagem.txt) sobem pelo mesmo upload ao R2 (composer-attachments.ts)
  assert.match(room, /void uploadChatFile\(file\)\.then\(/);
  assert.match(room, /persistMediaUrl\(stickerUrl\.trim\(\)\)/);
  assert.match(room, /persistMediaUrl\(sticker\.url\)/);
  assert.match(room, /Buscar no Giphy/);
  assert.match(roomTypes, /ChatMediaTab = "gifs" \| "stickers" \| "emoji"/);
  assert.match(room, /<form className=\{`relative shrink-0 bg-white px-2 pb-2 dark:bg-stone-800 \$\{activeVoiceChannelId \? "pt-2" : ""\}`\} onSubmit=\{sendMessage\}>/);
  assert.match(room, /uploadMedia\(file, "sticker"\)/);
  assert.match(room, /aria-label="Anexos prontos para enviar"/);
  assert.match(room, /GIF_DISCOVERY_TERMS/);
  assert.match(room, /api\/gifs\/featured/);
  assert.match(mediaCdn, /getRuntimeConfig\(\)\.mediaCdnUrl/);
  assert.match(mediaCdn, /resolveDisplayedMediaUrl\(url, mediaCdnUrl\(\), apiUrl\(\)\)/);
  assert.match(room, /\/api\/gifs\/search\?q=/);
  assert.match(room, /Powered by GIPHY/);
  assert.match(room, /<nav className="flex shrink-0 items-center gap-2" aria-label=\{`Ações da conversa com/);
  assert.match(room, /Buscar nesta conversa/);
  assert.match(room, /onStartPrivateCall/);
  assert.match(program, /api\/gifs\/search/);
  assert.match(program, /api\/gifs\/featured/);
  assert.match(program, /RequireRateLimiting\("media-search"\)/);
  assert.match(giphy, /api\.giphy\.com|v2\/search/);
  assert.match(giphy, /GIPHY_API_KEY/);
  assert.match(giphy, /contentfilter=medium/);
  assert.match(giphy, /media_filter=gif,tinygif/);
  assert.match(apiClient, /body instanceof FormData/);

  assert.match(storage, /MaxBytes = 8 \* 1024 \* 1024/);
  assert.match(storage, /r2\.cloudflarestorage\.com/);
  assert.match(storage, /publicUri\.Host\.EndsWith\("\.r2\.cloudflarestorage\.com"/);
  assert.match(storage, /AuthenticationRegion = "auto"/);
  assert.match(storage, /DisablePayloadSigning = true/);
  assert.match(storage, /DisableDefaultChecksumValidation = true/);
  assert.match(storage, /CacheControl = "public, max-age=31536000, immutable"/);
  assert.match(storage, /Detect\(bytes\)/);
  assert.doesNotMatch(storage, /file\.ContentType/);

  assert.match(frontendEnv, /^MEDIA_CDN_URL=/m);
  assert.doesNotMatch(frontendEnv, /ACCESS_KEY|SECRET_ACCESS_KEY/);
  for (const variable of ["CLOUDFLARE_R2_ACCOUNT_ID", "CLOUDFLARE_R2_ACCESS_KEY_ID", "CLOUDFLARE_R2_SECRET_ACCESS_KEY", "CLOUDFLARE_R2_BUCKET", "CLOUDFLARE_R2_PUBLIC_URL", "GIPHY_API_KEY"]) {
    assert.match(backendEnv, new RegExp(variable));
  }
});

test("a escolha da fonte fica com o seletor do navegador, sem atalho de abrir site", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const shareDialog = await readFile(new URL("frontend/app/room-client/screen-share-dialog.tsx", root), "utf8");
  assert.doesNotMatch(room, /openAndShare/);
  assert.doesNotMatch(shareDialog, /Abrir um site antes de transmitir|id="share-url"/);

  // o seletor oferece tela, janela e guia, sem forçar a guia como origem
  assert.match(room, /monitorTypeSurfaces: "include"/);
  assert.match(room, /preferCurrentTab: false/);
  assert.match(room, /selfBrowserSurface: "exclude"/);
  assert.match(room, /surfaceSwitching: "include"/);
  assert.doesNotMatch(room, /displaySurface: "browser"/);

  // a escolha final continua sendo do navegador — o app nunca captura sozinho
  assert.match(room, /getDisplayMedia/);
  assert.doesNotMatch(room, /preferCurrentTab: true/);
});

test("orienta sobre áudio de jogos ao transmitir tela", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const screenCapture = await readFile(new URL("frontend/app/screen-capture.ts", root), "utf8");

  // perfil Jogo inverte a orientação padrão: tela inteira é mais confiável
  // que guia/janela específica para trazer o áudio de jogos
  assert.match(screenCapture, /\.\.\.\(game \? \{ displaySurface: "window" \} : \{\}\)/);
  const shareDialog = await readFile(new URL("frontend/app/room-client/screen-share-dialog.tsx", root), "utf8");
  assert.match(shareDialog, /web\.profile === "game" && <small className="rounded-lg bg-warn-50 p-2\.5 text-xs text-warn-800 dark:bg-warn-950\/20 dark:text-warn-200"><b>Jogo fora do navegador:<\/b>/);
  assert.match(shareDialog, /Tela inteira<\/b> é o fallback, mas inclui outros apps de chamada/);

  // o aviso de falta de áudio fica específico quando a captura foi por
  // janela\/aplicativo, que é onde o Chrome mais falha em trazer o loopback
  const shareScreenSource = room.slice(room.indexOf("async function shareScreen"), room.indexOf("async function stopSharing"));
  assert.match(shareScreenSource, /const capturedVideoSettings = stream\.getVideoTracks\(\)\[0\]\?\.getSettings\(\);\s*const displaySurface = capturedVideoSettings\?\.displaySurface;/);
  assert.match(shareScreenSource, /displaySurface === "window" \|\| displaySurface === "application"/);
  assert.match(shareScreenSource, /if \(shareAudio && !capturedAudio\)/);
  assert.match(shareScreenSource, /await stopCurrentScreen\(true\)\.catch\(\(\) => undefined\)/);
  assert.match(shareScreenSource, /O navegador não conseguiu isolar o áudio desta janela/);
});

test("mantém o compositor visível, organiza mídia no dock e oferece tema e datas", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const roomTypes = await readFile(new URL("frontend/app/room-client/types.ts", root), "utf8");
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  const sounds = await readFile(new URL("frontend/app/ui-sounds.ts", root), "utf8");
  const css = await readFile(new URL("frontend/app/globals.css", root), "utf8");

  assert.match(room, /messageDayKey\(visibleMessages\[index - 1\]\.createdAt\) !== messageDayKey\(item\.createdAt\)/);
  assert.match(room, /formatMessageDay\(item\.createdAt\)/);
  assert.match(room, /playUiSound\(messageScope === "direct" \? "message-direct" : "message"\)/);
  assert.match(roomTypes, /toggleScreenShare\(\): void/);
  assert.match(roomTypes, /toggleSyncSession\(\): void/);
  assert.match(workspace, /role="menu" aria-label="Mais opções"/);
  // a seção de voz da dock só existe com chamada ativa; com a lista de canais recolhida, os controles de voz vão para o rodapé da barra de servidores
  assert.match(workspace, /<div className="voice-dock-status relative p-3">/);
  assert.match(workspace, /inert=\{!activeVoiceChannelId\}/);
  assert.match(workspace, /footer=\{sidebarCollapsed \? <span className="flex flex-col items-center gap-1\.5" aria-label="Controles de voz">/);
  assert.match(workspace, /aria-label=\{mediaState\.screen \? "Parar transmissão de tela" : "Transmitir tela"\}[^\n]*<RiCastFill className="h-5 w-5" \/>/);
  assert.match(workspace, /RiVideoOnFill className="h-5 w-5" \/> : <RiVideoOffFill className="h-5 w-5" \/>/);
  assert.match(workspace, /RiMovieFill className="h-5 w-5 shrink-0" \/>/);
  assert.match(workspace, /data-theme=\{theme\}/);
  assert.match(workspace, /dispeak-theme/);
  assert.match(sounds, /"message": \{ tones:/);
  assert.match(room, /chat-terminal primary-chat flex min-h-0 flex-1 flex-col[\s\S]*?ref=\{chatLogRef\}/);
  assert.match(css, /@custom-variant dark \(&:where\(\[data-theme="dark"\], \[data-theme="dark"\] \*\)\)/);
  assert.match(workspace, /<div className="voice-more-menu absolute bottom-full right-0 z-\[600\] animate-menu-in origin-bottom-right /);
  assert.match(room, /<form className=\{`relative shrink-0 bg-white px-2 pb-2 dark:bg-stone-800 \$\{activeVoiceChannelId \? "pt-2" : ""\}`\} onSubmit=\{sendMessage\}>/);
});

test("presença geral usa atividade real por sessão e expira sem heartbeat", async () => {
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  const models = await readFile(new URL("backend/Contracts/Models.cs", root), "utf8");
  const database = await readFile(new URL("backend/Data/Database.cs", root), "utf8");
  const social = await readFile(new URL("backend/Data/Database.Social.cs", root), "utf8");
  const communities = await readFile(new URL("backend/Data/Database.Communities.cs", root), "utf8");
  const program = await backendHostSource();

  assert.match(models, /record PresenceHeartbeatRequest\(Guid SessionId, DateTimeOffset LastActivityAt\)/);
  assert.match(database, /CREATE TABLE IF NOT EXISTS user_presence_sessions/);
  assert.match(database, /CREATE OR REPLACE VIEW effective_user_presence/);
  assert.match(database, /last_seen >= now\(\) - interval '90 seconds'/);
  assert.match(database, /last_activity_at >= now\(\) - interval '5 minutes'/);
  assert.match(program, /MapPost\("\/api\/presence\/heartbeat"/);
  assert.match(program, /MapPost\("\/api\/presence\/leave"/);
  assert.match(workspace, /const USER_PRESENCE_HEARTBEAT_MS = 20_000/);
  assert.match(workspace, /const USER_PRESENCE_IDLE_MS = 5 \* 60_000/);
  assert.match(workspace, /\["pointerdown", "pointermove", "keydown", "touchstart", "wheel"\]/);
  assert.match(workspace, /navigator\.sendBeacon\(`\$\{apiUrl\(\)\}\/api\/presence\/leave\?sessionId=/);
  // A lista de membros aberta não faz mais poll a cada 4s: refreshMembers é
  // guardada por membersOpen e é chamada quando o hub de workspace empurra
  // "members_changed" (ex.: alguém mudou de status), não por um timer.
  // "roles_changed" força o refetch mesmo com a coluna fechada (a cor do cargo também pinta o chat)
  assert.match(workspace, /async function refreshMembers\(force = false\) \{\s*if \(\(!membersOpen && !force\) \|\| !server\) return;/);
  assert.doesNotMatch(workspace, /window\.setInterval\(refresh, 4000\)/);
  assert.match(program, /await realtime\.PushToUsersAsync\(await db\.ListFellowServerMemberIdsAsync\(userId, ct\), "members_changed"\)/);
  // abrir e fechar o app avisam os outros, mas só quando a presença efetiva muda (nunca a cada batida)
  assert.match(program, /if \(presence\.Changed\) await PushPresenceChangeAsync/);
  assert.match(program, /await db\.LeavePresenceSessionAsync\(user\.Id, sessionId, ct\)\) await PushPresenceChangeAsync/);
  assert.match(social, /JOIN effective_user_presence p ON p\.user_id=u\.id/);
  assert.match(communities, /JOIN effective_user_presence p ON p\.user_id=u\.id/);
});

test("hub de tempo real de workspace substitui o polling REST por eventos empurrados", async () => {
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  const program = await backendHostSource();
  const workspaceRealtime = await readFile(new URL("backend/Realtime/WorkspaceRealtime.cs", root), "utf8");
  const signaling = await readFile(new URL("backend/Realtime/VoiceSignaling.cs", root), "utf8");
  const rosterBridge = await readFile(new URL("backend/Realtime/VoiceRosterBridge.cs", root), "utf8");
  const social = await readFile(new URL("backend/Data/Database.Social.cs", root), "utf8");
  const notifications = await readFile(new URL("backend/Data/Database.Notifications.cs", root), "utf8");
  const direct = await readFile(new URL("backend/Data/Database.Direct.cs", root), "utf8");

  // Ticket de curta duração (mesmo padrão de /api/calls/{roomId}/signal-ticket)
  // seguido de upgrade pro WebSocket de sessão — não por sala.
  assert.match(program, /MapPost\("\/api\/workspace\/signal-ticket"/);
  assert.match(program, /MapGet\("\/ws\/workspace"/);
  assert.match(workspaceRealtime, /public string CreateTicket\(Guid userId\)/);
  assert.match(workspaceRealtime, /class WorkspaceRealtimeRegistry/);
  assert.match(workspaceRealtime, /PushToUsersAsync/);
  assert.doesNotMatch(workspaceRealtime, /LingerCts|resumeSessionId/, "sem retomada/linger — uma queda deste socket não tem efeito colateral visível a outros usuários");

  // Frontend: uma única conexão de sessão (não por sala), reconectando com
  // backoff e resincronizando cada fatia por REST — nunca setInterval de novo.
  assert.match(workspace, /ws\/workspace\?ticket=/);
  assert.match(workspace, /computeBackoffDelayMs\(reconnectAttempt, \{ baseMs: 1000, capMs: 8000 \}\)/);
  assert.match(workspace, /workspaceEventHandlersRef\.current\.resyncAll/);
  assert.match(workspace, /WORKSPACE_SOCKET_OPEN_TIMEOUT_MS = 10_000/);
  assert.match(workspace, /WORKSPACE_HEARTBEAT_MS = 15_000/);
  assert.match(workspace, /WORKSPACE_STALE_AFTER_MS = 45_000/);
  assert.match(workspace, /window\.addEventListener\("online", handleOnline\)/);
  assert.match(workspaceRealtime, /BuildMessage\("heartbeat_ack", null\)/);
  assert.doesNotMatch(workspace, /window\.setInterval\(refreshCall, 1000\)/);
  assert.doesNotMatch(workspace, /window\.setInterval\(refresh, 3000\)/);

  // Presença de voz global (sidebar, fora da sala ativa) migrou do poll de
  // GET /api/voice/presence a cada 3s para um evento agregado — nasce em
  // VoiceSignalingRegistry (só em transições que a sidebar mostra, não a
  // cada amostra de 80ms) e chega como "voice_roster_changed" via
  // VoiceRosterBridge (consumidor único, entrega ORDENADA — ver
  // VoiceRosterBridgeTests.cs), não mais um Task.Run independente por evento.
  assert.match(signaling, /public event Action<VoiceRosterChange>\? RosterChanged;/);
  assert.match(signaling, /TryClaimGlobalBroadcast/);
  assert.match(program, /new VoiceRosterBridge\(/);
  assert.doesNotMatch(program, /RosterChanged \+= change =>\s*\{\s*_ = Task\.Run/, "cada evento de roster não pode mais disparar seu próprio Task.Run independente — sem ordem entre eles");
  assert.match(rosterBridge, /"voice_roster_changed"/);
  assert.match(rosterBridge, /Channel\.CreateUnbounded<VoiceRosterChange>/);
  assert.match(rosterBridge, /sessionId = presence\.SessionId/);
  assert.match(workspace, /function applyVoiceRosterChange\(payload: unknown\)/);
  assert.match(workspace, /data\.kind === "left"\) removeRealtimePresence/);

  // Chamada privada, amizades/DMs, membros de servidor e menções: eventos
  // "algo mudou" genéricos — o front decide o refetch certo (ver dispatch acima).
  assert.match(program, /"call_changed"/);
  assert.match(program, /"social_changed"/);
  assert.match(program, /"mention_changed"/);
  assert.match(program, /ExpireRingingCallIfStaleAsync/);
  assert.match(direct, /public async Task<PrivateCall\?> ExpireRingingCallIfStaleAsync/);
  assert.match(social, /public async Task<Guid\?> RespondFriendRequestAsync/);
  assert.match(notifications, /public async Task<IReadOnlyList<Guid>> CreateChannelMentionsAsync/);
});

test("mantém popups e modais acima do conteúdo sem cortar a sidebar", async () => {
  // A ordem de camadas migrou de custom properties CSS (--layer-*) para
  // classes Tailwind arbitrárias (z-[N]) direto no JSX — ver "Popovers
  // ancorados" em design-system.md: 400 (picker/menção), 600 (popover),
  // 700 (notificações), 1000 (modal, via app/ui/dialog.tsx) e 1200 (toast,
  // via app/ui/toast.tsx). Não existe mais um tier separado de "modal
  // urgente": a ligação recebida reaproveita o mesmo <Dialog> (z-[1000]) dos
  // demais modais, em vez de uma camada 1100 própria.
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  const dialog = await readFile(new URL("frontend/app/ui/dialog.tsx", root), "utf8");
  const toast = await readFile(new URL("frontend/app/ui/toast.tsx", root), "utf8");

  assert.match(room, /media-picker absolute bottom-full right-2\.5 z-\[400\]/);
  assert.match(room, /mention-suggestions absolute inset-x-2\.5 bottom-full z-\[400\]/);
  assert.match(workspace, /server-menu-panel absolute inset-x-2 top-full z-\[600\]/);
  assert.match(workspace, /own-profile-popover absolute bottom-full left-0 z-\[600\]/);
  assert.match(workspace, /notification-panel fixed inset-x-2 top-\[57px\] z-\[700\]/);
  assert.match(dialog, /fixed inset-0 z-\[1000\] flex items-center justify-center/);
  assert.match(workspace, /privateCall\?\.status === "ringing" && privateCall\.calleeId === user\.id && <Dialog open/);
  assert.match(toast, /pointer-events-none fixed inset-x-0 top-3 z-\[1200\]/);
});

test("usa um único cabeçalho de sala com ícone contextual", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");

  assert.match(room, /\{channel\.kind === "text" \? <RiHashtag className="h-5 w-5" \/> : <RiVolumeUpFill className="h-5 w-5" \/>\}/);
  // o rótulo mono "CHAT"/"P2P · …" saiu do cabeçalho: estado da malha e supressão vivem no popover de estatísticas da conexão
  assert.doesNotMatch(room, /activeVoiceChannelId \? \(micMuted \? "VOZ · MUDO" : `P2P/);
  assert.doesNotMatch(room, /<div className="window-title"><span>\{channel\.kind === "text"/);
  assert.match(room, /<h1 className="truncate text-base font-medium leading-5 text-stone-900 dark:text-stone-50">\{channel\.name\}<\/h1>/);
});

test("separa entrada na voz da abertura do chat da sala", async () => {
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  const enterVoice = workspace.slice(workspace.indexOf("async function enterVoice"), workspace.indexOf("async function connectPrivateVoice"));

  assert.match(enterVoice, /activeVoiceChannelId === target\.id[\s\S]*?selectVoiceChat\(target\);[\s\S]*?return true;[\s\S]*?primeUiSounds\(\)/);
  // O botão de abrir o chat da sala de voz é uma ação neutra escondida até o
  // hover do item (CHANNEL_ACTION_CLASS, group-hover:grid) — não há mais uma classe
  // ".channel-chat" dedicada nem um seletor CSS próprio em globals.css.
  assert.match(workspace, /<button type="button" className=\{CHANNEL_ACTION_CLASS\} onClick=\{\(\) => selectVoiceChat\(item\)\}/);
  assert.match(workspace, /aria-label=\{`Abrir chat da sala \$\{item\.name\}`\}/);
});

test("permite redimensionar a lista de canais sem acender a remoção ao passar pela sala", async () => {
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  const css = await readFile(new URL("frontend/app/globals.css", root), "utf8");

  // geometria de referência do layout de comunidade: 220–400, sempre por clamp ao restaurar e ao arrastar
  assert.match(workspace, /CHANNEL_LIST_MIN_WIDTH = 220/);
  assert.match(workspace, /CHANNEL_LIST_MAX_WIDTH = 400/);
  // arrastar prende no próprio handler; a largura salva é presa por readChannelListWidth (tests/local-preferences.test.mjs)
  assert.match(workspace, /const next = Math\.min\(CHANNEL_LIST_MAX_WIDTH, Math\.max\(CHANNEL_LIST_MIN_WIDTH, startWidth \+ /);
  assert.match(workspace, /useState\(\(\) => readChannelListWidth\(CHANNEL_LIST_WIDTH_KEY, CHANNEL_LIST_MIN_WIDTH, CHANNEL_LIST_MAX_WIDTH, CHANNEL_LIST_DEFAULT_WIDTH\)\)/);
  // A largura virou estado React aplicado direto em style={{ width }} (sem
  // custom property CSS); a alça de arrastar é um elemento Tailwind
  // (cursor-col-resize) em vez de uma classe ".channel-list-resizer" própria.
  assert.match(workspace, /cursor-col-resize hover:bg-brand-200 md:block dark:hover:bg-brand-800" role="slider"/);
  assert.match(workspace, /style=\{\{ width: channelListWidth, paddingBottom: userDockInset \}\} aria-label="Canais"/);
  assert.match(workspace, /localStorage\.setItem\(CHANNEL_LIST_WIDTH_KEY/);
  assert.doesNotMatch(css, /\.channel-row:hover>\.channel-delete,/);
});

test("mantém ações de canais consistentes e mostra apenas conversas privadas abertas", async () => {
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const profileAvatar = await readFile(new URL("frontend/app/workspace-client/profile-avatar.tsx", root), "utf8");

  assert.doesNotMatch(workspace, /social\.friends\.filter\(\(friend\) => !directConversations\.some/);
  assert.match(workspace, /Abra uma conversa pela tela Amigos para ela aparecer aqui\./);
  assert.doesNotMatch(workspace, /className=\{`direct-call-button \$\{isCurrentCall \? "active" : ""\}`\}/);
  assert.match(workspace, /onStartPrivateCall=\{privateCall \? undefined : \(\) => void startPrivateCall\(direct\)\}/);
  assert.match(room, /onStartPrivateCall && <IconButton onClick=\{onStartPrivateCall\} aria-label=\{`Ligar para/);
  // Ícones de ação por canal (chat/convidar/remover) ficam escondidos até o hover
  // da linha (group-hover:grid), neutros e do mesmo tamanho; o remover só fica
  // vermelho no hover do próprio botão, sem fundo vermelho — sem CSS solto.
  assert.match(workspace, /const CHANNEL_ACTION_BASE = "hidden h-6 w-6 shrink-0 place-items-center rounded-md text-stone-500 transition-colors group-hover:grid group-focus-within:grid dark:text-stone-400";/);
  assert.match(workspace, /const CHANNEL_DELETE_ACTION_CLASS = `\$\{CHANNEL_ACTION_BASE\} hover:text-danger-600 dark:hover:text-danger-400`;/);
  assert.doesNotMatch(workspace, /CHANNEL_ACTION_BASE = "[^"]*(bg-red|text-red)/);
  assert.match(workspace, /className=\{CHANNEL_ACTION_CLASS\} onClick=\{\(\) => void copyInviteLink\(item\.id\)\}/);
  assert.equal((workspace.match(/className=\{CHANNEL_DELETE_ACTION_CLASS\} onClick=\{\(\) => requestChannelDeletion\(item\)\}/g) ?? []).length, 2);
  // O indicador de presença (bolinha) do avatar no dock de voz é o mesmo
  // PresenceRing compartilhado — posicionado via Tailwind (-bottom-0.5
  // -right-0.5), sem seletor CSS dedicado a ".voice-dock-status".
  assert.match(profileAvatar, /<i className=\{`absolute -bottom-0\.5 -right-0\.5 h-2\.5 w-2\.5 rounded-full ring-2 ring-white dark:ring-stone-900/);
});

test("a conversa privada mostra o status real do amigo, na lista e no cabeçalho", async () => {
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const profileAvatar = await readFile(new URL("frontend/app/workspace-client/profile-avatar.tsx", root), "utf8");
  assert.match(workspace, /<PresenceRing status=\{friendPresence\(item\.otherUserId\)\}/);
  assert.match(workspace, /directPeerPresence=\{friendPresence\(direct\.otherUserId\)\}/);
  assert.match(room, /<PresenceRing status=\{directPeerPresence\}/);
  // a bolinha do cabeçalho era verde fixa, mesmo com o amigo offline
  assert.doesNotMatch(room, /<i className="h-2\.5 w-2\.5 shrink-0 rounded-full bg-brand-500" \/>/);
  assert.match(profileAvatar, /invisible: "border-2 border-stone-400/);
});

test("configurações pessoais e do servidor são camadas da mesma casca (SettingsShell)", async () => {
  // Desde 2026-10-26 as configurações pessoais saíram do Dialog de 680 com nav
  // de duas abas: são a SettingsLayer (barra lateral + conteúdo) e o perfil é
  // editado no ProfileEditor (ver o teste da geometria logo abaixo). Desde
  // 2026-10-28 as configurações do servidor também deixaram o Dialog largo:
  // ServerSettingsLayer usa a mesma SettingsShell, com "Perfil do servidor".
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  const layer = await readFile(new URL("frontend/app/workspace-client/settings-layer.tsx", root), "utf8");
  // os campos e a prévia moraram para server-profile-form.tsx (os mesmos da criação do servidor)
  const serverLayer = await readFile(new URL("frontend/app/workspace-client/server-settings-layer.tsx", root), "utf8") + await readFile(new URL("frontend/app/workspace-client/server-profile-form.tsx", root), "utf8");
  const editor = await readFile(new URL("frontend/app/workspace-client/profile-editor.tsx", root), "utf8");

  assert.match(workspace, /<SettingsLayer open=\{settingsOpen && Boolean\(settingsDraft\)\} user=\{profileUser\} section=\{settingsSection\} onSectionChange=\{setSettingsSection\} onEditProfile=\{openProfileEditor\} onLogout=\{onLogout\} mobileStartsOnMenu=\{settingsMobileMenu\} onClose=\{closeSettingsModal\}>/);
  assert.doesNotMatch(workspace, /title="Configurações pessoais" size="lg"/);
  // "Perfil" saiu do menu: o "Editar perfil" do cabeçalho já leva ao editor
  assert.doesNotMatch(layer, /id: "profile"|label: "Perfil"/);
  assert.match(layer, /export type SettingsSection = "account" \| "privacy" \| "appearance" \| "accessibility" \| "chat" \| "notifications" \| "voice" \| "keybinds" \| "advanced";/);
  assert.doesNotMatch(workspace, /settingsSection === "profile"|openSettings\("profile"\)/);
  assert.match(layer, /export function SettingsShell<T extends string>\(/);
  assert.match(layer, /const groups: SettingsShellGroup<SettingsSection>\[\] = \[\.\.\.SETTINGS_GROUPS, /);
  assert.match(layer, /return <SettingsShell open=\{open\} ariaLabel="Configurações pessoais" sidebarHeader=\{header\} groups=\{groups\}/);
  // servidor: camada, não mais Dialog com rodapé "Salvar perfil"
  assert.doesNotMatch(workspace, /title="Configurações do servidor" size="lg"|form="server-profile-form"|Salvar perfil/);
  assert.match(workspace, /<ServerSettingsLayer open=\{serverSettingsOpen\} suspended=\{Boolean\(imageCrop\)\} server=\{server\} draft=\{serverDraft\} dirty=\{serverDraftDirty\(serverDraft, server\)\}/);
  assert.match(serverLayer, /<SettingsShell open=\{open\} suspended=\{suspended\} ariaLabel="Configurações do servidor"[\s\S]*?title=\{section === "roles" \? "Cargos" : "Perfil do servidor"\} footer=\{footer\} onClose=\{requestClose\}>/);
  assert.match(serverLayer, /label: server\.name, items: \[\{ id: "profile", label: "Perfil do servidor"/);
  assert.match(serverLayer, /label: "Excluir servidor"[^}]*danger: true, action: onDelete/);
  assert.match(workspace, /onDelete=\{server\.ownerId === user\.id \? requestServerDeletionFromSettings : undefined\}/);
  assert.match(workspace, /setDeleteTarget\(\{ kind: "server", id: server\.id, name: server\.name \}\); \}/);
  // campos e prévia em duas colunas a partir de lg; ícone/banner pelo mesmo recorte de imagem
  assert.match(serverLayer, /grid gap-8 pb-16 lg:grid-cols-\[minmax\(0,1fr\)_300px\]/);
  assert.match(serverLayer, /Recomendado: imagem quadrada de pelo menos 512x512\./);
  assert.match(serverLayer, /"Enviando…" : draft\.iconUrl \? "Alterar ícone" : "Escolher ícone"/);
  assert.match(serverLayer, />Remover ícone<\/button>/);
  assert.match(serverLayer, /"Enviando…" : draft\.bannerUrl \? "Alterar banner" : "Escolher banner"/);
  assert.match(serverLayer, />Remover banner<\/button>/);
  assert.match(serverLayer, /<TextArea id=\{`\$\{idPrefix\}-description`\} value=\{draft\.description\} maxLength=\{280\} rows=\{3\}/);
  assert.match(serverLayer, /<ServerProfileFields idPrefix="server-settings"/);
  assert.match(serverLayer, /\{draft\.description\.length\}\/280/);
  assert.match(serverLayer, /server-settings-preview [^"]*lg:sticky lg:top-0/);
  assert.match(serverLayer, /<h2 className=\{SETTINGS_FIELD_LABEL\}>Prévia<\/h2>/);
  assert.match(serverLayer, /className="h-\[120px\] bg-cover bg-center" style=\{\{ backgroundColor: draft\.accentColor/);
  assert.match(workspace, /onPickAsset=\{prepareProfileAsset\} onSave=\{\(\) => void saveServerProfile\(\)\}/);
  // salvar sem botões de rodapé: barra de alterações não salvas presa à coluna de conteúdo; fechar com rascunho só treme
  assert.match(serverLayer, /const footer = dirty \? <UnsavedChangesBar key=\{shakeKey\} shakeKey=\{shakeKey\}[^>]*contained/);
  assert.match(editor, /Cuidado — você tem alterações não salvas!/);
  assert.match(editor, /\$\{contained \? "absolute" : "fixed lg:absolute"\}/);
  assert.match(serverLayer, /function requestClose\(\) \{ if \(dirty \|\| saving\) setShakeKey\(\(current\) => current \+ 1\); else onClose\(\); \}/);
  assert.match(serverLayer, /useEscapeClose\(open && !suspended, requestClose\);/);
  assert.doesNotMatch(workspace, /useEscapeClose\(serverSettingsOpen/);
  // salvar mantém a camada aberta e refaz o rascunho a partir da resposta
  assert.match(workspace, /async function saveServerProfile\(\) \{[\s\S]*?setServerDraft\(serverDraftFrom\(\{ \.\.\.server, \.\.\.result\.server \}\)\);\s*\}/);
  assert.doesNotMatch(workspace, /setServerSettingsOpen\(false\); setServerDraft\(null\);\s*\} catch/);
  // o recorte de imagem abre POR CIMA da camada (mesmo z-[1000], renderizado depois dela)
  assert.ok(workspace.indexOf("<ServerSettingsLayer ") < workspace.indexOf("<ImageCropDialog "));
});

test("camada de configurações e editor de perfil seguem a régua medida (2026-10-26)", async () => {
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  const layer = await readFile(new URL("frontend/app/workspace-client/settings-layer.tsx", root), "utf8");
  const editor = await readFile(new URL("frontend/app/workspace-client/profile-editor.tsx", root), "utf8");
  const card = await readFile(new URL("frontend/app/workspace-client/profile-card.tsx", root), "utf8");
  const overlay = await readFile(new URL("frontend/app/overlay-utils.ts", root), "utf8");
  const css = await readFile(new URL("frontend/app/globals.css", root), "utf8");

  // camada (refeita em 2026-11-10): quase tela cheia, até 1400x960 com respiro que cresce com a tela, raio 12, borda 1,
  // fundo escurecido separado (esmaece) e cartão que cresce de 98%; tela cheia abaixo de sm
  assert.match(layer, /className="settings-overlay fixed inset-0 z-\[1000\] flex items-center justify-center sm:px-6 sm:py-4 lg:px-16 lg:py-6" role="dialog" aria-modal="true" aria-label=\{ariaLabel\}/);
  assert.match(layer, /animate-settings-backdrop-in pointer-events-none absolute inset-0 bg-stone-950\/70/);
  assert.match(layer, /settings-layer animate-settings-layer-in relative flex h-full w-full [^"]*sm:h-\[min\(960px,100%\)\] sm:max-w-\[1400px\] sm:rounded-2xl sm:border /);
  assert.match(css, /@keyframes settings-layer-in \{\s*from \{ opacity: 0; transform: scale\(\.97\); \}/);
  assert.match(css, /\.animate-settings-layer-in, \.animate-settings-backdrop-in \{ animation: none; \}/);
  // barra lateral de 252–300 (24% da largura), padding 16 12 0, cabeçalho com avatar + "Editar perfil", busca de 36 e grupos
  assert.match(layer, /settings-sidebar w-full shrink-0 flex-col [^"]*bg-stone-100 px-3 pt-4 sm:flex sm:w-\[clamp\(252px,24vw,300px\)\] sm:border-r/);
  assert.match(layer, /<\/PresenceRing>[\s\S]*?font-semibold[\s\S]*?onClick=\{onEditProfile\}>Editar perfil <RiPencilFill/);
  assert.match(layer, /relative mt-3 mb-2\.5 h-9 shrink-0[\s\S]*?aria-label="Buscar nas configurações"/);
  assert.match(layer, /fold\(`\$\{item\.label\} \$\{item\.keywords\}`\)\.includes\(needle\)/);
  assert.match(layer, /label: "Configurações de usuário", items: \[\r?\n\s*\{ id: "account", label: "Conta e segurança"[\s\S]*?\{ id: "privacy", label: "Privacidade"/);
  assert.match(layer, /label: "Configurações do aplicativo", items: \[\r?\n\s*\{ id: "appearance", label: "Aparência"[\s\S]*?\{ id: "voice", label: "Voz e vídeo"[\s\S]*?\{ id: "advanced", label: "Avançado"/);
  // itens de 34 com texto 13/18 peso 500 e ícone 20; títulos de grupo 11/16 em caixa alta; "Sair" em vermelho no fim
  assert.match(layer, /flex min-h-\[34px\] w-full items-center gap-2 rounded-lg border border-transparent px-2\.5 py-\[5px\] text-left text-\[13px\]\/\[18px\] font-medium/);
  assert.match(layer, /text-xs\/4 font-semibold text-stone-500 dark:text-stone-400">\{group\.label\}<\/h2>/);
  assert.match(layer, /label: "Sair", icon: RiLogoutBoxRFill, [^}]*danger: true, action: onLogout/);
  // conteúdo: cabeçalho fixo de 60 com título 18/24 peso 600 e divisor, fechar 34 com a dica Esc, corpo de até 800/880
  assert.match(layer, /<header className="flex h-\[60px\] shrink-0 items-center gap-2 border-b [^"]*">[\s\S]*?<h1 id=\{titleId\} className="min-w-0 flex-1 truncate text-lg\/6 font-semibold">\{title\}<\/h1>/);
  assert.match(layer, />Esc<\/kbd>[\s\S]*?h-\[34px\] w-\[34px\][^"]*" onClick=\{onClose\} aria-label="Fechar configurações"/);
  assert.match(layer, /title=\{SETTINGS_LABELS\[section\]\} mobileStartsOnMenu=\{mobileStartsOnMenu\} onClose=\{onClose\}>/);
  assert.match(layer, /<div className="mx-auto grid w-full max-w-\[800px\] gap-0 px-4 pb-8 pt-5 md:px-8 lg:max-w-\[880px\] lg:px-12">\{children\}<\/div>/);
  assert.match(layer, /export const SETTINGS_FIELD_LABEL = "text-\[15px\]\/5 font-medium/);
  // seções separadas por divisor com título 18 peso 600
  assert.match(layer, /settings-section grid gap-4 border-t border-stone-200 py-6 first:border-t-0 first:pt-0 dark:border-stone-700/);
  // "Sair de todos os dispositivos" mora em Conta e segurança; o tema (Claro/Escuro/Sistema) em Aparência (sem tirar o botão dos cabeçalhos)
  assert.match(workspace, /settingsSection === "account" && <>[\s\S]*?Sair de todos os dispositivos/);
  assert.match(workspace, /settingsSection === "appearance" && <AppearanceSettings themeChoice=\{themeChoice\} onThemeChange=\{changeTheme\} \/>/);
  assert.match(await readFile(new URL("frontend/app/workspace-client/app-settings-sections.tsx", root), "utf8"), /role="radiogroup" aria-label="Tema"[\s\S]*?onClick=\{\(\) => onThemeChange\(option\.value\)\}/);
  assert.match(workspace, /<IconButton size="sm" onClick=\{toggleTheme\}/);

  // editor: camada de 1202x800, raio 16, coluna de controles de 242
  assert.match(editor, /profile-editor relative flex h-full w-full [^"]*sm:h-\[min\(800px,100%\)\] sm:max-w-\[1202px\] sm:rounded-2xl/);
  assert.match(editor, /profile-editor-controls [^`]*\$\{collapsed \? "lg:w-14" : "lg:w-\[242px\]"\}/);
  assert.match(editor, /<h2 id="profile-editor-title" className=\{`min-w-0 flex-1 truncate text-base\/5 font-semibold/);
  assert.match(editor, /const SECTION_TITLE = "text-sm\/\[18px\] font-medium/);
  assert.match(editor, /grid content-start gap-6 px-4 /);
  // blocos de avatar e banner de 100x100, raio 8, gap 8, "+" de 32 quando vazios, remoção quando há imagem
  assert.match(editor, /const ASSET_BLOCK = "relative grid h-\[100px\] w-\[100px\] cursor-pointer place-items-center overflow-hidden rounded-lg /);
  assert.match(editor, /<div className="flex gap-2">\{assetBlock\("avatar", "Avatar"\)\}\{assetBlock\("banner", "Banner"\)\}<\/div>/);
  assert.match(editor, /<RiAddLine className="h-8 w-8" aria-hidden="true" \/>/);
  assert.match(editor, /onClick=\{\(\) => onRemoveAsset\(kind\)\} aria-label=\{`Remover \$\{label\.toLowerCase\(\)\}`\}/);
  // campo de cor de 208x40, raio 8, que abre o seletor nativo ao clicar
  assert.match(editor, /relative flex h-10 w-\[208px\] items-center gap-2\.5 rounded-lg border/);
  assert.match(editor, /<input id="profile-accent-color" type="color" className="absolute inset-0 h-full w-full cursor-pointer opacity-0"/);
  // prévia ao vivo: área com padding 48 32 0 48, cartão de 400 com raio 16 em cima — o MESMO ProfileCard do popover
  assert.match(editor, /lg:pb-0 lg:pl-12 lg:pr-8 lg:pt-12/);
  assert.match(editor, /w-full max-w-\[400px\] [^"]*rounded-t-2xl [^"]*lg:w-\[400px\]/);
  assert.match(editor, /<ProfileCard profile=\{preview\} size="preview" editing=\{/);
  // o cartão ganha a seção "Cargos" quando a pessoa é membro do servidor aberto
  assert.match(workspace, /profile-card-popover [^>]*>[\s\S]*?<ProfileCard profile=\{profileView\} extra=\{serverMember && <div className="grid gap-3"><MemberRolesSection /);
  assert.match(card, /preview: \{ banner: "h-\[140px\] rounded-t-2xl", avatarBox: "left-\[32px\] top-\[80px\]", avatar: "4xl", avatarRing: "ring-\[9px\]"[^}]*name: "text-2xl\/8 font-semibold", handle: "text-sm\/\[18px\]" \}/);
  assert.match(card, /aria-label="Nome de exibição \(editar na prévia\)"/);
  assert.match(card, /aria-label="Sobre você \(editar na prévia\)"/);
  assert.match(card, /<h3 className=\{SECTION_LABEL\}>Membro desde<\/h3>/);
  assert.match(card, /const SECTION_LABEL = "text-xs\/4 font-medium/);
  assert.match(editor, /<Button size="sm" variant="primary" className="flex-1" disabled title="Prévia — é assim que os outros veem">/);

  // alterações não salvas: barra flutuante (raio 8, sombra, padding 10 16) que substitui o salvar e treme ao tentar fechar
  assert.match(editor, /unsaved-changes-bar [^`]*rounded-lg border px-4 py-2\.5 shadow-2xl/);
  assert.match(editor, /Cuidado — você tem alterações não salvas!/);
  assert.match(editor, />Redefinir<\/button>/);
  assert.match(editor, /<Button size="sm" variant="primary" onClick=\{onSave\}[^>]*>\{saving \? "Salvando…" : "Salvar alterações"\}<\/Button>/);
  assert.match(editor, /function requestClose\(\) \{ if \(dirty \|\| saving\) setShakeKey\(\(current\) => current \+ 1\); else onClose\(\); \}/);
  assert.match(editor, /\{dirty && <UnsavedChangesBar key=\{shakeKey\}/);
  assert.match(css, /@keyframes unsaved-shake/);
  assert.match(workspace, /const profileDirty = profileDraftDirty\(profileDraft, profileUser\);/);
  // o perfil não pega mais carona no autosave da voz
  assert.doesNotMatch(workspace, /\}, \[settingsOpen, settingsDraft, profileDraft, selectedMicrophone\]\);/);

  // acessibilidade: as duas camadas prendem o foco e tratam o Esc (o editor respeita o rascunho)
  assert.match(overlay, /export function useFocusTrap\(/);
  assert.match(layer, /useFocusTrap\(layerRef, open, suspended, onClose\);/);
  assert.match(editor, /useFocusTrap\(layerRef, open, suspended, requestClose\);/);
  assert.match(editor, /role="dialog" aria-modal="true" aria-labelledby="profile-editor-title"/);
});

test("fecha sobreposições fora do conteúdo e reinicia a busca de mídia", async () => {
  // Todo modal de verdade (votação, transmitir tela, sessão sincronizada,
  // configurações, convite, confirmação) passou a usar o <Dialog> compartilhado
  // (app/ui/dialog.tsx), que já embute dismissOnBackdrop — não é mais algo que
  // cada modal precisa repetir no próprio onPointerDown. O caso específico do
  // media-picker virar position:fixed dentro de uma chamada privada
  // (".private-workspace.has-private-call") não existe mais — não há indício
  // de layout de chamada privada distinto o bastante para precisar desse
  // ajuste hoje; o media-picker é sempre "absolute" (ver teste "mantém as
  // fontes independentes...").
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  const dialog = await readFile(new URL("frontend/app/ui/dialog.tsx", root), "utf8");

  assert.match(dialog, /onPointerDown=\{\(event: ReactPointerEvent<HTMLDivElement>\) => dismissOnBackdrop\(event, onClose\)\}/);
  for (const source of [room, workspace]) assert.ok((source.match(/<Dialog /g) ?? []).length > 0, "cada arquivo precisa usar o Dialog compartilhado para seus modais");
  assert.match(room, /function closeMediaPicker\(\)/);
  assert.match(room, /setMediaSearch\(""\)/);
  assert.match(room, /setGifQuery\(""\)/);
  assert.match(room, /setGifResults\(\[\]\)/);
  assert.match(room, /document\.addEventListener\("pointerdown", dismissFloatingPanels, true\)/);
  assert.match(workspace, /\.notification-panel, \.notification-bell/);
  assert.match(workspace, /\.own-profile-popover, \.own-profile-trigger/);
});

test("preserva a foto do perfil pessoal perfeitamente circular", async () => {
  // Não existe mais uma medida fixa (68px) dedicada só ao cabeçalho do
  // popover de perfil próprio — a circularidade vira garantia estrutural do
  // componente compartilhado ProfileAvatar (sempre rounded-full, h-*/w-*
  // iguais, overflow-hidden e <img> com object-cover), reaproveitado em
  // qualquer tamanho, inclusive no cabeçalho do popover próprio (h-12 w-12).
  const profileAvatar = await readFile(new URL("frontend/app/workspace-client/profile-avatar.tsx", root), "utf8");
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");

  // tamanho por prop (h e w iguais em cada entrada), nunca uma classe h-* somada ao padrão
  assert.match(profileAvatar, /inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold text-white \$\{PROFILE_AVATAR_SIZES\[size\]\}/);
  for (const [, height, width] of profileAvatar.matchAll(/"h-(\d+) w-(\d+) /g)) assert.equal(height, width);
  assert.match(profileAvatar, /<img className="h-full w-full object-cover" src=\{profileMediaUrl\(url\)\} alt="" \/>/);
  // o popover próprio usa o mesmo ProfileCard (avatar circular de 80) do miniperfil dos outros
  assert.match(workspace, /<ProfileCard profile=\{profileUser\} extra=/);
});

test("abre o perfil pelo autor e persiste reações de emoji e figurinha", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  const models = await readFile(new URL("backend/Contracts/Models.cs", root), "utf8");
  const database = await readFile(new URL("backend/Data/Database.cs", root), "utf8");
  const reactions = await readFile(new URL("backend/Data/Database.Reactions.cs", root), "utf8");
  const program = await backendHostSource();

  assert.match(room, /className="chat-message-author text-base font-semibold leading-\[22px\] hover:underline"/);
  assert.match(room, /onOpenProfile\?\.\(item\.userId, \{ left: box\.left/);
  assert.match(workspace, /onOpenProfile=\{\(userId, anchor\) => void openProfile\(userId, anchor\)\}/);
  assert.match(room, /message-reaction-picker/);
  assert.match(room, /toggleMessageReaction/);
  assert.match(room, /reaction\.kind === "sticker"/);
  assert.match(models, /record MessageReaction/);
  assert.match(database, /CREATE TABLE IF NOT EXISTS message_reactions/);
  assert.match(database, /CHECK \(num_nonnulls\(channel_message_id, direct_message_id\) = 1\)/);
  assert.match(reactions, /ToggleChannelMessageReactionAsync/);
  assert.match(reactions, /ToggleDirectMessageReactionAsync/);
  assert.match(program, /\/api\/channels\/\{channelId:guid\}\/messages\/\{messageId:guid\}\/reactions/);
  assert.match(program, /\/api\/direct\/\{conversationId:guid\}\/messages\/\{messageId:guid\}\/reactions/);
  assert.match(room, /message-reaction-picker fixed z-\[600\]/);
});

test("não confunde sessão expirada com senha incorreta e oferece caminho de volta ao login", async () => {
  const apiClient = await readFile(new URL("frontend/app/api-client.ts", root), "utf8");
  const account = await readFile(new URL("frontend/app/account-gate.tsx", root), "utf8");

  assert.match(apiClient, /"Sessão expirada\. Entre novamente\."/);
  assert.doesNotMatch(apiClient, /E-mail ou senha incorretos/);
  assert.match(apiClient, /export function onSessionExpired/);
  assert.match(apiClient, /export class ApiError extends Error/);
  assert.match(apiClient, /isMutation && !SESSION_EXEMPT_PATHS\.has\(path\)/);
  assert.match(account, /caught instanceof ApiError && caught\.status === 401 \? "E-mail ou senha incorretos\." /);
  assert.match(account, /onSessionExpired\(\(\) => \{/);
  assert.match(account, /"Sua sessão expirou\. Entre novamente\."/);
});

test("unifica o fechamento de modais com um botão em x e moderniza o indicador de fala e o seletor de emoji", async () => {
  // O fechamento com "x" não é mais uma classe ".modal-close" repetida por
  // modal — virou o próprio <Dialog> compartilhado (app/ui/dialog.tsx), cujo
  // header sempre renderiza um botão com RiCloseFill + aria-label="Fechar".
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  const dialog = await readFile(new URL("frontend/app/ui/dialog.tsx", root), "utf8");
  const emojiPicker = await readFile(new URL("frontend/app/complete-emoji-picker.tsx", root), "utf8");

  for (const source of [room, workspace]) assert.doesNotMatch(source, />Fechar<\/button>/);
  assert.match(dialog, /aria-label="Fechar" data-tooltip="Fechar"><RiCloseFill className="h-6 w-6" \/><\/button>/);
  for (const source of [room, workspace]) assert.ok((source.match(/<Dialog /g) ?? []).length > 0, "cada arquivo precisa reaproveitar o Dialog compartilhado");

  assert.doesNotMatch(emojiPicker, /Theme\.AUTO/);
  assert.doesNotMatch(emojiPicker, /emoji-picker-react/);
  assert.match(emojiPicker, /twemoji/);

  // O indicador de fala não usa mais custom property nem pulso animado em
  // keyframes — é um anel Tailwind condicional de 3 px na cor de "disponível"
  // (brand-500/brand-400) direto no botão do avatar, sem pseudo-elemento.
  assert.doesNotMatch(workspace, /--voice-level/);
  assert.match(workspace, /memberSpeaking \? "ring-\[3px\] ring-brand-500 ring-offset-1 ring-offset-stone-100 dark:ring-brand-400 dark:ring-offset-stone-900" : ""/);

  // botão destrutivo e o selo circular de "remoção" não são mais CSS solto —
  // viraram o variant="danger" do <Button> compartilhado e um badge Tailwind
  // redondo com o ícone de lixeira, ambos com par dark: explícito.
  assert.match(workspace, /<Button variant="danger" disabled=\{deleting\} onClick=\{\(\) => void confirmDeletion\(\)\}>/);
  // Desde a régua de modal (2026-10-26) o selo de lixeira saiu: a pergunta vira
  // o título do Dialog e o botão de perigo fica à direita no rodapé, depois do Cancelar.
  assert.match(workspace, /footer=\{deleteTarget && <><Button disabled=\{deleting\} onClick=\{closeDeleteModal\}>Cancelar<\/Button><Button variant="danger" disabled=\{deleting\}/);
});

test("atualiza a fala em tempo real e mantém o destaque somente ao redor do avatar", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");

  assert.match(room, /timestamp - lastActivitySentRef\.current > 80/);
  assert.match(room, /broadcastVoiceActivity\(visibleLevel, micMutedRef\.current, outputMutedRef\.current\)/);
  assert.match(room, /function broadcastVoiceActivity\(level: number, muted: boolean, outputMuted: boolean\) \{/);
  assert.match(room, /broadcastWire\(\{ type: "voice_activity", level, muted, outputMuted \}\)/);
  assert.match(room, /data\.type === "voice_activity"/);
  assert.match(room, /onVoicePresenceUpsert\(voiceMemberFromPeer\(updated\)\)/);
  assert.match(room, /startMicrophoneMeter\(capturedStream, nextSuppressor\?\.context\)/);
  assert.match(room, /analyser\.getFloatTimeDomainData\(samples\)/);
  assert.match(room, /Math\.round\(\(decibels \+ 58\) \* 2\.5\)/);
  // microfone: RED (redundância) antes do Opus quando o navegador oferece, prioridade alta
  assert.match(room, /preferOpusAudioCodec\(peer\.getTransceivers\(\)\.find\(\(transceiver\) => transceiver\.sender === micSender\)\)/);
  assert.match(room, /transceiver\.setCodecPreferences\(orderVoiceCodecs\(capabilities\.codecs\)\);/);
  assert.match(room, /encoding\.priority = "high";\s*encoding\.networkPriority = "high";/);
  assert.match(workspace, /previousTalking === nextTalking/);
  // dentro da chamada o anel vem da detecção local do áudio (onSpeakingChange); fora dela, do nível (> 8)
  assert.equal((workspace.match(/onSpeakingChange=\{handleSpeakingChange\}/g) ?? []).length, 2);
  assert.match(workspace, /const memberSpeaking = !memberMuted && !memberOutputMuted && \(inMyCall \? speakingUserIds\.includes\(member\.userId\) : level > 8\);/);
  // a linha do membro na árvore de voz nunca ganha fundo/cor/peso de fonte
  // condicionais ao falar — é um className fixo, sem variante ".talking"; só
  // o botão do avatar (visto no teste de fechamento de modais) recebe o
  // anel Tailwind condicional, então o destaque fica contido ao avatar.
  assert.match(workspace, /<div className="flex h-8 items-center gap-2 rounded-lg px-2 text-sm" key=\{member\.userId\}/);
  assert.doesNotMatch(workspace, /\.talking/);
  assert.match(workspace, /transition-shadow duration-200 \$\{memberPlayingSound/);
  assert.match(workspace, /data-speaking=\{memberSpeaking \|\| undefined\}/);
});

test("favorita GIFs de verdade numa aba pessoal, vazia até o usuário marcar algo", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");

  assert.doesNotMatch(room, /GIF_DISCOVERY_TERMS = \[\s*"Favoritos"/);
  assert.match(room, /const GIF_DISCOVERY_TERMS = \["GIFs em alta", "Oi", "Rindo", "Amor", "Parabéns"\];/);
  assert.match(room, /const GIF_FAVORITES_KEY = "dispeak-gif-favorites";/);
  assert.match(room, /useState<GifResult\[\]>\(\(\) => \{ try \{ return JSON\.parse\(localStorage\.getItem\(GIF_FAVORITES_KEY\) \?\? "\[\]"\); \} catch \{ return \[\]; \} \}\)/);
  assert.match(room, /localStorage\.setItem\(GIF_FAVORITES_KEY, JSON\.stringify\(gifFavorites\)\)/);
  assert.match(room, /function isGifFavorite\(id: string\)/);
  assert.match(room, /function toggleGifFavorite\(gif: GifResult\)/);
  assert.match(room, /aria-label="Modo de exibição de GIFs"/);
  assert.match(room, /Nenhum favorito ainda/);
  assert.match(room, /Star/);
  assert.match(room, /isGifFavorite\(gif\.id\) \? "Remover dos favoritos" : "Adicionar aos favoritos"/);
  assert.match(room, /fill-current/);
});

test("força o contraste do campo de busca de emoji direto no elemento e lista membros do servidor", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  const picker = await readFile(new URL("frontend/app/complete-emoji-picker.tsx", root), "utf8");
  const program = await backendHostSource();
  const database = await readFile(new URL("backend/Data/Database.Communities.cs", root), "utf8");
  const models = await readFile(new URL("backend/Contracts/Models.cs", root), "utf8");

  // o hack de forçar cor/fundo do input de busca com !important direto no
  // elemento não existe mais: a 4.19.1 do emoji-picker-react já resolve o
  // contraste sozinha a partir do próprio theme prop (Theme.LIGHT/Theme.DARK,
  // lido de data-theme e atualizado por MutationObserver — ver teste acima).
  assert.doesNotMatch(picker, /!important/);
  assert.doesNotMatch(picker, /emoji-picker-react/);

  assert.doesNotMatch(room, /disabled=\{!activeVoiceChannelId\} onClick=\{\(\) => void copyInvite\(\)\}/);

  assert.match(program, /MapGet\("\/api\/servers\/\{serverId:guid\}\/members"/);
  assert.match(database, /ListServerMembersAsync/);
  assert.match(models, /record ServerMember\(/);
  assert.match(workspace, /async function openMembers\(\)/);
  assert.match(workspace, /api<\{ members: ServerMember\[\]; roles\?: ServerRole\[\] \}>\(`\/api\/servers\/\$\{server\.id\}\/members`\)/);
  // abaixo de lg é o painel sobreposto que desliza por cima do conteúdo; a partir de lg vira a coluna de membros
  // do layout de comunidade (decisão de 2026-10-26). Nos dois casos só aparece com membersOpen em modo servidores.
  assert.match(workspace, /<aside className=\{`fixed inset-y-0 right-0 z-50 flex w-72 max-w-\[85vw\] flex-col [^`]*lg:static [^`]*\$\{membersOpen && workspaceMode === "servers" \? "translate-x-0" : "translate-x-full lg:hidden"\}`\} id="server-members-panel"/);
  assert.doesNotMatch(workspace, /membersOpen && <div className="retro-modal social-modal"/);
});

test("moderniza upload de avatar/banner e move membros para a barra do canal", async () => {
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");

  // o botão de trocar avatar é um <label> com overlay de câmera que só aparece
  // no hover/focus — Tailwind puro (opacity-0 + hover:opacity-100), sem classe
  // dedicada nem regra ":hover"/": focus-within" solta em globals.css.
  // desde 2026-10-26 o avatar/banner pessoal muda nos blocos de 100x100 do editor de perfil; o ícone do servidor mantém o overlay de câmera no hover
  // desde 2026-10-28 ícone e banner do servidor mudam nas configurações do servidor (camada), por botões "Alterar ícone"/"Alterar banner" ligados ao mesmo recorte
  // os campos e a prévia moraram para server-profile-form.tsx (os mesmos da criação do servidor)
  const serverLayer = await readFile(new URL("frontend/app/workspace-client/server-settings-layer.tsx", root), "utf8") + await readFile(new URL("frontend/app/workspace-client/server-profile-form.tsx", root), "utf8");
  assert.match(serverLayer, /<Button onClick=\{\(\) => iconInputRef\.current\?\.click\(\)\} disabled=\{Boolean\(uploading\)\}>/);
  assert.match(serverLayer, /if \(file\) onPickAsset\(file, kind\); event\.currentTarget\.value = "";/);
  assert.match(workspace, /onPickAsset=\{prepareProfileAsset\}/);
  // o recorte de imagem (avatar/banner/ícone de servidor) passa pelo mesmo
  // <ImageCropDialog> de app/ui, não por um fluxo de upload cru por campo
  assert.match(workspace, /<ImageCropDialog file=\{imageCrop\.file\} kind=\{imageCropKind\} onCancel=\{\(\) => setImageCrop\(null\)\} onConfirm=\{confirmProfileAsset\}\s*\/>/);

  assert.match(workspace, /onOpenMembers=\{\(\) => void openMembers\(\)\}/);
  assert.match(workspace, /membersPanelOpen=\{membersOpen\}/);
  // membros não tem mais classe dedicada — é o IconButton compartilhado
  // (usa a prop `active`) dentro do cabeçalho da própria sala/canal de voz
  assert.ok(room.includes("{ id: \"members\", label: \"Membros do servidor\", icon: <RiGroupFill />, checked: membersPanelOpen, onSelect: onOpenMembers }"));
  assert.doesNotMatch(workspace, /className="server-switcher-actions"/);

  // votação de pausa também reaproveita o <Button> compartilhado em vez de uma classe própria
  assert.match(room, /<Button variant="primary" onClick=\{\(\) => castVote\("yes"\)\} disabled=\{Boolean\(vote\.choice\)\}>Sim, pausar<\/Button>/);
  assert.match(room, /pauseSyncPlaybackFromVote/);
  assert.match(room, /Pausar a sessão sincronizada\?/);

  // criar servidor fica na barra de servidores (onCreate); remover, no menu do servidor e na camada de configurações, só pro dono
  // criar servidor abre o modal com o perfil completo (create-server-dialog.tsx) por openCreateServer
  assert.match(workspace, /function openCreateServer\(\) \{ setServerMenuOpen\(false\); setError\(""\); setNewServerDraft\(emptyServerDraft\(\)\); setDialog\("server"\); \}/);
  assert.match(workspace, /onCreate=\{openCreateServer\}/);
  assert.match(workspace, /\{server\.ownerId === user\.id && <><span className="my-1 h-px bg-stone-200 dark:bg-stone-800" aria-hidden="true" \/><button type="button" role="menuitem"[^>]*onClick=\{\(\) => \{ setServerMenuOpen\(false\); setError\(""\); setDeleteTarget\(\{ kind: "server", id: server\.id, name: server\.name \}\); \}\}>/);
  assert.match(workspace, /onDelete=\{server\.ownerId === user\.id \? requestServerDeletionFromSettings : undefined\}/);

  // configurações do servidor só abrem para quem pode gerenciar (dono ou admin)
  assert.match(workspace, /const canManageServer = Boolean\(server && \(server\.ownerId === user\.id \|\| user\.role === "admin"\)\);/);
  assert.match(workspace, /\{canManageServer && <button type="button" role="menuitem" className=\{SERVER_MENU_ITEM\} onClick=\{\(\) => \{ setServerMenuOpen\(false\); openServerSettings\(\); \}\}>/);
});

test("mostra ações no hover e persiste edição e resposta", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const models = await readFile(new URL("backend/Contracts/Models.cs", root), "utf8");
  const database = await readFile(new URL("backend/Data/Database.cs", root), "utf8");
  const communities = await readFile(new URL("backend/Data/Database.Communities.cs", root), "utf8");
  const direct = await readFile(new URL("backend/Data/Database.Direct.cs", root), "utf8");
  const program = await backendHostSource();

  assert.match(room, /const QUICK_REACTIONS = \["❤️", "😂", "👍"\]/);
  // a barra de ações não tem mais classe própria — é um <nav> escondido por
  // padrão (hidden) que o Tailwind revela via group-hover:flex no <article>
  // "group" pai, trocando display em vez de animar opacidade.
  assert.match(room, /<nav className="absolute -top-3\.5 right-2 z-10 hidden items-center gap-0\.5 rounded-lg border border-stone-200 bg-white p-0\.5 shadow-md group-hover:flex dark:border-stone-700 dark:bg-stone-800" aria-label=\{`Ações da mensagem de \$\{item\.displayName\}`\}>/);
  assert.match(room, /<article id=\{`message-\$\{item\.id\}`\} className=\{`group relative /);
  assert.match(room, /startReply\(item\)/);
  assert.match(room, /startEditing\(item\)/);
  // marcador de edição e referência de resposta também perderam a classe
  // dedicada — viram <small>/<button> com Tailwind inline
  assert.match(room, /\{item\.editedAt && <small data-tooltip=\{new Date\(item\.editedAt\)\.toLocaleString\("pt-BR"\)\}>\(editada\)<\/small>\}/);
  assert.match(room, /\{item\.replyTo && <button type="button" className="relative mb-1 ml-1 flex max-w-\[calc\(100%-0\.25rem\)\] items-center gap-1\.5 overflow-hidden py-0\.5 pl-6 text-left text-xs text-stone-500/);
  assert.match(room, /replyToMessageId: replyingTo\?\.id \?\? null/);
  assert.match(models, /record EditMessageRequest/);
  assert.match(models, /record MessageReply/);
  assert.match(database, /reply_to_message_id uuid NULL REFERENCES channel_messages/);
  assert.match(database, /reply_to_message_id uuid NULL REFERENCES direct_messages/);
  assert.match(communities, /EditMessageAsync/);
  assert.match(direct, /EditDirectMessageAsync/);
  assert.match(program, /MapPatch\("\/api\/channels\/\{channelId:guid\}\/messages\/\{messageId:guid\}"/);
  assert.match(program, /MapPatch\("\/api\/direct\/\{conversationId:guid\}\/messages\/\{messageId:guid\}"/);
});

test("oferece emojis completos, digitação efêmera, áudio compacto e perfis ancorados", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  const program = await backendHostSource();
  const r2 = await readFile(new URL("backend/Integrations/CloudflareR2Service.cs", root), "utf8");
  const pkg = JSON.parse(await readFile(new URL("frontend/package.json", root), "utf8"));

  // seletor próprio com Twemoji: dados pt-BR do emojibase, sem emoji-picker-react
  assert.equal(pkg.dependencies["emoji-picker-react"], undefined);
  assert.equal(pkg.dependencies["emojibase-data"], "18.0.0");
  assert.equal(pkg.dependencies["@twemoji/api"], "17.0.3");
  assert.match(room, /lazy\(\(\) => import\("\.\/complete-emoji-picker"\)\)/);
  assert.match(room, /audioBitsPerSecond: 24_000/);
  assert.match(room, /mediaKind: "audio"/);
  assert.match(room, /typingEndpoint/);
  assert.match(program, /api\/channels\/\{channelId:guid\}\/typing/);
  assert.match(program, /api\/direct\/\{conversationId:guid\}\/typing/);
  assert.match(r2, /"webm", "audio\/webm"/);
  assert.match(workspace, /profile-card-popover/);
  // o toggle de tema não tem mais classe própria — é o IconButton compartilhado
  assert.match(workspace, /<IconButton size="sm" onClick=\{toggleTheme\} aria-label=\{isDark \? "Usar tema claro" : "Usar tema escuro"\}/);
  // o título do servidor virou o gatilho do menu do servidor; "Configurações do servidor" só aparece para quem gerencia
  assert.match(workspace, /\{canManageServer && <button type="button" role="menuitem" className=\{SERVER_MENU_ITEM\} onClick=\{\(\) => \{ setServerMenuOpen\(false\); openServerSettings\(\); \}\}>/);
});

test("isola o seletor de emojis dos controles globais e evita popover cortado", async () => {
  const picker = await readFile(new URL("frontend/app/complete-emoji-picker.tsx", root), "utf8");
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const css = await readFile(new URL("frontend/app/globals.css", root), "utf8");

  assert.match(picker, /height = "100%"/);
  // a largura/altura máximas ainda são calculadas em JS para nunca deixar o
  // popover de reação ser cortado pela borda da viewport — só o cálculo de
  // posição (left/top), já que a largura/altura visual hoje são Tailwind
  // fixo (w-72/h-72), não mais um CSS min() dinâmico.
  assert.match(room, /const width = Math\.min\(360, window\.innerWidth - 20\)/);
  assert.match(room, /const estimatedHeight = Math\.min\(390, window\.innerHeight - 20\)/);
  assert.match(room, /<aside className="message-reaction-picker fixed z-\[600\] animate-menu-in origin-bottom-left w-72 overflow-hidden rounded-xl border border-stone-200 bg-white shadow-2xl dark:border-stone-700 dark:bg-stone-900" role="dialog" aria-label="Escolher reação" style=\{\{ left: reactionPicker\.left, top: reactionPicker\.top \}\}>/);
  assert.match(room, /<div className="h-72"><Suspense fallback=\{<EmojiGridSkeleton \/>\}><CompleteEmojiPicker/);

  // o isolamento "seletor de emojis vs. controles globais" era necessário
  // porque o sistema retrô tinha regras soltas em elementos nativos
  // (`button`, `input`) que vazavam para dentro do EmojiPickerReact — o
  // Tailwind não tem esse problema por natureza (classes são opt-in por
  // elemento, nunca um seletor de tag global), então o hack `:not(...)` e
  // as variáveis `--epr-*` forçadas deixaram de ser necessários.
  assert.doesNotMatch(css, /^button[^-]|^input[^-]/m);
  assert.doesNotMatch(css, /--epr-/);
  assert.doesNotMatch(css, /\.complete-emoji-picker \.epr-category-nav \.epr-cat-btn/);
});

test("segunda passada de modernização dá profundidade, espaçamento e hierarquia real além de cantos arredondados", async () => {
  // Esta "segunda passada" era sobre o sistema retrô anterior ao Tailwind e
  // foi inteiramente substituída pela migração de 2026-09-10 (CLAUDE.md).
  // O design-system.md documenta a reposição deliberada: profundidade agora
  // vem de `border-*` nas camadas de chrome (sidebar/toolbar/composer) em vez
  // de box-shadow — shadow-* fica reservado a controles/popovers/modais (ver
  // seção "Elevação"). Verificamos aqui os equivalentes reais de cada garantia
  // original, não os seletores antigos.
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const css = await readFile(new URL("frontend/app/globals.css", root), "utf8");
  const button = await readFile(new URL("frontend/app/ui/button.tsx", root), "utf8");

  // camadas separadas por borda (sidebar/toolbar/composer), não mais sombra
  // layout de comunidade: lista de canais e caixa do compositor se separam por fundo (claro e escuro), sem sombra no desktop
  assert.match(workspace, /<div className=\{`channel-list peer fixed inset-y-0 left-0 z-40 flex [^`]*md:shadow-none/);
  assert.match(room, /<div className="flex min-h-14 items-center rounded-lg bg-stone-100 pr-\[13px\] dark:bg-stone-900\/70">/);

  // espaçamento segue a escala padrão do Tailwind (gap-2/px-2/py-1.x), tanto
  // nas salas quanto nos membros em voz — não valores de px arbitrários
  assert.match(workspace, /const CHANNEL_LINK_CLASS = "flex h-8 min-w-0 flex-1 items-center gap-1\.5 px-2 py-1 text-left text-base leading-6";/);
  assert.match(workspace, /<div className="flex h-8 items-center gap-2 rounded-lg px-2 text-sm" key=\{member\.userId\}/);

  // hierarquia tipográfica: nome do autor em destaque (semibold), timestamp claramente secundário/menor
  assert.match(room, /className="chat-message-author text-base font-semibold leading-\[22px\] hover:underline"/);
  assert.match(room, /<span className="flex items-center gap-1\.5 text-xs text-stone-400 dark:text-stone-500">\{!compactMessages && <time dateTime=\{item\.createdAt\}/);

  // estados interativos com transição e foco visível — agora centralizados:
  // um :focus-visible global em globals.css (base layer) e transition-colors
  // + focus-visible:outline-* diretamente nos componentes de app/ui/button.tsx
  assert.match(css, /:focus-visible \{\s*outline: 2px solid var\(--color-brand-500\);\s*outline-offset: 2px;\s*\}/);
  assert.match(button, /active:scale-\[0\.97\] disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500/);
  // botões com volume (preenchimento sólido + brilho no topo + sombra tingida), sem gradiente (2026-12-18)
  assert.match(button, /primary: "bg-brand-600 text-white shadow-\[inset_0_1px_0/);

  // popovers com o mesmo raio generoso dos modais (rounded-xl/rounded-2xl),
  // nunca a geração anterior de cantos quase retos
  assert.match(workspace, /notification-panel fixed inset-x-2 top-\[57px\] z-\[700\] animate-menu-in origin-top-right grid max-h-\[70svh\] gap-0 overflow-hidden rounded-xl[^"]*sm:left-auto sm:w-80/);
  assert.match(workspace, /own-profile-popover absolute bottom-full left-0 z-\[600\] animate-menu-in origin-bottom-left mb-2 w-\[min\(305px,calc\(100vw-20px\)\)\] rounded-md border-\[2\.5px\]/);
  // exceção medida: o card de perfil tem 300 e raio 8 (o banner 300x105 tem raio 8 só em cima)
  assert.match(workspace, /profile-card-popover thin-scroll fixed z-\[600\] animate-menu-in origin-top-left max-h-\[calc\(100dvh-20px\)\] w-\[min\(305px,calc\(100vw-20px\)\)\] overflow-y-auto overflow-x-hidden rounded-md border-\[2\.5px\] /);
  assert.match(room, /message-reaction-picker fixed z-\[600\] animate-menu-in origin-bottom-left w-72 overflow-hidden rounded-xl/);
});

test("busca vídeos do YouTube por dentro do Concord, com debounce e degradação graciosa sem a chave", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const program = await backendHostSource();
  const service = await readFile(new URL("backend/Integrations/YouTubeSearchService.cs", root), "utf8");
  const backendEnv = await readFile(new URL("backend/.env.example", root), "utf8");
  const worker = await readFile(new URL("frontend/worker/index.ts", root), "utf8");

  // backend: mesmo padrão do GiphyGifService — chave via configuration, IsConfigured, degrada com 503
  assert.match(service, /configuration\["YOUTUBE_API_KEY"\]/);
  assert.match(service, /public bool IsConfigured/);
  assert.match(program, /MapGet\("\/api\/youtube\/search"/);
  assert.match(program, /if \(!youtube\.IsConfigured\) return Results\.Json\(new \{ message = "Busca de vídeos do YouTube ainda não configurada no backend\." \}, statusCode: StatusCodes\.Status503ServiceUnavailable\);/);
  assert.match(program, /\}\)\.RequireRateLimiting\("media-search"\);\s*\n\s*app\.MapPost\("\/api\/media\/upload"/);
  assert.match(backendEnv, /YOUTUBE_API_KEY=/);

  // busca nunca chama o Google direto do navegador — só o próprio backend
  assert.doesNotMatch(room, /googleapis\.com/);
  assert.doesNotMatch(worker, /googleapis\.com/);

  // frontend: debounce, resultado clicável reaproveita startYoutubeSync com o videoId já pronto
  assert.match(room, /const timeout = window\.setTimeout\(async \(\) => \{\s*setYoutubeSearching\(true\)/);
  assert.match(room, /}, 400\);\s*return \(\) => \{ window\.clearTimeout\(timeout\); controller\.abort\(\); \};\s*\}, \[syncModal, syncSourceTab, youtubeQuery\]\);/);
  assert.match(room, /api<\{ results: YouTubeVideo\[\] \}>\(`\/api\/youtube\/search\?q=\$\{encodeURIComponent\(query\)\}`/);
  assert.match(room, /onClick=\{\(\) => startYoutubeSync\(`https:\/\/www\.youtube\.com\/watch\?v=\$\{video\.videoId\}`\)\}/);
  assert.match(room, /id="sync-url"/, "colar link direto continua funcionando junto da busca");

  // lista de resultados e cada resultado clicável não têm mais classe
  // dedicada — são um grid Tailwind com botões-cartão (thumbnail + título)
  assert.match(room, /\{youtubeResults\.length > 0 && <div className="grid gap-1\.5">\{youtubeResults\.map\(\(video\) => <button type="button" className="flex items-center gap-2\.5 rounded-lg p-1\.5 text-left hover:bg-stone-100 dark:hover:bg-white\/5" key=\{video\.videoId\}/);
});

test("catálogo FilmesJr usa credenciais somente no backend e convive com URL direta", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const catalog = await readFile(new URL("frontend/app/room-client/catalog.tsx", root), "utf8");
  const program = await backendHostSource();
  const service = await readFile(new URL("backend/Integrations/FilmesJrCatalogService.cs", root), "utf8");
  const backendEnv = await readFile(new URL("backend/.env.example", root), "utf8");

  assert.match(service, /configuration\["FILMESJR_API_URL"\]/);
  assert.match(service, /configuration\["FILMESJR_EMAIL"\]/);
  assert.match(service, /configuration\["FILMESJR_PASSWORD"\]/);
  assert.match(service, /AuthenticationHeaderValue\("Bearer", _accessToken\)/);
  assert.match(program, /MapGet\("\/api\/filmesjr\/search"/);
  assert.match(program, /MapGet\("\/api\/filmesjr\/featured"/);
  assert.match(program, /MapGet\("\/api\/filmesjr\/titles\/\{id\}"/);
  assert.match(backendEnv, /FILMESJR_API_URL=/);
  assert.match(backendEnv, /FILMESJR_EMAIL=/);
  assert.match(backendEnv, /FILMESJR_PASSWORD=/);

  assert.match(room, /api<\{ results: FilmesJrTitle\[\] \}>\(`\/api\/filmesjr\/search/);
  assert.match(room, /api<\{ results: FilmesJrTitle\[\] \}>\("\/api\/filmesjr\/featured"/);
  assert.match(room, /api<\{ title: FilmesJrTitle \}>\(`\/api\/filmesjr\/titles\//);
  // fim do episódio grava o progresso como assistido e segue para o próximo (catalog-progress.ts)
  assert.match(room, /onEnded=\{handleSyncEnded\}/);
  assert.match(room, /function handleSyncEnded\(\) \{\s*saveCatalogProgress\("ended"\);\s*playNextFilmesJrEpisode\(\);/);
  // "continuar de onde parou": episódio e minuto por sala no backend — metadado, nunca a mídia
  assert.match(program, /MapGet\("\/api\/filmesjr\/rooms\/\{roomId:guid\}\/progress\/\{titleId\}"/);
  assert.match(program, /MapPut\("\/api\/filmesjr\/rooms\/\{roomId:guid\}\/progress\/\{titleId\}"/);
  assert.match(room, /api<\{ progress: CatalogProgress \| null \}>\(`\/api\/filmesjr\/rooms\/\$\{roomId\}\/progress\//);
  assert.match(room, /filmesJrQueueRef\.current = \{ title, playbacks: ordered, currentIndex \}/);
  assert.match(room, /Próximo episódio: \$\{next\.label\}/);
  // abas reais (role="tablist"/role="tab"), não mais uma classe dedicada
  assert.match(room, /<div className="mb-4 flex gap-1\.5" role="tablist" aria-label="Fonte da sessão sincronizada">/, "fontes alternativas devem ocupar abas em vez de blocos empilhados");
  assert.match(room, /catalogEpisodeName\(playback, index\)/, "episódios devem receber nomes legíveis");
  assert.match(catalog, /function CatalogArtwork/, "capas devem trocar automaticamente para uma fonte alternativa");
  assert.match(catalog, /src=\{displayedMediaUrl\(source\)\}/, "imagens externas do catálogo devem passar pelo proxy autenticado");
  // "now playing" não tem classe própria — é o bloco com o rótulo da sessão
  // sincronizada/transmissão sobreposto ao vídeo, no canto superior do player
  // (2026-11-09) o título vive no cabeçalho do MediaController
  assert.match(room, /const playerKicker = viewingSyncSession \? "Sessão sincronizada" : playerSourceKind === "camera" \? "Webcam ao vivo" : "Transmissão ao vivo";/, "player deve preservar o contexto da mídia");
  assert.match(room, /const playerLabel = viewingSyncSession && syncSession \? syncSession\.mediaTitle : selectedRemoteBroadcast\?\.displayName \?\? user\.displayName;/, "player deve preservar o título da mídia");
  assert.match(room, /<MediaController variant="player" label=\{playerLabel\} kicker=\{playerKicker\}/);
  assert.match(room, /hasNextFilmesJrEpisode/, "condutor deve poder avançar sem esperar o fim do episódio");
  assert.match(room, /aria-label="Mostrar episódios"/, "player de séries deve reabrir a lista de episódios");
  // painel de episódios é um <aside> flutuante sobre o player (sem fechar a sessão), sem classe própria
  assert.match(room, /<aside className="thin-scroll flex h-full w-full max-w-sm flex-col overflow-y-auto bg-stone-900 text-stone-100" id="filmesjr-player-episodes"/, "episódios devem abrir sobre o player sem sair da sessão");
  assert.match(room, /startFilmesJrPlayback\(filmesJrQueue\.title, playback\)/, "condutor deve poder trocar o episódio pela lista do player");
  assert.match(room, /id="sync-url"/, "link direto continua disponível");
  assert.doesNotMatch(room, /FILMESJR_(?:EMAIL|PASSWORD)/, "segredo não pode entrar no bundle do navegador");

  // as CSS dedicadas abaixo (catalog-search-results, catalog-detail-hero,
  // catalog-episode-row, catalog-playbacks, player-center-play,
  // player-episode-row.current, catalog-detail-artwork) não existem mais —
  // cada superfície do catálogo e do player virou Tailwind inline. Checamos
  // o equivalente real de cada uma:
  assert.match(room, /<div className="grid grid-cols-2 gap-2 sm:grid-cols-3">\{filmesJrVisibleTitles\.map/, "grade de resultados do catálogo (equivalente a .catalog-search-results)");
  assert.match(room, /<div className="relative aspect-video overflow-hidden rounded-xl">\s*<CatalogArtwork className="h-full w-full object-cover" sources=\{\[filmesJrSelected\.backdropUrl, filmesJrSelected\.imageUrl\]\} alt="" eager \/>/, "hero com capa de fundo do detalhe (equivalente a .catalog-detail-hero + .catalog-detail-artwork)");
  assert.match(room, /<div className="grid gap-1\.5">\{filmesJrVisiblePlaybacks\.map\(\(playback, index\) => <div className="flex items-center gap-2"/, "lista de reproduções do detalhe (equivalente a .catalog-playbacks/.catalog-episode-row)");
  assert.match(room, /<button type="button" className="absolute left-1\/2 top-1\/2 z-\[5\] grid h-16 w-16 -translate-x-1\/2 -translate-y-1\/2 place-items-center rounded-full border border-white\/25 bg-black\/70 text-white backdrop-blur hover:bg-brand-600" onClick=\{\(\) => void toggleConductorPlayback\(\)\} aria-label="Reproduzir para todos"/, "botão central de play do condutor (equivalente a .player-center-play)");
  assert.match(room, /className=\{`flex items-center gap-2\.5 rounded-lg p-2 text-left \$\{current \? "bg-brand-900\/40" : "hover:bg-white\/5"\}`\}[\s\S]*?aria-current=\{current \? "true" : undefined\}/, "episódio atual destacado por classe condicional + aria-current (equivalente a .player-episode-row.current)");

  // desde a régua de modal (2026-10-26) o catálogo abre no <Dialog> compartilhado:
  // o fechar é absoluto (12/16 do canto) e ancora no próprio cartão "relative"
  // do Dialog, então o modal da sessão não precisa ancorar nada por conta própria
  const dialog = await readFile(new URL("frontend/app/ui/dialog.tsx", root), "utf8");
  assert.match(room, /createPortal\(<Dialog open onClose=\{closeSyncModal\}/, "o catálogo usa o Dialog compartilhado");
  assert.match(dialog, /<section className=\{`relative flex max-h-full w-full flex-col/, "o cartão do Dialog ancora o fechar absoluto");
});

test("supressão de ruído Padrão por padrão, lista de amigos clicável, convite a servidor via amizade e prévia de convite", async () => {
  const voiceSettings = await readFile(new URL("frontend/app/voice-settings.ts", root), "utf8");
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  const program = await backendHostSource();
  const social = await readFile(new URL("backend/Data/Database.Social.cs", root), "utf8");
  const models = await readFile(new URL("backend/Contracts/Models.cs", root), "utf8");

  // 1. supressor GTCRN (no navegador) como padrão desde a v5 (2026-10-31);
  // desde a v4 das preferências (2026-10-30) o modo Voz é o de fábrica.
  assert.match(voiceSettings, /suppressor: "gtcrn",/);
  assert.match(voiceSettings, /processingMode: "voice",/);

  // 2. lista de amigos aparece e chama startDirect (antes era código morto, sem gatilho de UI)
  // — hoje é um <ul>/<li> Tailwind puro, sem classe "friends-hub-list" dedicada
  assert.match(workspace, /<ul className="thin-scroll min-h-0 flex-1 overflow-y-auto px-5 pb-4" aria-label="Amigos">\s*\{friendsHubList\.map\(\(friend\) => <li key=\{friend\.id\}[\s\S]*?onClick=\{\(\) => void startDirect\(friend\)\}/);
  assert.match(workspace, /onClick=\{\(\) => void startDirect\(friendSearchResult\)\}/);

  // 3. convidar amigos para o servidor a partir do modal de membros, restrito a quem já é amigo
  assert.match(workspace, /Convidar amigos/);
  assert.match(workspace, /async function inviteFriendToServer\(friend: FriendSummary\)/);
  assert.match(workspace, /social\.friends\.filter\(\(friend\) => !members\.some\(\(member\) => member\.id === friend\.id\)\)/);
  assert.match(workspace, /api<\{ invite: \{ token: string \} \}>\(`\/api\/servers\/\$\{server\.id\}\/invites`, \{ method: "POST" \}\)/);
  assert.match(workspace, /api<\{ conversation: DirectConversation \}>\("\/api\/direct", \{ method: "POST", body: JSON\.stringify\(\{ userId: friend\.id \}\) \}\)/);
  assert.match(workspace, /api\(`\/api\/direct\/\$\{conversationResult\.conversation\.id\}\/messages`, \{ method: "POST", body: JSON\.stringify\(\{ body: link \}\) \}\)/);

  // 4. prévia de convite antes de entrar (backend não consome o token, frontend confirma explicitamente)
  assert.match(program, /MapGet\("\/api\/invites\/\{token\}\/preview"/);
  assert.match(social, /PreviewServerInviteAsync/);
  assert.match(social, /WHERE i\.token_hash=@hash AND i\.expires_at>now\(\)/);
  assert.match(models, /record InvitePreviewServer\(/);
  assert.match(workspace, /const \[pendingInvite, setPendingInvite\] = useState<PendingInvite \| null>\(null\)/);
  assert.match(workspace, /api<\{ server: InvitePreviewServer \}>\(`\/api\/invites\/\$\{encodeURIComponent\(invite\)\}\/preview/);
  assert.doesNotMatch(workspace, /const invite = hash\.get\("invite"\);\s*if \(invite\) \{\s*try \{\s*await api\(`\/api\/invites\/\$\{encodeURIComponent\(invite\)\}\/accept`/);
  assert.match(workspace, /function cancelPendingInvite\(\)/);
  assert.match(workspace, /async function confirmPendingInvite\(\)/);
  // a prévia de convite reaproveita o <Dialog> compartilhado — sem classe/CSS própria
  assert.match(workspace, /<Dialog open=\{Boolean\(pendingInvite\)\} onClose=\{cancelPendingInvite\} title="Convite para servidor" description=/);
});

test("tela de Amigos em largura cheia (abas, busca, ativo agora) e gate com hold time contra clique de teclado", async () => {
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  const workspaceTypes = await readFile(new URL("frontend/app/workspace-client/types.ts", root), "utf8");
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const voiceSettings = await readFile(new URL("frontend/app/voice-settings.ts", root), "utf8");

  // 1. abas da tela de Amigos: Disponível / Todos / Pendente + "Adicionar amigo" como aba de marca
  assert.match(workspace, /const \[friendsTab, setFriendsTab\] = useState<"online" \| "all" \| "pending" \| "add">\("online"\)/);
  assert.match(workspace, /role="tablist" aria-label="Filtrar amigos"/);
  assert.match(workspace, /\[\["online", "Disponível"\], \["all", "Todos"\], \["pending", "Pendente"\]\] as const\)\.map/);
  assert.match(workspace, /tab === "pending" && social\.incoming\.length > 0 && <Badge tone="danger">/);
  assert.match(workspace, /role="tab" aria-selected=\{friendsTab === "add"\}[^>]*"bg-brand-500 text-white hover:bg-brand-600"[^>]*>/);
  assert.match(workspace, />Adicionar amigo<\/button>/);
  // painel de adicionar: um passo só (busca o @nome e já manda o pedido), botão dentro do campo
  assert.match(workspace, /async function submitAddFriend\(event: FormEvent<HTMLFormElement>\)/);
  assert.match(workspace, /Enviar pedido de amizade/);
  // linhas de 62 com divisor e ações redondas de 36; pendentes com aceitar/recusar; "Iniciar chamada de voz" no menu
  assert.match(workspace, /const FRIEND_ROW_CLASS = "group mx-2\.5 flex h-\[62px\][^"]*border-t/);
  assert.match(workspace, /const FRIEND_ACTION_CLASS = "grid h-9 w-9 place-items-center rounded-full/);
  assert.match(workspace, /aria-label=\{.Aceitar \$\{request\.displayName\}.\}/);
  assert.match(workspace, /onClick=\{\(\) => void callFriend\(friend\)\}><RiPhoneFill[^>]*\/><span className="flex-1">Iniciar chamada de voz/);
  // "Disponível" reaproveita presenceStatus === "online", já que o Concord não tem conceito de offline real
  assert.match(workspace, /social\.friends\.filter\(\(friend\) => friend\.presenceStatus === "online"\)/);

  // 2. busca client-side dentro da lista já carregada, sem endpoint novo
  assert.match(workspace, /const \[friendsFilter, setFriendsFilter\] = useState\(""\)/);
  assert.match(workspace, /id="friends-filter" className="pl-9" value=\{friendsFilter\}/);
  assert.match(workspace, /const matchesFriendsFilter = \(person: \{ displayName: string; username: string \}\)/);

  // 3. lista de amigos em largura cheia com avatar, status, mensagem e menu de mais ações
  assert.match(workspace, /onClick=\{\(\) => void startDirect\(friend\)\}/);
  assert.match(workspace, /title="Enviar mensagem"/);
  // ícone de "mais ações" é RiMore2Fill (catálogo @remixicon/react em uso hoje,
  // não iconoir-react — ver nota de divergência de documentação no relatório)
  assert.match(workspace, /RiMore2Fill/);
  assert.match(workspace, /function requestFriendRemoval\(friend: FriendSummary\)/);
  assert.match(workspace, /Remover amizade/);
  // DeleteTarget foi extraído para app/workspace-client/types.ts
  assert.match(workspaceTypes, /\| \{ kind: "friend"; id: string; name: string \}/);
  assert.match(workspace, /await api<void>\(`\/api\/friends\/\$\{deleteTarget\.id\}`, \{ method: "DELETE" \}\)/);

  // 4. coluna "Ativo agora" (360) cruza voiceMembers (sala de voz) e privateCall (ligação privada); some abaixo de 1200
  assert.match(workspace, /<aside className="active-now thin-scroll hidden w-\[360px\] shrink-0 flex-col[^"]*min-\[1200px\]:flex/);
  assert.match(workspace, /Está tranquilo por enquanto…/);
  assert.match(workspace, /Ativo agora<\/h2>/);
  assert.match(workspace, /const activeFriends = useMemo\(\(\) => social\.friends\.map/);
  assert.match(workspace, /privateCall\.status === "accepted" && \(privateCall\.callerId === friend\.id \|\| privateCall\.calleeId === friend\.id\)/);

  // 5. gate de atividade de voz (2026-10-30): AudioWorklet próprio depois do
  // supressor, com hold de 180 ms abaixo de 0,7 × limiar e lookahead de 10 ms
  // pra não comer o começo da sílaba. O comportamento é testado executando o
  // processador real em tests/voice-gate-worklet.test.mjs.
  const gateWorklet = await readFile(new URL("frontend/app/room-client/voice-gate-worklet.ts", root), "utf8");
  assert.match(gateWorklet, /closeHoldMs: 180,/);
  assert.match(gateWorklet, /lookaheadMs: 10,/);
  assert.doesNotMatch(room, /STRONG_GATE_HOLD_MS|gateAnalyser|gateTimer/, "o gate de setInterval/AnalyserNode na thread principal não pode voltar");

  // 6. os cortes fixos de "clique de teclado" (1,7/3 kHz) saíram em 2026-10-28,
  // e o compressor/nivelador em 2026-10-30 (suspeitos do bombeamento/cortes).
  assert.doesNotMatch(voiceSettings, /MIC_CLICK_CUT|MIC_DEESS|MIC_PRESENCE|MIC_PROXIMITY|MIC_COMPRESSOR|MIC_LEVELER/);
  const voiceChain = await readFile(new URL("frontend/app/room-client/voice-chain.ts", root), "utf8");
  assert.doesNotMatch(voiceChain, /createDynamicsCompressor/);
  assert.match(voiceSettings, /rnnoise: "Supressor neural no seu dispositivo, em banda cheia\./);
});

test("mobile ≤760px: hambúrguer vira drawer a sidebar de canais e uma barra compacta de voz gruda acima do composer", async () => {
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const roomTypes = await readFile(new URL("frontend/app/room-client/types.ts", root), "utf8");

  // 1. hambúrguer acessível no cabeçalho — hoje é `md:hidden` (utilitário
  // responsivo do Tailwind) em vez de uma classe dedicada + media query, e o
  // cabeçalho de "Servidores/Amigos" deixou de ter uma segunda linha própria
  // no mobile: é um único <header className="... h-16 ...") sempre em uma
  // linha, com o hambúrguer e a navegação lado a lado (sem o antigo wrap de
  // 116px/order:3 — simplificação genuína da migração, não renomeação).
  assert.match(workspace, /const \[channelDrawerOpen, setChannelDrawerOpen\] = useState\(false\)/);
  // desde o layout de comunidade o hambúrguer (navigationButton) entra no cabeçalho de cada tela: amigos e sala (navigationSlot)
  assert.match(workspace, /<header className="friends-header [^"]*">\{navigationButton\}/);
  assert.match(workspace, /<RoomClient ref=\{roomRef\}[^\n]*navigationSlot=\{navigationButton\}/);
  // Bug real encontrado nesta rodada: a classe "channel-drawer-toggle" já
  // era usada pelo closest() do item 3 abaixo pra excluir o próprio botão do
  // "clique fora", mas nunca tinha sido colocada no botão de verdade — então
  // clicar nele pra FECHAR o drawer disparava os dois handlers na ordem
  // errada (o de "fora" fechava, o próprio onClick reabria por cima).
  assert.match(workspace, /const navigationButton = <button type="button" className="channel-drawer-toggle [^"]* md:hidden [^"]*" aria-expanded=\{channelDrawerOpen\} aria-controls="channel-list-drawer" aria-label=\{channelDrawerOpen \? "Fechar lista de salas" : "Abrir lista de salas"\}/);
  assert.match(workspace, /\{channelDrawerOpen \? <RiCloseFill className="h-5 w-5" \/> : <RiMenuFill className="h-5 w-5" \/>\}/);

  // 2. drawer fechado por padrão — sidebar vira off-canvas via translate-x
  // (mesmo padrão Tailwind confirmado no teste de redimensionamento acima),
  // não mais visibility/transform dedicados em CSS
  assert.match(workspace, /<div className=\{`channel-list peer fixed inset-y-0 left-0 z-40 flex [^`]*md:static [^`]*md:translate-x-0 [^`]*\$\{channelDrawerOpen \? "translate-x-0" : "-translate-x-full md:translate-x-0"\}`\} id="channel-list-drawer">/);
  assert.match(workspace, /<button type="button" className="fixed inset-0 z-30 bg-stone-950\/40 md:hidden" aria-label="Fechar painel lateral" onClick=\{\(\) => \{ setChannelDrawerOpen\(false\); setMembersOpen\(false\); \}\} \/>/);

  // 3. fecha ao selecionar sala de texto/voz ou conversa, ao clicar fora (mesmo efeito
  // já usado pelos outros popovers) e ao tocar o hambúrguer de novo
  assert.match(workspace, /function selectText\(target: Channel\) \{[\s\S]*?setChannelDrawerOpen\(false\);/);
  assert.match(workspace, /function selectVoiceChat\(target: Channel\) \{[\s\S]*?setChannelDrawerOpen\(false\);/);
  assert.match(workspace, /if \(await registerVoice\(target\.id\)\) \{[\s\S]*?setChannelDrawerOpen\(false\);/);
  assert.match(workspace, /if \(channelDrawerOpen && !target\.closest\("\.channel-list, \.channel-drawer-toggle"\)\) setChannelDrawerOpen\(false\);/);

  // 4. barra compacta de status de voz — vive dentro do RoomClient, logo acima do composer,
  // só aparece quando activeVoiceChannelId (já escopado por instância) está setado
  // os tipos de prop foram extraídos para app/room-client/types.ts
  assert.match(roomTypes, /mobileVoiceLabel\?: string;/);
  assert.match(roomTypes, /onMobileVoiceHangup\?\(\): void;/);
  assert.match(room, /\{activeVoiceChannelId && <div className="mobile-voice-status flex items-center gap-2 border-t border-stone-200 bg-brand-50 px-3 py-2 dark:border-stone-800 dark:bg-brand-950\/20">[\s\S]*?<\/div>}\s*(?:\{\/\*[^*]*\*\/\}\s*)?<form className=\{`relative shrink-0 [^`]*`\} onSubmit=\{sendMessage\}>/);

  // 5. a escala tátil/legível específica do mobile (texto maior nas mensagens,
  // player em coluna, botões de 42px) não existe mais como CSS dedicado —
  // hoje o app usa um único tamanho Tailwind (text-sm, IconButton padrão) em
  // qualquer viewport, sem reforço extra para toque; verificado que o texto
  // da mensagem e o painel de episódios não têm mais essas regras à parte.
  assert.match(room, /<p className="whitespace-pre-wrap break-words text-base leading-\[22px\] text-stone-800 dark:text-stone-100" style=\{preferences\.chatFontSize !== 16 \? \{ fontSize: preferences\.chatFontSize, lineHeight: 1\.375 \} : undefined\}>\{renderMessageBody\(item\.body, user\.username, preferences\.underlineLinks\)\}/);
  assert.doesNotMatch(room, /mobile-voice-status \{ display: none/);

  // 6. cada instância de RoomClient recebe o rótulo já resolvido (servidor/sala ou nome
  // da pessoa) e a função de desconectar certa — sem prop drilling de estado extra
  assert.match(workspace, /mobileVoiceLabel=\{activeVoiceLabel\} mobileVoiceHangupTitle="Encerrar ligação" onMobileVoiceHangup=\{\(\) => void endPrivateCall\(\)\}/);
  assert.match(workspace, /mobileVoiceLabel=\{activeVoiceLabel\} mobileVoiceHangupTitle="Desconectar" onMobileVoiceHangup=\{\(\) => void leaveVoice\(\)\}/);
});

test("chat desktop e mobile compartilham mensagens planas e uma única dock de composição", async () => {
  // Não existe mais um sistema de "bolha clássica" (.mine/.theirs) nem uma
  // segunda versão da dock de composição para mobile — há só um <article> e
  // um <form> compartilhados por qualquer viewport (sem duplicar markup/CSS
  // por breakpoint), com Tailwind resolvendo tudo inline. Verificamos abaixo
  // os equivalentes reais de cada garantia original.
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");

  // mensagem "plana": sem moldura de bolha, full-width dentro do log, cor
  // de fundo só quando menciona o usuário (nunca diferenciando "mine"/"theirs")
  assert.match(room, /<article id=\{`message-\$\{item\.id\}`\} className=\{`group relative border-l-2 py-0\.5 pl-\[70px\] pr-6 \$\{newGroup \? "mt-\[17px\]" : ""\} \$\{messageMentionsUsername\(item\.body, user\.username\) \? "border-warn-500 bg-warn-50 dark:bg-warn-950\/20" : "border-transparent hover:bg-stone-50 dark:hover:bg-stone-900\/40"\}`\} style=\{newGroup && preferences\.messageGroupSpacing !== 17 \? \{ marginTop: preferences\.messageGroupSpacing \} : undefined\}>/);

  // dock de composição única: um <form> de rodapé com borda/fundo
  // claro+escuro definidos no próprio form (não num filho ".composer-row"
  // reimplementado por viewport) e uma linha flex de controles
  assert.match(room, /<form className=\{`relative shrink-0 bg-white px-2 pb-2 dark:bg-stone-800 \$\{activeVoiceChannelId \? "pt-2" : ""\}`\} onSubmit=\{sendMessage\}>/);
  assert.match(room, /<div className="flex min-h-14 items-center rounded-lg bg-stone-100 pr-\[13px\] dark:bg-stone-900\/70"><label className="[^"]*cursor-pointer[^"]*" aria-label="Anexar imagem"/);
  assert.match(room, /<TextInput className="min-w-0 flex-1 [^"]*" ref=\{messageInputRef\} id="chat-input"/);
  assert.match(room, /<IconButton active=\{recordingAudio\} className=\{recordingAudio \? "text-danger-600" : ""\} disabled=\{mediaUploading\} onClick=\{\(\) => recordingAudio \? stopAudioRecording\(false\) : void startAudioRecording\(\)\}/);
});

test("soundboard: o botão só existe durante chamada ativa e o som é evento na malha, tocado por cada um com volume/mudo locais", async () => {
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const soundboard = await readFile(new URL("frontend/app/room-client/soundboard.ts", root), "utf8");
  const popover = await readFile(new URL("frontend/app/workspace-client/soundboard-popover.tsx", root), "utf8");
  const roomTypes = await readFile(new URL("frontend/app/room-client/types.ts", root), "utf8");

  // mesma condição que já guarda o resto do dock de voz (activeVoiceChannelId) — nunca aparece fora de uma chamada
  const voiceDock = workspace.slice(workspace.indexOf("<div className=\"voice-dock-status"), workspace.indexOf("{connectionStatsOpen && <ConnectionStatsPopover"));
  // o mesmo toggle serve o painel (origem "dock", padrão) e as barras de chamada (origem "call", room-client.tsx)
  // painel de voz (2026-12-20): o soundboard é botão da fileira, desativado fora de chamada
  // cartão de voz (2026-12-20): o soundboard vive no menu "Mais", só em chamada
  assert.match(voiceDock, /<IconButton className=\{`soundboard-trigger \$\{dockMediaButtonClass\(soundboardOpen\)\}`\} disabled=\{!activeVoiceChannelId\}[^>]*onClick=\{\(\) => toggleSoundboardPanel\(\)\}><RiSoundModuleFill/);
  assert.match(workspace, /function toggleSoundboardPanel\(origin: PopoverOrigin = "dock"\) \{ setQuickAudioMenu\(""\); setConnectionStatsOpen\(false\); setSoundboardTrendingError\(""\); setSoundboardOpen\(!\(soundboardOpen && popoverOrigin === origin\)\); setPopoverOrigin\(origin\); \}/);
  // atribuição ao MyInstants, exigida pelo README do projeto não-oficial
  assert.match(popover, /Sons via MyInstants \(não oficial\)/);

  // o método fica no contrato do handle e devolve a duração (estado "tocando" do botão)
  assert.match(roomTypes, /playSoundboardSound\(mp3Url: string\): Promise<number>;/);
  assert.match(roomTypes, /\| \{ type: "soundboard_play"; mp3Url: string; durationMs\?: number \}/);

  // nunca mais misturado no microfone: toca só na saída local de quem chamou
  assert.doesNotMatch(soundboard, /suppressor\.destination/);
  assert.match(soundboard, /destination: AudioNode = context\.destination/);
  assert.match(soundboard, /gain\.connect\(destination\);/);
  // volume/mudo dos efeitos num ganho geral: mexer vale na hora, até para o som que já está tocando
  // o soundboard toca na saída de áudio escolhida (app/audio-output.ts), não direto no destination
  assert.match(room, /soundboardMasterGainRef\.current\.connect\(soundboardOutputRef\.current\.node\);/);
  assert.match(room, /const target = muted \|\| outputMutedRef\.current \? 0 : Math\.min\(1, Math\.max\(0, volume\)\);/);
  assert.match(room, /setOutputMutedState\(muted\);\s*applySoundboardMasterGain\(\);/);
  // quem clica avisa a malha pelo datachannel e acende o próprio anel; nada de backend no caminho do evento
  const play = room.slice(room.indexOf("async function playSoundboardSound"), room.indexOf("async function getConnectionStats"));
  assert.match(play, /broadcastWire\(\{ type: "soundboard_play", mp3Url, durationMs \}\);/);
  assert.match(play, /soundboardMixRef\.current\.onActivity\?\.\(user\.id, soundboardRingMs\(durationMs\)\);/);
  assert.doesNotMatch(play, /sendSignal\(/);
  // quem recebe: remetente pela sessão do datachannel (nunca pelo payload), URL só do MyInstants, mudo/ensurdecido não toca
  const wire = room.slice(room.indexOf('if (data.type === "soundboard_play")'), room.indexOf('if (data.type === "playback_state")'));
  assert.match(wire, /const peer = voicePeerInfoBySessionRef\.current\.get\(senderSessionId\);/);
  assert.match(wire, /if \(!peer \|\| !isSoundboardSoundUrl\(data\.mp3Url\)\) return;/);
  assert.match(wire, /onActivity\?\.\(peer\.userId, soundboardRingMs\(data\.durationMs\)\)/);
  assert.match(play, /if \(mix\.muted \|\| outputMutedRef\.current\) return;/);
  // volume dos efeitos multiplica o volume das vozes e o do participante, como as vozes
  assert.match(play, /playSoundboardBuffer\(buffer, context, Math\.min\(1, Math\.max\(0, mix\.masterVolume \* \(mix\.memberVolumes\[userId\] \?\? 1\)\)\), output\)/);

  // preferências locais persistidas com try/catch, na chave própria
  assert.match(soundboard, /export const SOUNDBOARD_PREFS_KEY = "dispeak-soundboard";/);
  assert.match(soundboard, /try \{ localStorage\.setItem\(SOUNDBOARD_PREFS_KEY, JSON\.stringify\(prefs\)\); \} catch/);
  assert.match(workspace, /soundboardVolume=\{soundboardPrefs\.volume\} soundboardMuted=\{soundboardPrefs\.muted\} onSoundboardActivity=\{markSoundboardActivity\}/);
});

test("soundboard: popover no padrão (Soundboard + fechar), botões redondos por som, volume e mudo de efeitos", async () => {
  const popover = await readFile(new URL("frontend/app/workspace-client/soundboard-popover.tsx", root), "utf8");
  const tones = await readFile(new URL("frontend/app/workspace-client/soundboard-tones.ts", root), "utf8");
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");

  // mesma superfície do popover de estatísticas da conexão, nos dois temas, com título e fechar
  assert.match(popover, /soundboard-popover absolute bottom-full z-\[600\][^"`]*rounded-lg border border-stone-200 bg-white text-stone-900 shadow-2xl dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100/);
  assert.match(popover, /role="dialog" aria-label="Soundboard"/);
  assert.match(popover, /<b className="flex-1 text-sm font-semibold">Soundboard<\/b>/);
  assert.match(popover, /aria-label="Fechar soundboard"/);
  // botão "instantâneo": esfera de 56 com gradiente radial na cor do som, afunda ao clicar, anel azul pulsante tocando
  assert.match(popover, /h-14 w-14 overflow-hidden rounded-full bg-radial-\[at_35%_28%\] \$\{soundboardTone\(sound\.id \|\| sound\.title\)\}/);
  assert.match(popover, /group-active:translate-y-0\.5 group-active:shadow-sm/);
  assert.match(popover, /animate-ping rounded-full ring-2 ring-sound-400\/70/);
  assert.match(popover, /line-clamp-2/);
  assert.match(popover, /aria-label=\{`Tocar \$\{sound\.title\}`\}/);
  // busca, abas e estados vazios continuam
  assert.match(popover, /placeholder="Buscar som no MyInstants…"/);
  assert.match(popover, />Em alta</);
  assert.match(popover, /Nenhum som com esse nome\. Tente outra palavra\./);
  assert.match(popover, /Digite ao menos 2 letras para buscar\./);
  // controle local: alto-falante (mudo) + range-slider de volume
  assert.match(popover, /aria-label=\{muted \? "Ativar efeitos sonoros" : "Silenciar efeitos sonoros"\}/);
  assert.match(popover, /<input className="range-slider [^"]*" type="range" min=\{0\} max=\{100\}.*?aria-label="Volume dos efeitos sonoros"/);
  // paleta própria, sem violeta/índigo (blurple) e sem cor solta
  assert.doesNotMatch(tones, /-(?:indigo|violet|purple)-|#5865f2/i);
  // a cor sai de função pura e determinística (testada em tests/soundboard.test.mjs)
  assert.match(tones, /export function soundboardToneIndex\(key: string/);
  assert.doesNotMatch(workspace, /<header className="flex items-center justify-between border-b border-stone-200 px-3\.5 py-2\.5 text-sm font-semibold dark:border-stone-800"><span className="flex items-center gap-2"><RiSoundModuleFill/);
});

test("shell do layout de comunidade segue a régua de geometria: 72/317, cabeçalhos de 49, painel do usuário flutuante e faixa de 72 nas mensagens", async () => {
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const rail = await readFile(new URL("frontend/app/workspace-client/server-rail.tsx", root), "utf8");

  // barra de servidores 72 + coluna de canais 317 (padrão, continua redimensionável)
  assert.match(rail, /w-\[72px\]/);
  assert.match(workspace, /const CHANNEL_LIST_DEFAULT_WIDTH = 317;/);
  assert.match(workspace, /onPointerDown=\{startChannelListResize\}/);
  // as duas colunas reservam embaixo a faixa do painel flutuante, que acompanha a altura real da dock (cresce com a voz)
  assert.match(workspace, /const USER_DOCK_MIN_INSET = 50;/);
  assert.match(workspace, /new ResizeObserver\(/);
  assert.match(workspace, /bottomInset=\{sidebarCollapsed && wideLayout \? 0 : userDockInset\}/);
  assert.match(workspace, /style=\{\{ width: channelListWidth, paddingBottom: userDockInset \}\} aria-label="Canais"/);
  // painel do usuário: section rotulada a 8/8, largura 72 + canais - 16 (373 no padrão); conteúdo com padding de 12
  assert.match(workspace, /<section ref=\{userDockRef\} className=\{`user-dock absolute bottom-2 left-2 z-20[^`]*rounded-\[14px\][\s\S]*?style=\{\{ width: RAIL_WIDTH \+ channelListWidth - 16 \}\} aria-label="Painel do usuário">/);
  // cabeçalhos de 49 (48 + borda) na coluna de canais, no canal e na lista de membros
  assert.match(workspace, /h-\[49px\] p-2/);
  assert.match(workspace, /<header className="flex h-\[49px\] shrink-0 items-center justify-between gap-2 border-b/);
  assert.match(room, /<section className="flex h-\[49px\] shrink-0 items-center gap-3 border-b border-stone-200 bg-white py-2 pl-4 pr-2 leading-5[^"]*" aria-label=\{`Cabeçalho de /);
  // canais: linhas de 34 (32 + 1 em cima e embaixo), raio 8; categoria com linha de 24 a 16 da borda
  assert.match(workspace, /const channelRowClass = \(active: boolean\) => `group flex min-h-8 items-center gap-0\.5 rounded-lg /);
  assert.match(workspace, /<li className="py-px" key=\{item\.id\}><div className=\{channelRowClass\(item\.id === channel\?\.id\)\}>/);
  assert.match(workspace, /<div className="flex h-6 items-center pl-4 pr-2">/);
  // mensagens: conteúdo a 72 da borda do main (2 de borda + 70), 17 entre grupos, texto 16/22, avatar 40 a 16 da borda
  assert.match(room, /<main className=\{`chat-first-content /);
  assert.match(room, /className=\{`group relative border-l-2 py-0\.5 pl-\[70px\] pr-6 \$\{newGroup \? "mt-\[17px\]" : ""\}/);
  assert.match(room, /className=\{`absolute left-\[14px\] block rounded-full/);
  assert.match(room, /text-base leading-\[22px\] text-stone-800 dark:text-stone-100/);
  // a lista de mensagens é um <ol> focável (rola pelo teclado)
  assert.match(room, /<ol className="grid[^"]*" tabIndex=\{0\} aria-label=/);
  // composer: padding 0 8 com fundo opaco (sem sobrepor a lista nem expor a barra de rolagem dela), caixa de 56 com texto 16/22 começando a 64 da borda (12 + anexo de 32 + 20)
  assert.match(room, /<form className=\{`relative shrink-0 bg-white px-2 pb-2 dark:bg-stone-800 \$\{activeVoiceChannelId \? "pt-2" : ""\}`\} onSubmit=\{sendMessage\}>/);
  assert.match(room, /<div className="flex min-h-14 items-center rounded-lg bg-stone-100 pr-\[13px\] dark:bg-stone-900\/70"><label className="ml-3 grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-lg /);
  assert.match(room, /!py-\[17px\] !pl-5 !pr-1\.5 !text-base !leading-\[22px\]/);
});

test("painel do usuário segue a ordem e a geometria de referência e a barra de servidores não desenha rodapé vazio", async () => {
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  const rail = await readFile(new URL("frontend/app/workspace-client/server-rail.tsx", root), "utf8");
  const avatar = await readFile(new URL("frontend/app/ui/avatar.tsx", root), "utf8");
  const profileAvatar = await readFile(new URL("frontend/app/workspace-client/profile-avatar.tsx", root), "utf8");
  const dock = workspace.slice(workspace.indexOf("<section ref={userDockRef}"), workspace.indexOf("{connectionStatsOpen && <ConnectionStatsPopover"));
  const order = (labels) => labels.map((label) => { const index = dock.indexOf(label); assert.ok(index >= 0, `faltou ${label} no painel`); return index; });
  const isAscending = (indexes) => indexes.every((value, index) => index === 0 || indexes[index - 1] < value);

  // cartão de voz (2026-12-20): linha de cima só em chamada (indicador/estatísticas, sala e servidor, tempo, Sair); linha de baixo sempre
  // (cartão da pessoa, mic, fone, configurações, Mais). Câmera, tela, sessão, soundboard, supressão e opções de áudio ficam no Mais.
  assert.ok(isAscending(order(["Ver estatísticas da conexão", "activeVoiceLabel}</b>{dockStreamBadge", "<CallTimer", "Ligar supressão de ruído", "Sair da chamada", "Mídia da chamada", "Desligar webcam", "Parar transmissão de tela", "Sons do soundboard", "own-profile-trigger", "Mutar microfone", "Mais opções de microfone", "Mutar som", "Mais opções de áudio", "Configurações do usuário", "voice-more-trigger", "role=\"menu\"", "Encerrar sessão de filme"])));
  // supressão de volta ao lugar do painel antigo (2026-12-20): ao lado do Sair em chamada, ao lado das configurações fora
  assert.equal((dock.match(/onClick=\{\(\) => void toggleQuickNoiseSuppression\(\)\}/g) ?? []).length, 2);
  assert.doesNotMatch(dock, /role="menuitemcheckbox" aria-checked=\{voiceSettings\.suppressor/);
  // cartão de 14 de raio, borda real e o mesmo preto do tema; sem bg-brand-50 ao conectar
  assert.match(dock, /user-dock absolute bottom-2 left-2 z-20 max-w-\[calc\(100%-16px\)\] rounded-\[14px\] border border-stone-300\/80 bg-white shadow-xl shadow-stone-900\/15 dark:border-stone-700 dark:bg-stone-900 dark:shadow-black\/50/);
  assert.doesNotMatch(dock.slice(0, dock.indexOf(">")), /bg-brand-50|activeVoiceChannelId \?/);
  // verde da marca (2026-12-20, pedido do dono) só nos sinais de "conectado": linha da borda, barrinhas, anel de fala e
  // cronômetro; vermelho só no mudo e no hover do Sair
  assert.match(dock, /rounded-r-full bg-brand-500 [^"]*dark:bg-brand-400/);
  // 2026-12-20: indicador de rede = ladrilho de 32px com 4 barras de sinal acesas pela qualidade (boa 4, regular 3,
  // ruim 1 em vermelho); parado, sem o loop antigo (dock-eq)
  assert.match(workspace, /const DOCK_SIGNAL_BARS = \["h-1", "h-\[7px\]", "h-2\.5", "h-\[13px\]"\] as const;/);
  assert.match(workspace, /const DOCK_SIGNAL_LIT: Record<"good" \| "fair" \| "poor", number> = \{ good: 4, fair: 3, poor: 1 \};/);
  assert.match(dock, /voice-network-trigger grid h-8 w-8 shrink-0 place-items-center rounded-lg [^`]*\$\{DOCK_SIGNAL_TILE\[dockQuality\]\}/);
  assert.match(dock, /DOCK_SIGNAL_BARS\.map\(\(height, index\) => <i className=\{`w-0\.5 rounded-full \$\{height\} [^`]*\$\{dockSignalBarClass\(dockQuality, index\)\}`\}/);
  // a marca do servidor ativo na barra de servidores usa o mesmo verde da linha do cartão de voz
  assert.match(await readFile(new URL("frontend/app/ui/rail-button.tsx", root), "utf8"), /rounded-r-full bg-brand-500 [^"`]*dark:bg-brand-400/);
  assert.doesNotMatch(workspace + await readFile(new URL("frontend/app/globals.css", root), "utf8"), /dock-eq/);
  assert.match(dock, /traySpeaking \? "ring-brand-500 dark:ring-brand-400" : "ring-transparent"/);
  assert.doesNotMatch(dock.slice(dock.indexOf("voice-dock-status")), /emerald|green/);
  assert.match(dock, /hover:!bg-danger-600 hover:!text-white dark:hover:!bg-danger-600 dark:hover:!text-white/);
  assert.match(workspace, /const DOCK_DANGER_ICON_CLASS = `\$\{DOCK_HOVER_BG_CLASS\} !text-danger-600 dark:!text-danger-400`;/);
  // colapsa sem chamada: grid-rows 1fr/0fr em 200ms, linha de cima inerte
  assert.match(dock, /grid transition-\[grid-template-rows,opacity\] duration-200 ease-out \$\{activeVoiceChannelId \? "grid-rows-\[1fr\] opacity-100" : "grid-rows-\[0fr\] opacity-0"\}/);
  // quatro botões de 28 sem fundo, 150 ms (nunca transition-all); mudo/ensurdecido só vira vermelho
  assert.match(workspace, /const DOCK_ICON_BUTTON_CLASS = `!h-7 !w-7 [^`]*\$\{DOCK_ICON_POP_CLASS\}`;/);
  // hover (2026-12-20): ícone cresce nos botões do cartão; a fileira de mídia também sobe 2px (translate, não transform)
  assert.match(workspace, /const DOCK_ICON_POP_CLASS = "\[&>svg\]:transition-\[scale\] [^"]*hover:enabled:\[&>svg\]:scale-110 motion-reduce:\[&>svg\]:!scale-100";/);
  assert.match(workspace, /const dockMediaButtonClass = \(active: boolean\) => `[^`]*!transition-\[background-color,color,translate\][^`]*hover:enabled:-translate-y-0\.5/);
  assert.match(dock, /className=\{`\$\{DOCK_ICON_BUTTON_CLASS\} \$\{micControlMuted \? DOCK_DANGER_ICON_CLASS : DOCK_IDLE_ICON_CLASS\}`\}/);
  assert.match(dock, /className=\{`\$\{DOCK_ICON_BUTTON_CLASS\} \$\{outputControlMuted \? DOCK_DANGER_ICON_CLASS : DOCK_IDLE_ICON_CLASS\}`\}/);
  assert.match(dock, /outputControlMuted \? "Ensurdecido" : micControlMuted \? "Mudo" : "Em voz"/);
  assert.doesNotMatch(dock, /DOCK_BAR_|DOCK_SPLIT_|dockBarActionClass/);
  assert.match(dock, /<b className="block truncate text-sm font-semibold text-stone-900 dark:text-white">\{profileUser\.displayName\}<\/b><small className=/);
  // reserva da faixa: altura real - 8 (159 → 151), mínimo 50 (58 sem voz)
  assert.match(workspace, /setUserDockInset\(Math\.max\(USER_DOCK_MIN_INSET, dock\.offsetHeight - USER_DOCK_OVERLAP\)\)/);
  assert.match(workspace, /const USER_DOCK_OVERLAP = 8;/);

  // canal: link de 32 com padding 4 8, ícone 20 e texto 16; ativo usa o texto forte, nunca a cor de marca
  assert.match(workspace, /const CHANNEL_LINK_CLASS = "flex h-8 min-w-0 flex-1 items-center gap-1\.5 px-2 py-1 text-left text-base leading-6";/);
  assert.doesNotMatch(workspace, /item\.id === activeVoiceChannelId \? "text-brand-700/);
  // conectados em voz: linhas de 32, sem opacidade nem anel padrão no avatar
  assert.match(workspace, /return <div className="flex h-8 items-center gap-2 rounded-lg px-2 text-sm" key=\{member\.userId\}/);
  assert.doesNotMatch(workspace, /memberMuted \? "opacity-60"/);
  assert.doesNotMatch(avatar, /ring-white\/70/);
  assert.doesNotMatch(profileAvatar, /ring-white\/70/);

  // barra de servidores: rodapé só com conteúdo; a sidebar aberta não passa nada (sem linha solta)
  assert.match(rail, /\{footer && <div className="server-rail-footer /);
  assert.match(workspace, /footer=\{sidebarCollapsed \? <span className="flex flex-col items-center gap-1\.5" aria-label="Controles de voz">[\s\S]*?<\/span> : undefined\} \/>/);
  // escopo só no <ServerRail>: o rodapé de ações do <Dialog> (régua de modal) usa footer={<>…</>} de propósito
  assert.doesNotMatch(workspace, /<ServerRail [^\n]*?footer=\{<>/);
});

test("modais seguem a régua de geometria da referência sem herdar as cores dela", async () => {
  // Só estrutura e medida vêm da referência (1440x900); cor continua nos tokens stone/brand com par claro/escuro.
  const dialog = await readFile(new URL("frontend/app/ui/dialog.tsx", root), "utf8");
  const button = await readFile(new URL("frontend/app/ui/button.tsx", root), "utf8");
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");

  // camada externa com 56/24 de respiro; cartão de raio 12 e borda 1 com par escuro; larguras 444/576/680
  assert.match(dialog, /fixed inset-0 z-\[1000\] flex items-center justify-center bg-stone-950\/55 px-6 py-14 motion-safe:animate/);
  assert.match(dialog, /rounded-2xl border border-stone-200 bg-white shadow-\[[^\]]+\] motion-safe:animate-\[dispeak-pop-in[^\]]*\] dark:border-white\/\[0\.08\] dark:bg-stone-900/);
  assert.match(dialog, /sm: "max-w-\[444px\]", md: "max-w-\[576px\]", lg: "max-w-\[680px\]"/);
  // cabeçalho 24 16 0 sem borda inferior, título 24\/32 bold centralizado, descrição 16\/20
  assert.match(dialog, /<header className="shrink-0 rounded-t-\[12px\] px-4 pt-6 text-center">/);
  assert.match(dialog, /<h1 id=\{titleId\} className="text-balance px-8 text-2xl\/8 font-bold /);
  assert.match(dialog, /\{description && <div className="mt-2 px-4 text-base\/5 font-normal /);
  assert.doesNotMatch(dialog, /<header[^>]*border-b/);
  // fechar 32x32 com ícone 24, a 12 do topo e 16 da direita, raio 4
  assert.match(dialog, /absolute right-4 top-3 inline-flex h-8 w-8 items-center justify-center rounded-lg/);
  // corpo 8 8 8 24 (lista) ou 16 24 (formulário); rodapé 16 24 com ações à direita e gap 8
  assert.match(dialog, /list: "py-2 pl-6 pr-2", form: "px-6 py-4"/);
  assert.match(dialog, /<footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 rounded-b-\[12px\] px-6 py-4">/);
  // item de lista clicável: 54 de altura, raio 8, borda 1, ícone a 17 e texto 16/20 a 53
  assert.match(dialog, /DIALOG_OPTION_CLASS = "flex h-\[54px\] w-full items-center gap-4 rounded-lg border border-stone-200 pl-4 pr-3 text-left text-base\/5 font-medium/);
  // botão md 40 de altura, raio 8, texto 16/20 peso 500; sm 32 com texto 14
  assert.match(button, /inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg font-medium/);
  assert.match(button, /sm: "h-8 px-3 text-sm",\s*md: "h-10 px-4 text-base\/5",/);
  // a sessão sincronizada saiu do modal montado à mão: é o mesmo Dialog, só portalizado
  assert.match(room, /createPortal\(<Dialog open onClose=\{closeSyncModal\} size="lg"/);
  assert.doesNotMatch(room, /role="dialog" aria-modal="true"/);
  // ações dos formulários vivem no rodapé, ligadas ao <form> pelo atributo form
  assert.match(workspace, /<Button className="w-full" variant="primary" type="submit" form="create-dialog-form">Criar<\/Button>/);
  assert.match(room, /<Button className="w-full" variant="primary" type="submit" form="sync-reload-form">Recarregar player<\/Button>/);
});

test("segunda passada da régua: cabeçalho de 49 com banner, categoria 14/18, botões de 32, sem rótulo mono e sem botão de bug flutuante", async () => {
  // Medido contra a referência a 1440x900; só geometria — as cores seguem stone/brand com par claro/escuro.
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const rail = await readFile(new URL("frontend/app/workspace-client/server-rail.tsx", root), "utf8");
  const button = await readFile(new URL("frontend/app/ui/button.tsx", root), "utf8");
  const bugReport = await readFile(new URL("frontend/app/bug-report.tsx", root), "utf8");

  // cabeçalho da coluna de canais: 49 sempre, também com banner (a linha flutua sobre o topo dele; o banner de 130 é o primeiro item da lista e rola junto)
  const channelHeader = workspace.match(/<header className=\{`h-\[49px\] p-2 [^\n]*/)?.[0] ?? "";
  assert.ok(channelHeader, "cabeçalho da coluna de canais precisa ter h-[49px] p-2 fixo");
  assert.match(channelHeader, /channelBanner \? `absolute inset-x-0 top-0 z-10/);
  assert.doesNotMatch(workspace, /server-menu-trigger[^"]*\$\{server\.bannerUrl \? "h-20/);
  assert.doesNotMatch(workspace, /server\?\.bannerUrl \? "" : "h-\[49px\] p-2"/);
  assert.match(workspace, /className=\{`server-menu-trigger flex h-8 w-full items-center gap-2 rounded-lg px-2 /);
  assert.match(workspace, /\{channelBanner && <li aria-hidden="true" className="channel-banner h-\[130px\] [^"]*" style=\{\{ backgroundImage: `linear-gradient\(180deg,rgba\(0,0,0,\.6\)/);
  assert.match(workspace, /onScroll=\{\(event\) => setChannelBannerScrolled\(event\.currentTarget\.scrollTop > CHANNEL_BANNER_SCROLL_OFFSET\)\}/);
  assert.match(workspace, /const CHANNEL_BANNER_SCROLL_OFFSET = 81;/);

  // categoria: texto 14/18 peso 500, sem caixa alta nem tracking, seta de 12 DEPOIS do texto com gap 4
  const category = workspace.slice(workspace.indexOf("function ChannelCategory("), workspace.indexOf("export default function WorkspaceClient"));
  assert.match(category, /items-center gap-1 text-left text-sm\/\[18px\] font-medium /);
  assert.doesNotMatch(category, /uppercase|tracking-/);
  assert.match(category, /<span className="truncate">\{label\}<\/span><RiArrowDownSLine className=\{`h-3 w-3 shrink-0 transition-transform \$\{collapsed \? "-rotate-90" : ""\}`\} \/>/);

  // botões dos cabeçalhos de 49 e do composer: IconButton sm = 32, raio 8; ícone 20; gap 8
  assert.match(button, /const dimension = size === "sm" \? "h-8 w-8 rounded-lg before:-inset-1\.5" : "h-9 w-9 rounded-lg before:-inset-1";/);
  const headerActions = workspace.slice(workspace.indexOf("const headerActions ="), workspace.indexOf("</span>;", workspace.indexOf("const headerActions =")));
  assert.match(headerActions, /header-actions ml-auto flex shrink-0 items-center gap-2/);
  assert.equal((headerActions.match(/<IconButton /g) ?? []).length, (headerActions.match(/<IconButton size="sm" /g) ?? []).length);
  assert.doesNotMatch(headerActions, /h-4 w-4/);
  const channelHeaderRoom = room.slice(room.indexOf("aria-label={`Cabeçalho de "), room.indexOf("</section>}", room.indexOf("aria-label={`Cabeçalho de ")));
  assert.match(channelHeaderRoom, /<h1 className="truncate text-base font-medium leading-5 /);
  assert.doesNotMatch(channelHeaderRoom, /font-mono|"CHAT"|P2P · /);
  assert.doesNotMatch(room, /\? "VOZ · MUDO" :/);
  const composerBox = room.slice(room.indexOf('<div className="flex min-h-14 items-center rounded-lg'), room.indexOf("</form>", room.indexOf('<div className="flex min-h-14 items-center rounded-lg')));
  assert.match(composerBox, /<span className="composer-actions flex shrink-0 items-center gap-2">/);
  assert.equal((composerBox.match(/<IconButton /g) ?? []).length, 2);
  assert.equal((composerBox.match(/ size="sm">/g) ?? []).length, 2);
  assert.doesNotMatch(composerBox, /h-4 w-4|h-10 w-10/);
  // o estado P2P e o perfil de supressão continuam visíveis, no popover de estatísticas
  assert.match(room, /suppression: micMuted \? `\$\{voiceSuppressionLabel\} · microfone mudo` : voiceSuppressionLabel,/);
  assert.match(await readFile(new URL("frontend/app/workspace-client/connection-stats-popover.tsx", root), "utf8"), /Supressão de ruído<\/dt><dd className="truncate">\{stats\?\.suppression \?\? "—"\}<\/dd>/);

  // reportar bug: gatilho de 32 no cabeçalho, nada fixed por cima do composer; a animação parte do botão visível
  assert.doesNotMatch(bugReport, /fixed bottom-|h-14 w-14|animate-bug-pulse/);
  assert.match(bugReport, /export type BugReportHandle = \{ open\(anchor: HTMLElement\): void \};/);
  assert.match(bugReport, /document\.querySelectorAll<HTMLElement>\("\.bug-report-trigger"\)/);
  assert.match(workspace, /<BugReportWidget ref=\{bugReportRef\} onCelebratingChange=\{setBugCelebrating\} \/>/);

  // avatares do shell: tamanho pela prop, sem h-*/w-* sobrepostos ao padrão de 36
  assert.doesNotMatch(workspace, /<ProfileAvatar [^>]*className="[^"]*\bh-\d/);
  assert.doesNotMatch(workspace, /!h-6 !w-6/);
  assert.match(workspace, /accent=\{profileUser\.accentColor\} size="sm" className=\{`ring-2 [^`]*`\} \/><\/PresenceRing>/);

  // separador da barra de servidores: 1px (32x1, raio 1)
  assert.match(rail, /<span className="h-px w-8 shrink-0 rounded-\[1px\] /);
  assert.doesNotMatch(rail, /h-0\.5 w-8/);

  // alça de recolher: invisível com a coluna aberta até hover/foco nela ou na área de resize (continua no Tab)
  assert.match(workspace, /className="sidebar-edge-toggle [^"]*opacity-0 [^"]*hover:opacity-100 focus-visible:opacity-100 aria-pressed:opacity-100 peer-has-\[\[data-channel-resizer\]:hover\]:opacity-100/);
  assert.match(workspace, /role="slider" data-channel-resizer /);
});

test("régua do banner isolado: servidor 130/15, card de perfil 300/105/80@16,61 e prévia 400/140/120@32,80", async () => {
  // Remedido isolando só a imagem do banner (a medição anterior pegou o bloco banner+avatar). Só geometria; cores do Concord.
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  const card = await readFile(new URL("frontend/app/workspace-client/profile-card.tsx", root), "utf8");
  const avatar = await readFile(new URL("frontend/app/workspace-client/profile-avatar.tsx", root), "utf8");
  const editor = await readFile(new URL("frontend/app/workspace-client/profile-editor.tsx", root), "utf8");

  // banner do servidor: 130 de altura em cover a partir de y=0, primeiro item 15 abaixo (y=145), cabeçalho ganha fundo depois de 130 − 49
  assert.match(workspace, /className="channel-banner h-\[130px\] [^"]*\[&\+li\]:pt-\[15px\]/);
  assert.match(workspace, /className="channel-banner [^"]*bg-cover bg-center/);
  assert.match(workspace, /const CHANNEL_BANNER_SCROLL_OFFSET = 81;/);
  assert.doesNotMatch(workspace, /channel-banner h-\[136px\]/);

  // popover (medido no Fluxer): moldura de 2,5 em 300 de conteúdo; banner 105; avatar 80 com anel de 3,2 no canto 10,55; conteúdo a 16 dos lados, gap 8
  assert.match(card, /popover: \{ banner: "h-\[105px\]", avatarBox: "left-\[10px\] top-\[55px\]", avatar: "3xl", avatarRing: "ring-\[3\.2px\]", dot: "[^"]*", body: "gap-2 px-4 pb-3 pt-\[47px\]", name: "text-xl\/6 font-medium"/);
  assert.match(avatar, /"3xl": "h-20 w-20 /);
  // rola por dentro (a linha de cargos pode passar da altura da tela), mas a largura medida continua 300
  assert.match(workspace, /profile-card-popover thin-scroll fixed z-\[600\] animate-menu-in origin-top-left max-h-\[calc\(100dvh-20px\)\] w-\[min\(305px,calc\(100vw-20px\)\)\] overflow-y-auto overflow-x-hidden rounded-md border-\[2\.5px\] [^"]*dark:border-stone-700 /);
  assert.match(workspace, /const width = Math\.min\(305, window\.innerWidth - 20\);/);
  assert.doesNotMatch(`${workspace}\n${editor}`, /max-w-\[330px\]|min\(330px/);
  // mini-card "No card de perfil" usa o mesmo ProfileCard popover de 300 (a seção "Perfil" das configurações saiu em 2026-10-28)
  assert.match(editor, /<div className="w-full max-w-\[300px\] overflow-hidden rounded-lg [^"]*"><ProfileCard profile=\{preview\} \/><\/div>/);
  assert.doesNotMatch(workspace, /<ProfileCard profile=\{profileUser\} \/>/);

  // prévia: 400 de largura, banner 400x140 com raio 16 em cima, avatar 120 com anel de 9 (138) no canto 32,80, nome 24/32 logo abaixo
  assert.match(card, /preview: \{ banner: "h-\[140px\] rounded-t-2xl", avatarBox: "left-\[32px\] top-\[80px\]", avatar: "4xl", avatarRing: "ring-\[9px\]", dot: "[^"]*h-\[26px\] w-\[26px\][^"]*", body: "gap-4 px-4 pb-6 pt-\[76px\]", name: "text-2xl\/8 font-semibold"/);
  assert.match(avatar, /"4xl": "h-\[120px\] w-\[120px\] /);
  assert.doesNotMatch(avatar, /h-32 w-32/);
  assert.match(editor, /w-full max-w-\[400px\] [^"]*rounded-t-2xl [^"]*ring-1 [^"]*lg:w-\[400px\]/);

  // fundo do editor no tom do painel (nunca quase preto no escuro) e "Voz e vídeo" sem subtítulo repetido
  assert.match(editor, /profile-editor relative [^"]*bg-stone-50 [^"]*dark:bg-stone-800 /);
  assert.doesNotMatch(editor, /profile-editor relative [^"]*dark:bg-stone-950/);
  assert.match(workspace, /settingsSection === "voice" && settingsDraft && <><fieldset className="grid gap-5"><legend className="float-left mb-1 w-full text-lg\/\[1\.3\] font-semibold text-stone-900 dark:text-stone-50">Dispositivos e processamento<\/legend>/);
  assert.doesNotMatch(workspace, />Voz e microfone<\/legend>/);
});

test("cronômetro é da CHAMADA, ao lado da sala de voz, e não da pessoa na linha do usuário", async () => {
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  const timer = await readFile(new URL("frontend/app/workspace-client/call-timer.tsx", root), "utf8");
  const roster = await readFile(new URL("frontend/app/workspace-client/voice-roster.ts", root), "utf8");
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const bridge = await readFile(new URL("backend/Realtime/VoiceRosterBridge.cs", root), "utf8");
  const signaling = await readFile(new URL("backend/Realtime/VoiceSignaling.cs", root), "utf8");
  // o cartão da pessoa no painel (dentro e fora de chamada)
  const ownRowStart = workspace.indexOf("className=\"own-profile-trigger");
  const ownRow = workspace.slice(ownRowStart, workspace.indexOf("</button>", ownRowStart));
  assert.ok(ownRowStart >= 0, "faltou a linha do usuário");

  // cartão: presença fora de chamada; em chamada "Em voz", "Mudo" ou "Ensurdecido", sempre em cinza (o vermelho fica nos ícones);
  // sem cronômetro nem tempo local de entrada
  assert.match(ownRow, /<small className="block truncate text-xs text-stone-500 dark:text-stone-400">\{activeVoiceChannelId \? \(outputControlMuted \? "Ensurdecido" : micControlMuted \? "Mudo" : "Em voz"\) : PRESENCE_LABELS\[profileUser\.presenceStatus\]\}<\/small>/);
  assert.doesNotMatch(ownRow, /"Em voz · /);
  assert.doesNotMatch(ownRow, /CallTimer|padStart/);
  assert.doesNotMatch(workspace, /voiceElapsedSeconds|voiceJoinedAtRef/);

  // linha da sala de voz: cronômetro à direita do nome, a partir do callStartedAt do canal
  assert.match(workspace, /const callStartsByChannel = useMemo\(\(\) => callStartedAtByChannel\(voiceMembers\), \[voiceMembers\]\);/);
  assert.match(workspace, /onClick=\{\(\) => void enterVoice\(item\)\}><RiVolumeUpFill [^>]*\/><span className="truncate">\{item\.name\}<\/span>\{callStartsByChannel\.has\(item\.id\) && <CallTimer startedAt=\{callStartsByChannel\.get\(item\.id\)!\} className="ml-auto pl-1" \/>\}<\/button>/);
  // cartão de voz (2026-12-20): sala de servidor não repete o tempo que já está na lista de canais; só a ligação privada mostra
  assert.match(workspace, /\{activeVoicePrivate && activeVoiceChannelId && callStartsByChannel\.has\(activeVoiceChannelId\) && <CallTimer startedAt=\{callStartsByChannel\.get\(activeVoiceChannelId\)!\} \/>\}/);
  assert.match(workspace, /callStartedAt: rawMember\.callStartedAt \?\? \(previousForSession\?\.channelId === rawMember\.channelId \? previousForSession\.callStartedAt : undefined\)/);
  assert.match(room, /callStartedAt: peer\.callStartedAt \?\? null,/);

  // mono pequeno na cor de "conectado" com par claro/escuro, e um único tique de 1s compartilhado
  assert.match(timer, /text-xs font-medium tabular-nums text-brand-600 dark:text-brand-300/);
  assert.equal((timer.match(/setInterval\(/g) ?? []).length, 1);
  assert.match(timer, /if \(callClockInterval === null\) callClockInterval = window\.setInterval\(/);
  assert.match(timer, /if \(callClockListeners\.size === 0 && callClockInterval !== null\) \{ window\.clearInterval\(callClockInterval\); callClockInterval = null; \}/);
  assert.match(timer, /formatCallElapsed\(second \* 1000 - startedAt\)/);
  assert.match(roster, /member\.callStartedAt \? Date\.parse\(member\.callStartedAt\)/);

  // backend expõe callStartedAt no REST/hub e na sinalização (inclusive ligação privada)
  assert.match(bridge, /callStartedAt = presence\.CallStartedAt,/);
  assert.match(signaling, /if \(others\.Length == 0\) _callStartedAt\[channelId\] = current\.JoinedAt;/);
  assert.match(signaling, /type = "signal_ready",\s*sessionId = current\.SessionId,\s*callStartedAt,/);
});

test("tela cheia com voz ganha a barra de chamada centralizada embaixo, com popovers dentro da tela cheia", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  const types = await readFile(new URL("frontend/app/room-client/types.ts", root), "utf8");
  const shellStart = room.indexOf('<div ref={playerShellRef} className="player-shell');
  const shellEnd = room.indexOf('<div className="flex min-h-[30px] items-center justify-between', shellStart);
  assert.ok(shellStart > 0 && shellEnd > shellStart, "player-shell precisa existir");
  const shell = room.slice(shellStart, shellEnd);
  // só com voz conectada, dentro do elemento que entra em tela cheia, centralizada no rodapé sobre gradiente escuro
  assert.match(room, /const fullscreenCallBar = playerFullscreen && isConnectedToVoice;/);
  // (2026-11-09) a barra é o rodapé do MediaController do player (um controlador só, que some junto)
  assert.match(shell, /footer=\{fullscreenCallBar \? \(visible\) => <div className="fullscreen-call-bar pointer-events-none absolute inset-x-0 bottom-0 z-\[7\] flex justify-center bg-gradient-to-t from-black\/85/);
  const bar = shell.slice(shell.indexOf("footer={fullscreenCallBar ? (visible) => <div"));
  assert.match(bar, /role="toolbar" aria-label="Controles da chamada em tela cheia"/);
  // mesmos controles do painel do usuário, chamando as mesmas ações (renderCallControls também alimenta a barra da grade)
  assert.ok(bar.includes("{renderCallControls()}"));
  const controls = room.slice(room.indexOf("function renderCallControls() {"), room.indexOf("function focusCallTile("));
  // barra embaixo da grade/do player: host de popover próprio, centralizado acima dela, irmão do toolbar
  // (2026-10-30) o invólucro some junto com o cabeçalho do palco quando ele fica ocioso com transmissão na tela.
  // (2026-11-09) a tela cheia do palco inteiro saiu: tela cheia é sempre de um player só (tests/player-fullscreen.test.mjs)
  assert.match(room, /callStageHidden \? "pointer-events-none translate-y-3 opacity-0" : ""/);
  assert.doesNotMatch(room, /toggleCallStageFullscreen|stageFullscreen/);
  assert.match(room, /const CALL_BAR_GROUP_CLASS = "flex h-14 items-center gap-1 rounded-xl/);
  assert.match(room, /const CALL_BAR_HANGUP_CLASS = `\$\{CALL_BAR_BUTTON_CLASS\} \$\{CALL_BAR_HOVER_LIFT\} !w-16 !rounded-xl !bg-danger-600/);
  assert.match(room, /\{isConnectedToVoice && !playerFullscreen && <div className=\{`call-controls-wrap relative shrink-0 [^`]*`\}><div ref=\{onCallBarPopoverHost\} className="call-bar-popover-host absolute bottom-full left-1\/2 z-\[600\] h-0 w-0" \/><div className="call-controls-bar [^"]*" role="toolbar" aria-label="Controles da chamada">\{renderCallControls\(\)\}<\/div><div ref=\{setStreamButtonsHost\} className="call-stream-buttons [^"]*" \/><\/div>\}/);
  // botões da tela compartilhada (PiP, outra janela, tela cheia) entram por portal na linha da barra, à direita
  assert.match(room, /buttonsHost=\{isConnectedToVoice && !playerFullscreen \? streamButtonsHost : null\}/);
  assert.match(controls, /aria-pressed=\{micMuted\}.*onClick=\{\(\) => onToggleMic\?\.\(\)\}/);
  // as setas e o soundboard da barra avisam de onde veio o clique ("call"), para o menu abrir acima da barra e não na sidebar
  assert.match(controls, /aria-expanded=\{audioMenu === "mic"\} aria-label="Mais opções de microfone".*onClick=\{\(\) => onToggleAudioMenu\("mic", "call"\)\}/);
  assert.match(controls, /aria-pressed=\{outputMuted\}.*onClick=\{\(\) => onToggleOutput\?\.\(\)\}/);
  assert.match(controls, /aria-expanded=\{audioMenu === "output"\} aria-label="Mais opções de áudio".*onClick=\{\(\) => onToggleAudioMenu\("output", "call"\)\}/);
  assert.match(controls, /aria-pressed=\{cameraSharing\}.*onClick=\{requestCameraToggle\}/);
  assert.match(controls, /aria-pressed=\{screenSharing\}.*void runOutsidePlayerFullscreen\(requestScreenShareToggle\)/);
  assert.match(controls, /aria-pressed=\{Boolean\(syncSession\)\}.*void runOutsidePlayerFullscreen\(requestSyncSessionToggle\)/);
  // (2026-12-20) o soundboard mora no menu "…" da barra; o gatilho segue sendo .soundboard-trigger
  assert.match(controls, /soundboard-trigger.*aria-expanded=\{soundboardOpen\}.*onToggleSoundboard\("call"\)/);
  assert.match(controls, /aria-haspopup="menu" aria-expanded=\{callMoreOpen\} aria-label="Mais opções da chamada"/);
  assert.match(controls, /aria-label=\{mobileVoiceHangupTitle \?\? "Desconectar"\}.*onClick=\{onMobileVoiceHangup\}/);
  // (2026-11-09) sair da tela cheia é o botão de tela cheia do próprio controlador; menu aberto no host prende o controlador
  const mediaControllerSource = await readFile(new URL("frontend/app/room-client/media-controller.tsx", root), "utf8");
  assert.match(mediaControllerSource, /aria-label=\{fullscreenState\.active \? "Sair da tela cheia" :/);
  assert.match(shell, /isExternallyPinned=\{\(\) => Boolean\(fullscreenPopoverHostRef\.current\?\.childElementCount\)\}/);
  // régua: 48 de altura, raio 8, ícone 24; mutado = ícone vermelho
  assert.match(room, /const CALL_BAR_BUTTON_CLASS = "!h-12 !w-12 !rounded-lg/);
  assert.match(room, /const CALL_BAR_MUTED_CLASS = "!text-danger-400";/);
  // a pílula antiga do canto superior direito não volta
  assert.doesNotMatch(room, /aria-label="Controles de voz em tela cheia"/);
  assert.doesNotMatch(room, /playerFullscreen && isConnectedToVoice && <div className=\{`absolute right-3\.5 top-3\.5/);
  // auto-ocultar não esconde com foco de teclado nem com menu aberto no host
  assert.match(room, /function playerControlsPinned\(player: HTMLElement \| null, popoverHost: HTMLElement \| null\) \{ const focused = document\.activeElement; return Boolean\(popoverHost\?\.childElementCount\) \|\| Boolean\(player && focused && player\.contains\(focused\) && focused\.matches\(":focus-visible"\)\); \}/);
  // popovers: host dentro da barra (logo, dentro do player-shell) e portal para ele, nunca para document.body
  assert.match(bar, /<div ref=\{bindFullscreenPopoverHost\} className="fullscreen-popover-host /);
  assert.match(types, /onFullscreenPopoverHost\?\(host: HTMLElement \| null\): void;/);
  // tela cheia vence sempre; fora dela, só o que foi aberto PELA barra da chamada vai para o host dela — o painel da sidebar continua ancorado
  assert.match(types, /onCallBarPopoverHost\?\(host: HTMLElement \| null\): void;/);
  assert.match(types, /onToggleAudioMenu\?\(kind: "mic" \| "output", origin\?: PopoverOrigin\): void;/);
  assert.match(types, /onToggleSoundboard\?\(origin\?: PopoverOrigin\): void;/);
  assert.match(workspace, /const popoverHost = fullscreenPopoverHost \?\? \(popoverOrigin === "call" \? callBarPopoverHost : null\);/);
  assert.match(workspace, /const dockPopover = \(node: React\.ReactNode\) => popoverHost \? createPortal\(node, popoverHost\) : node;/);
  assert.match(workspace, /const dockPopoverPlacement = popoverHost \? "left-1\/2 -translate-x-1\/2" : "left-2 !bottom-16 !mb-0";/);
  assert.match(workspace, /function toggleQuickAudioMenu\(kind: "mic" \| "output", origin: PopoverOrigin = "dock"\)/);
  assert.match(workspace, /function toggleSoundboardPanel\(origin: PopoverOrigin = "dock"\)/);
  assert.match(workspace, /\{quickAudioMenu === "mic" && dockPopover\(<div className=\{`voice-quick-menu absolute bottom-full \$\{dockPopoverPlacement\}/);
  assert.match(workspace, /\{quickAudioMenu === "output" && dockPopover\(<div className=\{`voice-quick-menu absolute bottom-full \$\{dockPopoverPlacement\}/);
  assert.match(workspace, /\{soundboardOpen && dockPopover\(<SoundboardPopover className=\{dockPopoverPlacement\}/);
  assert.doesNotMatch(workspace, /createPortal\([^)]*document\.body/);
  // fechar ao clicar fora continua por classe, independente de onde o portal colocou o popover
  assert.match(workspace, /if \(soundboardOpen && !target\.closest\("\.soundboard-popover, \.soundboard-trigger"\)\) setSoundboardOpen\(false\);/);
  assert.match(workspace, /onToggleAudioMenu=\{toggleQuickAudioMenu\} soundboardOpen=\{soundboardOpen\} onToggleSoundboard=\{toggleSoundboardPanel\} onFullscreenPopoverHost=\{setFullscreenPopoverHost\} onCallBarPopoverHost=\{setCallBarPopoverHost\}/);
});

test("modal de transmissão segue o fluxo em dois passos: fonte e configurações", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const shareDialog = await readFile(new URL("frontend/app/room-client/screen-share-dialog.tsx", root), "utf8");
  const dialog = await readFile(new URL("frontend/app/ui/dialog.tsx", root), "utf8");

  // a lógica de captura fica em room-client; o modal só recebe estado e ações
  assert.match(room, /import \{ ScreenShareDialog \} from "\.\/room-client\/screen-share-dialog"/);
  assert.match(room, /onStart: \(\) => \{ if \(desktopSelectedSource\) void startDesktopGameCapture\(desktopSelectedSource, desktopQuality, desktopFps\); \}/);
  assert.match(room, /onStop: \(\) => void stopCurrentScreen\(true\), onBrowserFallback: \(\) => void shareScreen\(\)/);
  assert.match(room, /useState<"screen" \| "window">\("window"\)/, "abre em Aplicativos por padrão");
  assert.doesNotMatch(room, /Transmitir para \$\{channel\.name\}/);

  // montado só enquanto aberto: reabrir sempre volta ao passo 1
  assert.match(shareDialog, /if \(!props\.open\) return null;/);
  assert.match(shareDialog, /useState<"sources" \| "settings">\("sources"\)/);

  // passo 1 (desktop): abas Aplicativos/Telas, atualizar e grade que avança ao clicar
  assert.match(shareDialog, /title="Compartilhar tela"/);
  assert.match(shareDialog, /\[\{ value: "window", label: "Aplicativos" \}, \{ value: "screen", label: "Telas" \}\]/);
  assert.match(shareDialog, /role="tab" aria-selected=\{desktop\.tab === tab\.value\}/);
  assert.match(shareDialog, /aria-label="Atualizar lista"/);
  assert.match(shareDialog, /aria-label=\{`Transmitir \$\{source\.processName\}/);
  assert.match(shareDialog, /onClick=\{\(\) => \{ desktop\.onSelect\(key\); setStep\("settings"\); \}\}/);
  assert.match(shareDialog, />Usar captura do navegador<\/button>/);

  // passo 2: voltar, fonte escolhida, canal, resolução/fps em chips e "Ao vivo"
  assert.match(shareDialog, /title="Configurações da transmissão" headerStart=\{<IconButton size="sm" aria-label="Voltar para as fontes"/);
  assert.match(shareDialog, />Transmitindo<\/h2>/);
  assert.match(shareDialog, />Alterar<\/Button>/);
  assert.match(shareDialog, />Sala de voz</);
  assert.match(shareDialog, /<ChipGroup label="Resolução" options=\{QUALITY_OPTIONS\} value=\{desktop\.quality\}/);
  assert.match(shareDialog, /<ChipGroup label="Taxa de quadros" options=\{DESKTOP_FPS_OPTIONS\} value=\{desktop\.fps\}/);
  assert.match(shareDialog, /aria-pressed=\{option\.value === value\}/);
  assert.match(shareDialog, /desktop\.starting \? "Iniciando…" : "Ao vivo"/);
  assert.match(shareDialog, /Parar transmissão<\/Button>/);
  assert.match(dialog, /\{headerStart && <div className="absolute left-4 top-3">\{headerStart\}<\/div>\}/);

  // web: o seletor do navegador substitui o passo 1; perfil e fps viram chips
  assert.match(shareDialog, /\{ value: "clarity", label: "Nitidez"/);
  assert.match(shareDialog, /\{ value: "game", label: "Jogo"/);
  assert.match(shareDialog, /<ChipGroup label="Perfil" options=\{PROFILE_OPTIONS\} value=\{web\.profile\}/);
  assert.match(shareDialog, /\[\{ value: 30, label: "30 FPS" \}, \{ value: 60, label: "60 FPS" \}\]/);
  assert.match(shareDialog, /Transmitir o som também/);
  assert.match(shareDialog, /onClick=\{web\.onShare\}><RiBroadcastFill className="h-4 w-4" \/> Ao vivo<\/Button>/);
  assert.doesNotMatch(shareDialog, /<Select/, "perfil e fps não usam mais select");

  // toda superfície com par claro/escuro, sem hex fixo
  assert.doesNotMatch(shareDialog, /#[0-9a-f]{3,6}\b/i);
  assert.match(shareDialog, /bg-stone-100 [^"]*dark:bg-white\/5/);
});

test("popover de conexão mostra o gráfico de ping: histórico, ping médio, último ping e perda", async () => {
  const popover = await readFile(new URL("frontend/app/workspace-client/connection-stats-popover.tsx", root), "utf8");
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  assert.match(popover, /PING_HISTORY_MS = 5 \* 60 \* 1000/);
  assert.match(popover, /<polyline[^>]*className="stroke-brand-500 dark:stroke-brand-400"/);
  assert.match(popover, /Ping médio/);
  assert.match(popover, /Último ping/);
  assert.match(popover, /Perda de pacotes/);
  assert.doesNotMatch(popover, /#[0-9a-f]{3,6}\b/i, "cores só por token");
  // amostra mesmo com o popover fechado, para o gráfico já abrir com histórico
  assert.match(workspace, /window\.setInterval\(refresh, connectionStatsOpen \? 2000 : 5000\)/);
  assert.match(workspace, /<ConnectionStatsPopover stats=\{connectionStats\}/);
});

test("grade da chamada: quadradinhos 16:9 de participantes e transmissões, com foco no player de sempre", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const grid = await readFile(new URL("frontend/app/room-client/call-grid.tsx", root), "utf8");
  const layout = await readFile(new URL("frontend/app/room-client/call-grid-layout.ts", root), "utf8");
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  const types = await readFile(new URL("frontend/app/room-client/types.ts", root), "utf8");
  const design = await readFile(new URL(".claude/docs/design-system.md", root), "utf8");

  // tamanho calculado (pura, testada em call-grid-layout.test.mjs) a partir do ResizeObserver, faixa travada em colunas × quadradinho
  assert.match(layout, /export function bestGridLayout\(count: number, width: number, height: number, gap = CALL_GRID_GAP/);
  assert.match(grid, /new ResizeObserver\(/);
  assert.match(grid, /observer\.disconnect\(\)/);
  assert.match(layout, /export function fitCallGrid\(count: number, width: number, height: number, minWidth = CALL_TILE_MIN_WIDTH, soloMaxWidth = CALL_SOLO_MAX_WIDTH\)/);
  assert.match(grid, /className="flex flex-wrap content-center justify-center" style=\{\{ gap: fit\.gap, width: fit\.columns \* fit\.tileWidth \+ \(fit\.columns - 1\) \* fit\.gap \}\}/);
  // quadradinho: rounded-lg, avatar no centro, pílula de nome, anel de fala com token da marca (nunca verde de terceiros), "Ao vivo" em tela
  assert.match(grid, /group @container relative block aspect-video overflow-hidden rounded-\[10px\]/);
  assert.match(grid, /bg-black\/60/);
  // anel de fala de 3 px na cor de "disponível" no avatar e na borda do quadradinho (data-speaking), transição de 0,2 s
  assert.match(grid, /shadow-lg transition-shadow duration-150 \$\{speaking \? "ring-\[3px\] ring-white\/90" : ""\}`\}/);
  assert.match(grid, /data-speaking=\{speaking \|\| undefined\}/);
  // tocando som do soundboard: anel azul, distinto do de fala e com prioridade sobre ele, e anunciado no rótulo
  assert.match(layout, /playingSound\?: boolean/);
  assert.match(grid, /transition-shadow duration-150 \$\{playingSound \? "ring-\[3px\] ring-sound-400" : speaking && !avatarOnly \? "ring-\[3px\] ring-white\/90"/);
  assert.match(grid, /\$\{playingSound \? ", tocando som" : ""\}/);
  assert.match(workspace, /playingSound: soundboardPlayingIds\.includes\(member\.userId\)/);
  assert.match(workspace, /memberPlayingSound \? "ring-2 ring-sound-400 ring-offset-2 ring-offset-stone-100 dark:ring-offset-stone-900" : memberSpeaking/);
  assert.match(workspace, /speaking: speakingUserIds\.includes\(member\.userId\) && !member\.muted && !member\.outputMuted/);
  assert.doesNotMatch(grid, /#(?:23a55a|3ba55c|5865f2)/i);
  assert.match(grid, />Ao vivo</);
  // véu do hover: "Assistir" (fonte), "Destacar" (participante sem webcam) ou "Soltar" (o destaque)
  assert.match(grid, /\{selected \? <><RiUnpinFill className="h-4 w-4" \/>Soltar<\/> : avatarOnly \? <><RiPushpinFill className="h-4 w-4" \/>Destacar<\/> : "Assistir"\}/);
  assert.match(grid, /<RiMicOffFill/);
  assert.match(grid, /const TILE_SURFACE = "bg-stone-900";/);
  // mídia só por srcObject, nada de stream novo nem backend
  assert.match(grid, /video\.srcObject = stream;/);
  assert.doesNotMatch(grid, /RTCPeerConnection|api\(|fetch\(/);
  // painel: grade quando aberto sem foco, player intacto (só escondido) quando ampliado, faixa sem a fonte ampliada
  // pedido de "Assistir" em andamento abre o player em "Conectando…", não a grade
  assert.match(room, /const callGridActive = callGridOpen && isConnectedToVoice && !focusedBroadcast && !liveWatchActive && !pinnedTile && callTiles\.length > 0;/);
  // clicar na sala de voz abre a grade (entrando ou já conectado)
  assert.match(room, /showCallGrid: \(\) => setCallGrid\(true\),/);
  assert.equal(workspace.match(/roomRef\.current\?\.showCallGrid\(\);/g)?.length, 2);
  // e clicar numa sala de texto mostra a sala de texto
  assert.match(room, /closeCallView: closeBroadcastPanel,/);
  // (2026-11-09) assistindo algo, a sala de texto leva a fonte para o miniplayer; sem nada, igual a fechar
  assert.match(workspace, /function selectText\(target: Channel\) \{[^}]*roomRef\.current\?\.minimizeCallView\(\);/);
  assert.match(room, /if \(!sourceId \|\| !isConnectedToVoice\) \{ closeBroadcastPanel\(\); return; \}/);
  assert.match(room, /const broadcastOpen = focusedBroadcast \|\| liveWatchActive \|\| callGridActive \|\| Boolean\(pinnedTile\);\s*\/\/[^\n]*\n\s*const broadcastActive = broadcastOpen && !callViewMinimized;/);
  assert.match(room, /className="player-shell relative min-h-\[340px\] flex-1 overflow-hidden rounded-xl bg-black" hidden=\{callGridActive\}/);
  // (2026-10-30) "⋯" por participante abre o menu de volume do workspace; sozinho na chamada, a dica "Convide amigos" ocupa uma vaga
  assert.match(room, /\{callGridActive && \(!streamsOnly \|\| gridTiles\.length > 0\) && <CallGrid tiles=\{gridTiles\} streamsOnly=\{streamsOnly\} connectingUserId=\{splitConnectingUserId\} onSelect=\{selectGridTile\} onStopWatching=\{stopWatchingBroadcast\} controllerFor=\{tileController\} onShowOverflow=\{enterCallFocus\} localUserId=\{user\.id\} onParticipantMenu=\{onOpenParticipantMenu \?/);
  assert.match(room, /const aloneInCall = callGridActive && callTiles\.length === 1 && callTiles\[0\]\.kind === "participant";/);
  // (2026-12-20) o cartão tracejado saiu: sozinho, dois botões pequenos acima da barra (Convidar, Escolher atividade)
  assert.doesNotMatch(room, /call-invite-tile|Convide amigos/);
  assert.match(room, /\{aloneInCall && \(onInviteToCall \|\| \(isCurrentVoiceChannel && !syncSession\)\) && <div className=\{`call-empty-actions /);
  // auto-esconder (2026-12-20): cabeçalho, botões de convite e barra deslizam juntos; no Tailwind 4 translate-y é a
  // propriedade translate, então a transição precisa listar translate (com transform o movimento pulava)
  assert.match(room, /const STAGE_CHROME_MOTION = "transition-\[opacity,translate\] duration-\[250ms\] ease-\[cubic-bezier\(0\.23,1,0\.32,1\)\]/);
  assert.equal((room.match(/\$\{STAGE_CHROME_MOTION\} \$\{callStageHidden \? "pointer-events-none -?translate-y-3 opacity-0"/g) ?? []).length, 3);
  assert.doesNotMatch(room, /transition-\[opacity,transform\] [^"`]*\$\{callStageHidden/);
  assert.match(room, /onClick=\{onInviteToCall\}><RiUserAddFill className="h-4 w-4" \/>Convidar<\/button>/);
  assert.match(grid, /className="call-tile-menu absolute right-2 top-2 /);
  assert.match(grid, /style=\{avatarOnly && tile\.kind === "participant" \? \{ backgroundColor: participantTileColor\(tile\.participant\.userId, tile\.participant\.accentColor\) }/);
  assert.match(workspace, /onOpenParticipantMenu=\{openParticipantMenu\}/);
  // palco: cabeçalho sobreposto com convidar e o chat como painel lateral; o cabeçalho normal some
  assert.match(room, /<header className=\{`call-stage-header absolute inset-x-0 top-0 z-\[8\] flex h-12/);
  assert.ok(room.includes("{ id: \"invite\", label: \"Convidar para a sala de voz\", icon: <RiUserAddFill />, onSelect: onInviteToCall }"));
  assert.match(room, /hidden=\{broadcastActive\}>/);
  assert.match(grid, /<li key=\{tile\.id\} className="shrink-0" style=\{\{ width: tileWidth, height \}\}><CallTile tile=\{tile\} onSelect=\{onSelect\} onStopWatching=\{onStopWatching\} controller=\{controllerFor\?\.\(tile\)\} avatarSize="md"/);
  // voltar para a grade: botão no cabeçalho e Esc (fora da tela cheia e de campos de texto)
  assert.match(room, /aria-label="Ver em grade" title="Ver em grade \(Esc\)"><RiLayoutGridFill/);
  assert.match(room, /function showCallGrid\(\) \{ cancelLiveWatch\(\); selectFallbackSource\(\); setCallGrid\(true\); \}/);
  assert.match(room, /function setCallGrid\(open: boolean\) \{ callGridOpenRef\.current = open; setCallGridOpen\(open\); setPinnedTileId\(""\); \}/);
  assert.match(room, /const onEscapeToGrid = useEffectEvent\(\(\) => showCallGrid\(\)\);/);
  assert.match(room, /event\.key !== "Escape" \|\| event\.defaultPrevented \|\| document\.fullscreenElement/);
  assert.match(room, /aria-label="Ver chamada em grade"/);
  // grade aberta não é roubada pela auto-seleção ao publicar tela/webcam; sair da voz fecha a grade
  assert.equal((room.match(/if \(!selectedViewRef\.current && !callGridOpenRef\.current\) selectLocalBroadcast/g) ?? []).length, 3);
  // derrubar a malha (reconexão, troca de sala) não fecha a grade: fora da voz ela só some (isConnectedToVoice)
  assert.match(room, /setSelectedBroadcastId\(""\);\s*clearRemoteScreen\(\);/);
  // roster vem do workspace (fala/mudo/avatar), o próprio usuário pelo estado local
  assert.match(types, /callParticipants\?: CallGridParticipant\[\];/);
  assert.match(workspace, /speaking: localSpeaking && !voiceMuted, muted: voiceMuted, deafened: outputMuted/);
  assert.equal((workspace.match(/callParticipants=\{callParticipants\}/g) ?? []).length, 2);
  assert.match(design, /Grade da chamada/);
});

test("cargos de servidor, lista de membros e sair ao lado do tema (2026-10-30)", async () => {
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  const memberList = await readFile(new URL("frontend/app/workspace-client/member-list.tsx", root), "utf8");
  const memberRoles = await readFile(new URL("frontend/app/workspace-client/member-roles.tsx", root), "utf8");
  const settings = await readFile(new URL("frontend/app/workspace-client/server-roles-settings.tsx", root), "utf8");
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const program = await backendHostSource();
  const database = await readFile(new URL("backend/Data/Database.cs", root), "utf8");
  // sair: mesmo IconButton de 32 dos headerActions, logo depois do tema, chamando o logout existente
  assert.match(workspace, /<RiMoonFill className="h-5 w-5" \/>\}<\/IconButton>\s*\{\/\*[^*]*\*\/\}\s*<IconButton size="sm" className="logout-trigger [^"]*" onClick=\{onLogout\} aria-label="Sair" title="Sair"><RiLogoutBoxRFill className="h-5 w-5" \/><\/IconButton>/);
  // lista: título 12 caixa alta com padding 24 8 4 16, linha de 42 com raio 4, offline a 35% sem ponto, nome na cor do cargo
  assert.match(memberList, /pb-1 pl-4 pr-2 pt-6 text-xs font-semibold leading-4 text-stone-500/);
  assert.match(memberList, /flex h-\[42px\] w-full items-center gap-3 rounded-md/);
  assert.match(memberList, /online \? "" : "opacity-60/);
  assert.match(memberList, /\{online && <i className=\{`absolute -bottom-0\.5 -right-0\.5 h-2\.5 w-2\.5 rounded-full ring-2 ring-stone-100/);
  assert.match(memberList, /style=\{color \? \{ color \} : undefined\}/);
  assert.match(workspace, /<MemberList members=\{members\} roles=\{serverRoles\}/);
  // cartão de perfil: pílulas com × e "+" só para quem gerencia
  assert.match(memberRoles, /canManage\s*\? <button type="button"[^\n]*onClick=\{\(\) => onUnassign\(role\.id\)\} aria-label=\{`Remover o cargo \$\{role\.name\}`\}/);
  assert.match(memberRoles, /aria-label="Adicionar cargo"/);
  assert.match(workspace, /canManage=\{canManageServer\}/);
  // configurações: criar/editar/reordenar/excluir com confirmação, interruptor de separar na lista
  assert.match(settings, /Mostrar separadamente na lista de membros/);
  assert.match(settings, /role="switch" aria-checked=\{draft\.hoist\}/);
  assert.match(settings, /\/api\/servers\/\$\{serverId\}\/roles\/order/);
  assert.match(settings, /Excluir o cargo <b/);
  // chat: nome do autor na cor do cargo mais alto
  assert.match(room, /className="chat-message-author [^"]*" style=\{author\?\.roleColor \? \{ color: author\.roleColor \} : undefined\}/);
  // backend: tabelas acrescentadas no fim, rotas protegidas por dono/admin e aviso pelo hub
  assert.match(database, /CREATE TABLE IF NOT EXISTS server_roles \(/);
  assert.match(database, /CREATE TABLE IF NOT EXISTS server_member_roles \(/);
  assert.match(program, /ServerRoleRules\.CanManage\(ownerId\.Value, user\.Id, user\.Role == "admin"\)/);
  assert.match(program, /"roles_changed", new \{ serverId \}/);
  assert.match(workspace, /type === "roles_changed"/);
});
