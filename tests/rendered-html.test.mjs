import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);

test("renders the account gate", async () => {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);
  const response = await worker.fetch(
    new Request("http://localhost/", { headers: { accept: "text/html" } }),
    { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
    { waitUntil() {}, passThroughOnException() {} },
  );
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.match(html, /Concord/);
  assert.match(html, /Consultando o servidor/);
  assert.match(response.headers.get("content-security-policy") ?? "", /wss:\/\/backend-concord-chat-production\.up\.railway\.app/);
  assert.match(response.headers.get("content-security-policy") ?? "", /wss:\/\/backend-concord-chat-homologacao\.up\.railway\.app/);
  assert.match(response.headers.get("content-security-policy") ?? "", /wasm-unsafe-eval/);
  assert.match(response.headers.get("content-security-policy") ?? "", /frame-src https:\/\/www\.youtube\.com https:\/\/www\.youtube-nocookie\.com/);
  assert.match(response.headers.get("content-security-policy") ?? "", /script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob: https:\/\/www\.youtube\.com/);
});

test("recuperação de senha usa token opaco, resposta não enumerável e encerra sessões antigas", async () => {
  const account = await readFile(new URL("app/page.tsx", root), "utf8");
  const apiClient = await readFile(new URL("app/api-client.ts", root), "utf8");
  const models = await readFile(new URL("backend/Models.cs", root), "utf8");
  const database = await readFile(new URL("backend/Database.cs", root), "utf8");
  const email = await readFile(new URL("backend/EmailSender.cs", root), "utf8");
  const program = await readFile(new URL("backend/Program.cs", root), "utf8");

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
  assert.match(account, /Esqueci minha senha/);
  assert.match(account, /Confirmar nova senha/);
  assert.match(account, /As senhas não coincidem/);
  assert.match(apiClient, /"\/api\/auth\/forgot-password", "\/api\/auth\/reset-password"/);
});

test("keeps provider credentials outside the app and enables screen audio", async () => {
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  const account = await readFile(new URL("app/page.tsx", root), "utf8");
  const workspace = await readFile(new URL("app/workspace-client.tsx", root), "utf8");
  const backend = await readFile(new URL("backend/Program.cs", root), "utf8");
  const communities = await readFile(new URL("backend/Database.Communities.cs", root), "utf8");
  const signaling = await readFile(new URL("backend/VoiceSignaling.cs", root), "utf8");
  const packageJson = await readFile(new URL("package.json", root), "utf8");
  assert.doesNotMatch(room, /paramountplus\.com\/br/);
  assert.match(room, /share-modal-body/);
  assert.match(room, /getDisplayMedia/);
  assert.match(room, /audio: shareAudio \? displayAudioConstraints\(supportedAudioConstraints\) : false/);
  assert.match(room, /frameRate: \{ ideal: 30, max: 30 \}/);
  assert.match(room, /isConcordDesktop\(\)/);
  assert.match(room, /capture-source-grid/);
  assert.match(room, /source\.kind === desktopTab/);
  assert.match(room, /capture-tab/);
  assert.match(room, /capture-pill/);
  assert.match(room, /capture-preview/);
  assert.match(room, /ensureConcordDesktopBridge/);
  assert.match(room, /startDesktopGameCapture/);
  assert.match(room, /stopGameCapture/);
  assert.match(account, /api\/auth\/register/);
  assert.match(account, /api\/admin\/approve/);
  assert.match(workspace, /Parar transmissão de tela/);
  assert.match(workspace, /history\.pushState/);
  assert.match(workspace, /addEventListener\("popstate"/);
  assert.match(room, /changeMicrophone/);
  assert.match(workspace, /api\/servers/);
  assert.match(workspace, /server-inbox-trigger/);
  assert.match(workspace, /serverInboxItems/);
  assert.match(workspace, /aria-controls="server-inbox-panel"/);
  assert.match(workspace, /workspaceMode === "friends" && server.*setWorkspaceMode\("servers"\).*setDirectId\(""\)/s);
  assert.match(workspace, /serverMenuOpen && !target\.closest\("\.server-inbox-panel, \.server-inbox-trigger"\)/);
  assert.match(workspace, /Criar sala/);
  assert.match(workspace, /Salas de texto/);
  assert.match(workspace, /Salas de voz/);
  assert.match(workspace, /deleteTarget\.kind === "server" \? "Remover servidor\?" : deleteTarget\.kind === "channel" \? "Remover sala\?" : "Desfazer amizade\?"/);
  assert.match(workspace, /Remover sala de texto/);
  assert.match(workspace, /Remover sala de voz/);
  assert.match(workspace, /Remover definitivamente/);
  assert.match(workspace, /server\.ownerId === user\.id \|\| user\.role === "admin"/);
  assert.match(workspace, /target\?\.serverId \?\? \(serverId \|\| result\.servers\[0\]\?\.id \|\| ""\)/);
  assert.match(room, /echoCancellation: settings\.echoCancellation/);
  assert.match(room, /usesNativeNoiseSuppression\(settings\.noiseSuppression\)/);
  assert.match(room, /autoGainControl: settings\.autoGainControl/);
  assert.match(workspace, /api\/voice\/presence/);
  assert.match(workspace, /voice-tree-members/);
  assert.match(workspace, /voice-dock/);
  assert.match(workspace, /Entrar com microfone mudo/);
  assert.match(workspace, /Entrar com som mudo/);
  assert.match(workspace, /Configurações pessoais/);
  assert.match(workspace, /Desligado/);
  assert.match(workspace, /Padrão/);
  assert.match(workspace, /Forte/);
  assert.match(workspace, /Não altera filmes nem transmissões\./);
  assert.match(workspace, /concord-voice-settings/);
  assert.match(workspace, /applyVoiceSettings/);
  assert.match(workspace, /Mutar microfone/);
  assert.match(workspace, /Mutar som/);
  assert.match(room, /setOutputMuted/);
  assert.match(room, /broadcast-panel/);
  assert.match(room, /hidden=\{!broadcastActive\}/);
  assert.match(room, /chatOpenDuringBroadcast \? "Ocultar chat" : "Abrir chat"/);
  assert.match(room, /broadcastActive && chatOpenDuringBroadcast \? " broadcast-chat-open"/);
  assert.match(room, /vote_result/);
  assert.match(room, /playback_state/);
  assert.match(room, /applyPlaybackState/);
  assert.match(room, /Retomar vídeo/);
  assert.match(room, /screen_state/);
  assert.match(room, /signal-ticket/);
  assert.match(room, /new WebSocket/);
  assert.match(room, /stun:stun\.cloudflare\.com:3478/);
  assert.match(room, /stun:stun\.l\.google\.com:19302/);
  assert.match(room, /scheduleReconnect/);
  assert.match(room, /createOffer\(\{ iceRestart: true \}\)/);
  assert.match(room, /ice_candidate/);
  assert.match(room, /removeTrack/);
  assert.doesNotMatch(room, /Conclua Conectar amigo/);
  assert.doesNotMatch(room, /Conectar amigo/);
  assert.match(room, /voiceMeshAudiosRef/);
  assert.match(room, /Ativar voz/);
  assert.match(room, /Áudio remoto da transmissão/);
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
  assert.match(room, /event\.code === 4004/);
  assert.match(workspace, /onVoiceChannelUnavailable/);
  assert.match(signaling, /targetSessionId/);
  assert.match(signaling, /peer_left/);
  assert.doesNotMatch(packageJson, /livekit/i);
  assert.match(room, /voiceMeshPeersRef/);
  assert.match(room, /RnnoiseWorkletNode/);
  assert.match(room, /rnnoise_simd\.wasm\?url/);
  assert.match(room, /createDynamicsCompressor/);
  assert.match(room, /destination\.channelCount = 1/);
  assert.match(room, /compressor\.channelCount = 1/);
  assert.match(room, /STRONG_GATE_THRESHOLD_DB/);
  assert.match(room, /gate\.gain\.setTargetAtTime/);
  assert.match(room, /disposeVoiceSuppressor/);
  const shareScreenSource = room.slice(room.indexOf("async function shareScreen"), room.indexOf("async function stopSharing"));
  assert.doesNotMatch(shareScreenSource, /createVoiceSuppressor|microphoneConstraints/, "o áudio da tela não pode passar pelos filtros de voz");
  const suppressorSource = room.slice(room.indexOf("async function createVoiceSuppressor"), room.indexOf("function workletUrl"));
  assert.match(suppressorSource, /highPass\.frequency\.value = MIC_HIGHPASS_HZ/);
  assert.match(suppressorSource, /proximityCut\.frequency\.value = MIC_PROXIMITY_CUT_HZ/);
  assert.match(suppressorSource, /presenceBoost\.frequency\.value = MIC_PRESENCE_HZ/);
  assert.ok(
    suppressorSource.indexOf("source.connect(highPass)") < suppressorSource.indexOf('settings.noiseSuppression === "strong"'),
    "o corte de rumble e proximidade precisa valer para todos os perfis, não só o forte",
  );
  assert.match(room, /async function tuneMicEncoding\(sender: RTCRtpSender\)/);
  assert.match(room, /parameters\.encodings\[0\]\.maxBitrate = MIC_MAX_BITRATE_BPS/);
  assert.match(room, /void tuneMicEncoding\(micSender\)/);
});

test("emite TURN temporário somente pelo backend autenticado", async () => {
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  const rtcConfig = await readFile(new URL("app/room-client/rtc-config.ts", root), "utf8");
  const backend = await readFile(new URL("backend/Program.cs", root), "utf8");
  const turnService = await readFile(new URL("backend/CloudflareTurnService.cs", root), "utf8");
  const frontendEnv = await readFile(new URL(".env.example", root), "utf8");

  assert.match(backend, /CloudflareTurnService/);
  assert.match(backend, /api\/voice\/\{channelId:guid\}\/ice-servers/);
  assert.match(room, /safeTurnServers/);
  assert.match(room, /turnExpiresAt/);
  assert.match(room, /peer\.setConfiguration\(forcedRelay \? \{ \.\.\.nextConfig, iceTransportPolicy: "relay" \} : nextConfig\)/);
  assert.match(rtcConfig, /\{ urls: "stun:stun\.cloudflare\.com:3478" \}[\s\S]*\{ urls: "stun:stun\.l\.google\.com:19302" \}/);
  assert.match(room, /iceServers: \[publicStunServers\[0\], \.\.\.turnServers, \.\.\.publicStunServers\.slice\(1\)\]/);
  assert.match(rtcConfig, /const urls = \[udp, secureTcp \?\? plainTcp\]/);
  assert.doesNotMatch(rtcConfig, /stun[1-4]\.l\.google\.com|stun01\.sipphone|stun\.ekiga|stunserver\.org/);
  assert.match(turnService, /CLOUDFLARE_TURN_KEY_ID/);
  assert.match(turnService, /CLOUDFLARE_TURN_API_TOKEN/);
  assert.match(turnService, /generate-ice-servers/);
  assert.doesNotMatch(frontendEnv, /CLOUDFLARE_TURN|TURN_API_TOKEN/);
  assert.doesNotMatch(room, /CLOUDFLARE_TURN|TURN_API_TOKEN/);
});

test("toca eventos da sala, separa a tarja e controla o volume da tela", async () => {
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  const rtcConfig = await readFile(new URL("app/room-client/rtc-config.ts", root), "utf8");
  const workspace = await readFile(new URL("app/workspace-client.tsx", root), "utf8");
  const sounds = await readFile(new URL("app/ui-sounds.ts", root), "utf8");
  const styles = await readFile(new URL("app/globals.css", root), "utf8");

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

  assert.match(room, /<\/div>\s*<div className="stream-statusbar">/);
  assert.doesNotMatch(styles, /\.stream-spec\s*\{[^}]*position:\s*absolute/);
  assert.match(room, /aria-label=\{syncSession \? "Volume local do player sincronizado"/);
  assert.match(room, /screenAudioRef\.current\.volume = next/);
  assert.match(room, /remoteTrackStreamsRef/);
  assert.match(room, /pendingRemoteAudioTimersRef/);
  assert.match(room, /audio\.srcObject = new MediaStream\(tracks\)/);
  assert.match(room, /screenAudioRef\.current\.play\(\)/);
  assert.match(room, /syncPlayer\.volume = screenVolumeRef\.current/);
  assert.match(room, /syncPlayer\.muted = screenVolumeRef\.current === 0/);
  assert.match(room, /syncPlaybackExpected\(\)/);
  assert.ok(
    room.indexOf('broadcastWire({ type: "screen_state", active: true })', room.indexOf("async function shareScreen")) <
      room.indexOf("for (const [sessionId, peer]", room.indexOf("async function shareScreen")),
    "o receptor deve saber da tela antes de receber a nova faixa de áudio",
  );
  assert.match(room, /toggleMediaAudio/);
  assert.match(room, /player-watermark/);
});

test("republica a tela após reconexão e remove presença abandonada", async () => {
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  const workspace = await readFile(new URL("app/workspace-client.tsx", root), "utf8");
  const backend = await readFile(new URL("backend/Program.cs", root), "utf8");
  const signaling = await readFile(new URL("backend/VoiceSignaling.cs", root), "utf8");
  const styles = await readFile(new URL("app/globals.css", root), "utf8");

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
      workspace.indexOf('api("/api/voice/presence", { method: "DELETE"', workspace.indexOf("async function leaveVoice")),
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
  assert.match(signaling, /AddSeconds\(-6\)/);
  assert.match(signaling, /room\.TryRemove\(ticket\.SessionId/);
  assert.match(styles, /grid-template-rows:minmax\(0,1fr\) auto/);
  assert.match(styles, /\.channel-scroll \{[^}]*overflow-y:auto/);
  assert.match(workspace, /onClick=\{toggleMicrophoneControl\}/);
  assert.match(workspace, /onClick=\{toggleOutputControl\}/);
  assert.match(workspace, /void \(activeVoicePrivate \? endPrivateCall\(\) : leaveVoice\(\)\)/);
  assert.match(workspace, /from "@remixicon\/react"/);
  assert.match(workspace, /RiMicOffFill/);
  assert.match(workspace, /RiVolumeMuteFill/);
  assert.match(workspace, /RiPhoneFill className="h-4 w-4 rotate-\[135deg\]"/);
  assert.match(workspace, /mediaState\.camera \? <RiVideoOnFill className="h-5 w-5" \/> : <RiVideoOffFill className="h-5 w-5" \/>/);
  assert.match(workspace, /toggleScreenShare\(\)\}><RiCastFill className="h-5 w-5" \/>/);
  assert.match(workspace, /toggleSyncSession\(\)\}><RiMovieFill className="h-5 w-5" \/>/);
  assert.match(workspace, /toggleQuickNoiseSuppression\(\)\}><RiVoiceprintFill className="h-5 w-5" \/>/);
  assert.doesNotMatch(workspace, /dock-mic|dock-speaker|dock-hangup/);
  assert.match(room, /HdDisplay/);
  assert.match(room, /RiFullscreenFill/);
  assert.doesNotMatch(workspace, /lucide-react|@phosphor-icons|iconoir-react/);
  assert.doesNotMatch(room, /lucide-react|@phosphor-icons|iconoir-react/);
  assert.match(room, /showViewerControls && <div className="[^"]*" aria-label="Controles locais do espectador">/);
  assert.doesNotMatch(room, /showLocalMediaControls/);
  assert.match(room, /displayAudioConstraints\(supportedAudioConstraints\)/);
  assert.match(room, /windowAudio: shareAudio \? "window" : "exclude"/);
  assert.match(room, /stoppedBroadcastsRef\.current\.add\(broadcastId\)/);
  assert.match(room, /item\.stream\.active \|\| item\.stream\.getVideoTracks\(\)\.every/);
  assert.match(room, /previousKey\.startsWith\(`\$\{senderSessionId\}:`\)/);
  assert.match(room, /removeRemoteBroadcastsByOwner\(senderSessionId, data\.kind, data\.streamId\)/);
  assert.match(room, /!selectedViewRef\.current && !syncSessionRef\.current/);
  assert.match(room, /presence_update", level, muted, outputMuted/);
  assert.match(workspace, /onClick=\{\(\) => void openProfile\(member\.userId\)\} aria-label=\{`Ver perfil de/);
  assert.match(workspace, /aria-label="Áudio totalmente mutado"/);
  assert.match(workspace, /if \(next\) \{\s*roomRef\.current\?\.setMuted\(true\)/);
  assert.match(signaling, /outputMuted/);
  assert.match(signaling, /type = "presence_state"/);
  assert.match(signaling, /TrySendAsync/);
  assert.ok((signaling.match(/await TrySendAsync\(peer/g) ?? []).length >= 2, "entrada e saída não podem falhar por causa de outro socket encerrado");
  assert.match(workspace, /concord-mark\.png/);
});

test("mantém servidores privados e libera chat somente depois da amizade", async () => {
  const workspace = await readFile(new URL("app/workspace-client.tsx", root), "utf8");
  const backend = await readFile(new URL("backend/Program.cs", root), "utf8");
  const database = await readFile(new URL("backend/Database.cs", root), "utf8");
  const communities = await readFile(new URL("backend/Database.Communities.cs", root), "utf8");
  const direct = await readFile(new URL("backend/Database.Direct.cs", root), "utf8");

  assert.match(database, /CREATE TABLE IF NOT EXISTS server_members/);
  assert.match(database, /CREATE TABLE IF NOT EXISTS friend_requests/);
  assert.match(communities, /JOIN server_members m ON m\.server_id=s\.id/);
  assert.match(direct, /friend_requests f WHERE f\.status='accepted'/);
  assert.match(backend, /MapPost\("\/api\/servers\/\{serverId:guid\}\/invites"/);
  assert.match(backend, /MapPost\("\/api\/invites\/\{token\}\/accept"/);
  assert.match(backend, /MapPatch\("\/api\/profile"/);
  assert.match(workspace, /api\/friends\/requests/);
  assert.match(workspace, /api\/invites\/\$\{encodeURIComponent\(invite\)\}\/accept/);
  assert.match(workspace, /public-profile-card/);
  assert.match(workspace, /avatarUrl: profileUser\.avatarUrl/);
});

test("separa @nome imutável do nome de exibição e avisa novas solicitações", async () => {
  const account = await readFile(new URL("app/page.tsx", root), "utf8");
  const workspace = await readFile(new URL("app/workspace-client.tsx", root), "utf8");
  const backend = await readFile(new URL("backend/Program.cs", root), "utf8");
  const database = await readFile(new URL("backend/Database.cs", root), "utf8");
  const social = await readFile(new URL("backend/Database.Social.cs", root), "utf8");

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

test("notifica menções válidas e oferece autocomplete por membros da conversa", async () => {
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  const workspace = await readFile(new URL("app/workspace-client.tsx", root), "utf8");
  const backend = await readFile(new URL("backend/Program.cs", root), "utf8");
  const database = await readFile(new URL("backend/Database.cs", root), "utf8");
  const notifications = await readFile(new URL("backend/Database.Notifications.cs", root), "utf8");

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
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  const rtcConfig = await readFile(new URL("app/room-client/rtc-config.ts", root), "utf8");
  const quality = await readFile(new URL("app/screen-quality.ts", root), "utf8");

  // a matemática do orçamento vive em screen-quality.ts e tem teste próprio em
  // screen-quality.test.mjs; aqui só se garante que o componente está ligado nela
  assert.match(room, /from "\.\/screen-quality"/);
  assert.match(room, /screenEncodingFor\(peerCount, fractionLost, screenProfileRef\.current, screenTargetFpsRef\.current\)/);
  assert.match(room, /outgoing\.maxBitrate = encoding\.maxBitrate/);
  assert.match(room, /outgoing\.scaleResolutionDownBy = Math\.max\(encoding\.scaleResolutionDownBy, warmupScaleFor\(warmupElapsed\)\)/);
  assert.match(room, /outgoing\.networkPriority = "high"/);
  assert.match(room, /parameters\.degradationPreference = warmupElapsed < WARMUP_MS \|\| desktopGameCaptureActiveRef\.current/);
  assert.match(room, /maxFramerate = encoding\.maxFramerate/);
  assert.match(quality, /game \? "maintain-framerate" : "maintain-resolution"/);

  // tela otimizada para movimento, não para texto; áudio fora do processamento de voz
  assert.match(room, /contentHint = desktopGameCaptureActiveRef\.current \|\| screenProfileRef\.current === "game" \? "motion" : "detail"/);
  assert.match(room, /contentHint = "music"/);

  // os dois perfis aparecem na interface e a escolha persiste neste navegador
  assert.match(room, /Máxima nitidez — até 8 Mbps/);
  assert.match(room, /Jogo do Windows — áudio isolado, até 4,5 Mbps/);
  assert.match(room, /concord-screen-profile/);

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
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  const rtcConfig = await readFile(new URL("app/room-client/rtc-config.ts", root), "utf8");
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
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  const css = await readFile(new URL("app/globals.css", root), "utf8");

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
  assert.match(room, /local-media-controls/);
  assert.match(room, /toggleMediaAudio/);
  assert.match(room, /togglePlayerFullscreen/);
  assert.match(room, /togglePictureInPicture/);
  assert.match(room, /const viewingSyncSession = Boolean\(syncSession && selectedBroadcastId === "sync"\)/);
  assert.match(room, /const viewingRemoteBroadcast = Boolean\(selectedRemoteBroadcast\)/);
  assert.match(room, /const showViewerControls = watchingBroadcast;/);
  assert.match(room, /const playerControlsAutoHide = showViewerControls && !\(viewingSyncSession && conductingSyncSession\)/);
  assert.match(room, /playerControlsTimerRef[\s\S]*setPlayerControlsVisible\(false\)/);
  assert.match(room, /onPointerMove=\{revealPlayerControls\}/);
  assert.match(room, /auto-hide[\s\S]*is-hidden/);
  assert.match(css, /\.player-controlbar\.auto-hide\.is-hidden[^}]*opacity:0[^}]*pointer-events:none/);
  assert.match(css, /\.chat-first-content\.has-broadcast:not\(\.broadcast-chat-open\) \{ overflow:hidden/);
  assert.match(css, /\.has-broadcast \.broadcast-grid[^}]*overflow-x:auto[^}]*grid-auto-flow:column/);
  assert.match(css, /\.has-broadcast \.broadcast-panel \.retro-video \{ object-position:center center/);
  assert.match(room, /else if \(lastSyncRef\.current && !lastSyncRef\.current\.paused\)/);

  // URL sincronizada e WebRTC vivem em players distintos. Assim uma nova
  // transmissão não desmonta nem reinicia o filme que já estava em andamento.
  assert.match(room, /const streamVideoRef = useRef<HTMLVideoElement>\(null\)/);
  assert.match(room, /ref=\{videoRef\}[\s\S]*ref=\{streamVideoRef\}/);
  assert.doesNotMatch(room, /videoRef\.current\.srcObject = (?:stream|item\.stream)/);
  assert.match(room, /function selectSyncView\(\)/);
  assert.match(room, /function selectBroadcast\(item: RemoteBroadcast\)/);
  assert.match(room, /<SourceTile label=\{`Sessão — \$\{syncSession\.mediaTitle\}`\}/);

  // o heartbeat precisa parar ao encerrar e no desmonte
  assert.ok((room.match(/stopSyncHeartbeat\(\)/g) ?? []).length >= 3, "stopSyncHeartbeat faltando em algum caminho");
});

test("Watch Together do YouTube reaproveita o protocolo genérico de sincronia sem quebrar o player de URL direta", async () => {
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  const playbackSync = await readFile(new URL("app/playback-sync.ts", root), "utf8");
  const css = await readFile(new URL("app/globals.css", root), "utf8");
  const worker = await readFile(new URL("worker/index.ts", root), "utf8");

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
  assert.match(room, /kind\?: SyncKind/);
  assert.match(room, /type SyncKind = "video" \| "youtube"/);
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

  assert.match(css, /\.youtube-sync-player \{/);
});

test("mantém as fontes independentes, elimina transmissões fantasmas e organiza as ferramentas do chat", async () => {
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  const css = await readFile(new URL("app/globals.css", root), "utf8");
  const signaling = await readFile(new URL("backend/VoiceSignaling.cs", root), "utf8");

  assert.match(room, /const stoppedBroadcastsRef = useRef\(new Set<string>\(\)\)/);
  assert.match(room, /function upsertRemoteBroadcast\(incoming: RemoteBroadcast\)/);
  assert.match(room, /item\.userId === incoming\.userId && item\.kind === incoming\.kind/);
  assert.match(room, /function commitRemoteBroadcasts\(next: RemoteBroadcast\[\]\)/);
  assert.match(room, /remoteBroadcastsRef\.current = next;\s*setRemoteBroadcasts\(next\)/);
  assert.match(room, /function discardRemoteBroadcastResources[\s\S]*item\.stream\.getTracks\(\)\.forEach\(\(track\) => track\.stop\(\)\)/);
  assert.match(room, /item\.userId === senderUserId && item\.kind === data\.kind/);
  assert.match(room, /function removeRemoteBroadcast\(broadcastId: string\)/);
  assert.match(room, /function removeRemoteBroadcastsByOwner\(sessionId: string, kind: "screen" \| "camera", streamId = ""\)/);
  assert.match(room, /sendSignal\(\{ type: "media_stop", kind: "screen", streamId \}\)/);
  assert.match(room, /sendSignal\(\{ type: "media_stop", kind: "camera", streamId: stream\.id \}\)/);
  assert.match(signaling, /if \(type == "media_stop"\)/);
  assert.match(signaling, /senderSessionId = sender\.SessionId/);
  assert.match(room, /function selectFallbackSource\(/);
  assert.match(room, /event\.track\.addEventListener\("ended"/);
  assert.match(room, /event\.track\.kind === "video"\) \{\s*removeRemoteBroadcast\(broadcastId\)/);
  assert.match(room, /remoteBroadcasts\.filter\(\(item\) => item\.id !== selectedBroadcastId\)\.map\(\(item\) => <MediaTile key=\{item\.id\}/);
  assert.match(room, /if \(selectedViewRef\.current === incoming\.id \|\| replacesSelected\) selectBroadcast/);
  assert.doesNotMatch(room, /if \(\(!selectedViewRef\.current && !syncSessionRef\.current\) \|\| selectedViewRef\.current === incoming\.id/);
  assert.match(room, /pendingLiveWatchRef/);
  assert.match(room, /watchLive: requestLiveWatch/);
  assert.match(workspace, /Entrar na voz sozinho não inicia nenhum player/);
  assert.match(room, /function selectFallbackSource\(\) \{[\s\S]*setSelectedBroadcastId\(""\)/);
  assert.match(room, /audio\.muted = screenVolumeRef\.current === 0 \|\| selectedViewRef\.current === "sync"/);

  // Par que cai (ou fecha a aba sem avisar via media_state) precisa liberar a
  // faixa remota, senão o quadradinho na matriz pode reter o último quadro.
  assert.match(room, /function removeVoicePeer\(sessionId: string\)[\s\S]*for \(const item of remoteBroadcastsRef\.current\) if \(item\.sessionId === sessionId\) discardRemoteBroadcastResources\(item\);[\s\S]*commitRemoteBroadcasts\(remainingBroadcasts\);/);

  assert.match(room, /chatMediaTab === "gifs"/);
  assert.match(room, /chatMediaTab === "stickers"/);
  assert.match(room, /chatMediaTab === "emoji"/);
  assert.match(room, /Buscar figurinha/);
  assert.match(room, /\+ Criar figurinha/);
  assert.match(css, /\.chat-composer>\.media-picker \{[\s\S]*?position: absolute;/);
  assert.match(css, /\.media-picker-tabs \{/);
  assert.match(css, /\.sticker-picker-grid \{ min-height:0; flex:1; overflow-y:auto; display:grid!important; \}/);
  assert.match(css, /\.media-picker \.sticker-picker-grid \{[\s\S]*?grid-template-columns: repeat\(auto-fill,minmax\(72px,1fr\)\) !important;/);
});

test("oferece múltiplas telas, webcam, conversas privadas e mídia no chat", async () => {
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  const mediaTile = await readFile(new URL("app/room-client/media-tile.tsx", root), "utf8");
  const workspace = await readFile(new URL("app/workspace-client.tsx", root), "utf8");
  const program = await readFile(new URL("backend/Program.cs", root), "utf8");
  const database = await readFile(new URL("backend/Database.cs", root), "utf8");
  const direct = await readFile(new URL("backend/Database.Direct.cs", root), "utf8");
  const worker = await readFile(new URL("worker/index.ts", root), "utf8");
  const mediaProxy = await readFile(new URL("backend/MediaProxyService.cs", root), "utf8");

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
  assert.match(room, /const alternativeBroadcastCount =/);
  assert.match(room, /alternativeBroadcastCount > 0 && <div className="broadcast-grid"/);
  assert.match(room, /remoteBroadcasts\.filter\(\(item\) => item\.id !== selectedBroadcastId\)\.map/);
  assert.match(room, /screenStreamRef\.current && selectedBroadcastId !== "local-screen"/);
  assert.match(mediaTile, /function MediaTile/);
  assert.match(room, /Webcam publicada/);
  assert.match(room, /messageScope === "direct"/);
  assert.match(room, /mediaKind: "sticker"/);
  assert.match(room, /complete-emoji-picker/);
  assert.match(workspace, /Chats privados/);
  assert.match(workspace, /fora da chamada/);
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
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  const workspace = await readFile(new URL("app/workspace-client.tsx", root), "utf8");
  const roomTypes = await readFile(new URL("app/room-client/types.ts", root), "utf8");

  assert.match(roomTypes, /watchLive\(userId: string, kind: "screen" \| "camera" \| "sync"\): void/);
  assert.match(roomTypes, /getLivePreview\(userId: string, kind: "screen" \| "camera"\): MediaStream \| null/);
  assert.match(room, /const pendingLiveWatchRef/);
  assert.match(room, /watchLive: requestLiveWatch/);
  assert.match(room, /getLivePreview/);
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
  const workspace = await readFile(new URL("app/workspace-client.tsx", root), "utf8");
  const sounds = await readFile(new URL("app/ui-sounds.ts", root), "utf8");
  const program = await readFile(new URL("backend/Program.cs", root), "utf8");
  const database = await readFile(new URL("backend/Database.cs", root), "utf8");
  const direct = await readFile(new URL("backend/Database.Direct.cs", root), "utf8");

  assert.match(workspace, /> Amigos/);
  assert.match(workspace, /workspaceMode === "friends"/);
  assert.match(workspace, /private-call-stage/);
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
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  const mediaCdn = await readFile(new URL("app/room-client/media-cdn.ts", root), "utf8");
  const apiClient = await readFile(new URL("app/api-client.ts", root), "utf8");
  const program = await readFile(new URL("backend/Program.cs", root), "utf8");
  const storage = await readFile(new URL("backend/CloudflareR2Service.cs", root), "utf8");
  const giphy = await readFile(new URL("backend/GiphyGifService.cs", root), "utf8");
  const frontendEnv = await readFile(new URL(".env.example", root), "utf8");
  const backendEnv = await readFile(new URL("backend/.env.example", root), "utf8");

  assert.match(program, /api\/media\/upload/);
  assert.match(program, /api\/media\/import/);
  assert.match(program, /CurrentUser/);
  assert.match(room, /new FormData\(\)/);
  assert.match(room, /persistMediaUrl\(attachment\)/);
  assert.match(room, /persistMediaUrl\(stickerUrl\.trim\(\)\)/);
  assert.match(room, /persistMediaUrl\(sticker\.url\)/);
  assert.match(room, /Buscar no Giphy/);
  assert.match(room, /ChatMediaTab = "gifs" \| "stickers" \| "emoji"/);
  assert.match(room, /className="retro-chat-form chat-composer"/);
  assert.match(room, /uploadMedia\(file, "message"\)/);
  assert.match(room, /Imagem pronta para enviar/);
  assert.match(room, /GIF_DISCOVERY_TERMS/);
  assert.match(room, /api\/gifs\/featured/);
  assert.match(mediaCdn, /NEXT_PUBLIC_MEDIA_CDN_URL/);
  assert.match(mediaCdn, /resolveDisplayedMediaUrl\(url, MEDIA_CDN_URL, API_URL\)/);
  assert.match(room, /\/api\/gifs\/search\?q=/);
  assert.match(room, /Powered by GIPHY/);
  assert.match(room, /className="direct-chat-toolbar"/);
  assert.match(room, /direct-message-search/);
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

  assert.match(frontendEnv, /NEXT_PUBLIC_MEDIA_CDN_URL=/);
  assert.doesNotMatch(frontendEnv, /ACCESS_KEY|SECRET_ACCESS_KEY/);
  for (const variable of ["CLOUDFLARE_R2_ACCOUNT_ID", "CLOUDFLARE_R2_ACCESS_KEY_ID", "CLOUDFLARE_R2_SECRET_ACCESS_KEY", "CLOUDFLARE_R2_BUCKET", "CLOUDFLARE_R2_PUBLIC_URL", "GIPHY_API_KEY"]) {
    assert.match(backendEnv, new RegExp(variable));
  }
});

test("abre o endereço e já chama o seletor, mantendo a escolha com o navegador", async () => {
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");

  // campo de endereço genérico: qualquer site, não só um serviço fixo
  assert.match(room, /openAndShare/);
  assert.match(room, /id="share-url"/);
  assert.match(room, /Abrir e transmitir/);

  // window.open só aceita http(s): javascript:/data: executariam código na origem
  assert.match(room, /url\.protocol === "http:" \|\| url\.protocol === "https:"/);
  assert.match(room, /normalizeShareUrl/);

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
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");

  // perfil Jogo inverte a orientação padrão: tela inteira é mais confiável
  // que guia/janela específica para trazer o áudio de jogos
  assert.match(room, /shareProfile === "game" \? \{ displaySurface: "window" \} : \{\}/);
  assert.match(room, /shareProfile === "game" && <small className="profile-help game-capture-note"><b>Jogo fora do navegador:<\/b>/);
  assert.match(room, /Tela inteira<\/b> é o fallback, mas inclui Discord/);

  // o aviso de falta de áudio fica específico quando a captura foi por
  // janela\/aplicativo, que é onde o Chrome mais falha em trazer o loopback
  const shareScreenSource = room.slice(room.indexOf("async function shareScreen"), room.indexOf("async function stopSharing"));
  assert.match(shareScreenSource, /getVideoTracks\(\)\[0\]\?\.getSettings\(\)\.displaySurface/);
  assert.match(shareScreenSource, /displaySurface === "window" \|\| displaySurface === "application"/);
  assert.match(shareScreenSource, /if \(shareAudio && !capturedAudio\)/);
  assert.match(shareScreenSource, /stream\.getTracks\(\)\.forEach\(\(track\) => track\.stop\(\)\)/);
  assert.match(shareScreenSource, /O navegador não conseguiu isolar o áudio desta janela/);
});

test("mantém o compositor visível, organiza mídia no dock e oferece tema e datas", async () => {
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  const workspace = await readFile(new URL("app/workspace-client.tsx", root), "utf8");
  const sounds = await readFile(new URL("app/ui-sounds.ts", root), "utf8");
  const css = await readFile(new URL("app/globals.css", root), "utf8");

  assert.match(room, /chat-day-separator/);
  assert.match(room, /formatMessageDay\(item\.createdAt\)/);
  assert.match(room, /playUiSound\("message"\)/);
  assert.match(room, /toggleScreenShare\(\): void/);
  assert.match(room, /toggleSyncSession\(\): void/);
  assert.match(workspace, /aria-label="Ações da chamada"/);
  assert.match(workspace, /activeVoiceChannelId \? "bg-emerald-50/);
  assert.match(workspace, /activeVoiceChannelId && <><div className="flex items-center gap-2 px-3 py-2">/);
  assert.match(workspace, /Monitor/);
  assert.match(workspace, /Video/);
  assert.match(workspace, /Clapperboard/);
  assert.match(workspace, /data-theme=\{theme\}/);
  assert.match(workspace, /concord-theme/);
  assert.match(sounds, /"message": \{ tones:/);
  assert.match(css, /\.primary-chat>\.chat-log \{/);
  assert.match(css, /\.community-shell\[data-theme="dark"\]/);
  assert.match(css, /grid-template-columns: repeat\(auto-fill,minmax\(46px,1fr\)\)/);
  assert.match(css, /\.channel-list footer\.voice-dock \{[\s\S]*?align-content: end;/);
  assert.match(css, /\.chat-composer \{ padding: 16px 18px 12px; \}/);
});

test("presença geral usa atividade real por sessão e expira sem heartbeat", async () => {
  const workspace = await readFile(new URL("app/workspace-client.tsx", root), "utf8");
  const models = await readFile(new URL("backend/Models.cs", root), "utf8");
  const database = await readFile(new URL("backend/Database.cs", root), "utf8");
  const social = await readFile(new URL("backend/Database.Social.cs", root), "utf8");
  const communities = await readFile(new URL("backend/Database.Communities.cs", root), "utf8");
  const program = await readFile(new URL("backend/Program.cs", root), "utf8");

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
  assert.match(workspace, /navigator\.sendBeacon\(`\$\{API_URL\}\/api\/presence\/leave\?sessionId=/);
  // A lista de membros aberta não faz mais poll a cada 4s: refreshMembers é
  // guardada por membersOpen e é chamada quando o hub de workspace empurra
  // "members_changed" (ex.: alguém mudou de status), não por um timer.
  assert.match(workspace, /async function refreshMembers\(\) \{\s*if \(!membersOpen \|\| !server\) return;/);
  assert.doesNotMatch(workspace, /window\.setInterval\(refresh, 4000\)/);
  assert.match(program, /await realtime\.PushToUsersAsync\(await db\.ListFellowServerMemberIdsAsync\(user\.Id, ct\), "members_changed"\)/);
  assert.match(social, /JOIN effective_user_presence p ON p\.user_id=u\.id/);
  assert.match(communities, /JOIN effective_user_presence p ON p\.user_id=u\.id/);
});

test("hub de tempo real de workspace substitui o polling REST por eventos empurrados", async () => {
  const workspace = await readFile(new URL("app/workspace-client.tsx", root), "utf8");
  const program = await readFile(new URL("backend/Program.cs", root), "utf8");
  const workspaceRealtime = await readFile(new URL("backend/WorkspaceRealtime.cs", root), "utf8");
  const signaling = await readFile(new URL("backend/VoiceSignaling.cs", root), "utf8");
  const rosterBridge = await readFile(new URL("backend/VoiceRosterBridge.cs", root), "utf8");
  const social = await readFile(new URL("backend/Database.Social.cs", root), "utf8");
  const notifications = await readFile(new URL("backend/Database.Notifications.cs", root), "utf8");
  const direct = await readFile(new URL("backend/Database.Direct.cs", root), "utf8");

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
  const css = await readFile(new URL("app/globals.css", root), "utf8");

  assert.match(css, /--layer-picker:400/);
  assert.match(css, /--layer-popover:600/);
  assert.match(css, /--layer-notifications:700/);
  assert.match(css, /--layer-modal:1000/);
  assert.match(css, /--layer-urgent-modal:1100/);
  assert.match(css, /--layer-toast:1200/);
  assert.match(css, /\.channel-list\s*\{[\s\S]*?overflow:visible/);
  assert.match(css, /\.retro-modal\s*\{\s*z-index:var\(--layer-modal\)/);
  assert.match(css, /\.incoming-call-modal\s*\{\s*z-index:var\(--layer-urgent-modal\)/);
});

test("usa um único cabeçalho de sala com ícone contextual", async () => {
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");

  assert.match(room, /channel\.kind === "text" \? "#" : <Volume2/);
  assert.match(room, /activeVoiceChannelId \? \(micMuted \? "VOZ — MUDO" : `P2P/);
  assert.doesNotMatch(room, /<div className="window-title"><span>\{channel\.kind === "text"/);
  assert.match(room, /<span className="truncate text-sm">\{channel\.name\}<\/span>/);
});

test("separa entrada na voz da abertura do chat da sala", async () => {
  const workspace = await readFile(new URL("app/workspace-client.tsx", root), "utf8");
  const css = await readFile(new URL("app/globals.css", root), "utf8");
  const enterVoice = workspace.slice(workspace.indexOf("async function enterVoice"), workspace.indexOf("async function connectPrivateVoice"));

  assert.match(enterVoice, /activeVoiceChannelId === target\.id[\s\S]*?selectVoiceChat\(target\);[\s\S]*?return;[\s\S]*?primeUiSounds\(\)/);
  assert.match(workspace, /className="channel-chat"[\s\S]*?onClick=\{\(\) => selectVoiceChat\(item\)\}/);
  assert.match(workspace, /aria-label=\{`Abrir chat da sala \$\{item\.name\}`\}/);
  assert.match(css, /\.channel-row>\.channel-chat/);
});

test("permite redimensionar a lista de canais sem acender a remoção ao passar pela sala", async () => {
  const workspace = await readFile(new URL("app/workspace-client.tsx", root), "utf8");
  const css = await readFile(new URL("app/globals.css", root), "utf8");

  assert.match(workspace, /CHANNEL_LIST_MIN_WIDTH = 248/);
  assert.match(workspace, /CHANNEL_LIST_MAX_WIDTH = 480/);
  assert.match(workspace, /className="channel-list-resizer" role="slider"/);
  assert.match(workspace, /localStorage\.setItem\(CHANNEL_LIST_WIDTH_KEY/);
  assert.match(css, /grid-template-columns: var\(--channel-list-width, 328px\) minmax\(0, 1fr\)/);
  assert.match(css, /\.channel-list-resizer \{[^}]*cursor: col-resize;/);
  assert.doesNotMatch(css, /\.channel-row:hover>\.channel-delete,/);
});

test("mantém ações de canais consistentes e mostra apenas conversas privadas abertas", async () => {
  const workspace = await readFile(new URL("app/workspace-client.tsx", root), "utf8");
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  const css = await readFile(new URL("app/globals.css", root), "utf8");

  assert.doesNotMatch(workspace, /social\.friends\.filter\(\(friend\) => !directConversations\.some/);
  assert.match(workspace, /Abra uma conversa pela tela Amigos para ela aparecer aqui\./);
  assert.doesNotMatch(workspace, /className=\{`direct-call-button \$\{isCurrentCall \? "active" : ""\}`\}/);
  assert.match(workspace, /onStartPrivateCall=\{privateCall \? undefined : \(\) => void startPrivateCall\(direct\)\}/);
  assert.match(room, /onStartPrivateCall && <button[^>]+aria-label=\{`Ligar para/);
  assert.match(css, /\.channel-row>\.channel-delete,[\s\S]*?\.channel-row>\.channel-invite \{ color: var\(--text-muted\); opacity: \.82; \}/);
  assert.match(css, /\.voice-dock-status \.presence-avatar>i \{ right: 3px; bottom: 2px; \}/);
});

test("usa o mesmo workspace amplo para editar perfis de usuário e servidor", async () => {
  const workspace = await readFile(new URL("app/workspace-client.tsx", root), "utf8");
  const css = await readFile(new URL("app/globals.css", root), "utf8");

  assert.match(workspace, /settings-modal user-settings-modal/);
  assert.match(workspace, /settings-modal server-settings-modal/);
  assert.match(workspace, /settings-dialog app-form server-profile-form/);
  assert.match(workspace, /className="settings-nav server-settings-nav"/);
  assert.match(workspace, /className="settings-section-intro"/);
  assert.match(workspace, /className="profile-preview user-profile-preview"/);
  assert.match(workspace, /className="profile-preview server-profile-preview"/);
  assert.match(workspace, /className="profile-preview-cover"/);
  assert.match(css, /grid-template-columns: minmax\(280px,1fr\) 320px;/);
  assert.match(css, /grid-template-areas:[\s\S]*?"intro preview"[\s\S]*?"accent preview"/);
  assert.match(css, /\.profile-preview-cover \{[\s\S]*?aspect-ratio: 3 \/ 1;/);
  assert.match(css, /\.server-profile-preview \.profile-preview-cover \{ aspect-ratio: 4 \/ 1; \}/);
});

test("fecha sobreposições fora do conteúdo e reinicia a busca de mídia", async () => {
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  const workspace = await readFile(new URL("app/workspace-client.tsx", root), "utf8");
  const css = await readFile(new URL("app/globals.css", root), "utf8");

  for (const source of [room, workspace]) {
    const modalOpenings = source.match(/<div className="retro-modal[^>]*>/g) ?? [];
    assert.ok(modalOpenings.length > 0);
    for (const opening of modalOpenings) assert.match(opening, /onPointerDown=/);
  }
  assert.match(room, /function closeMediaPicker\(\)/);
  assert.match(room, /setMediaSearch\(""\)/);
  assert.match(room, /setGifQuery\(""\)/);
  assert.match(room, /setGifResults\(\[\]\)/);
  assert.match(room, /document\.addEventListener\("pointerdown", dismissFloatingPanels, true\)/);
  assert.match(workspace, /\.notification-panel, \.notification-bell/);
  assert.match(workspace, /\.own-profile-popover, \.own-profile-trigger/);
  assert.match(css, /\.private-workspace\.has-private-call \.chat-composer>\.media-picker[\s\S]*?position:fixed/);
});

test("preserva a foto do perfil pessoal perfeitamente circular", async () => {
  const css = await readFile(new URL("app/globals.css", root), "utf8");

  assert.match(css, /\.own-profile-identity>\.presence-avatar>\.profile-avatar[\s\S]*?width:68px/);
  assert.match(css, /\.own-profile-identity>\.presence-avatar>\.profile-avatar[\s\S]*?height:68px/);
  assert.match(css, /\.own-profile-identity>\.presence-avatar>\.profile-avatar[\s\S]*?aspect-ratio:1/);
  assert.match(css, /\.own-profile-identity>\.presence-avatar>\.profile-avatar>img[\s\S]*?object-fit:cover/);
});

test("abre o perfil pelo autor e persiste reações de emoji e figurinha", async () => {
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  const workspace = await readFile(new URL("app/workspace-client.tsx", root), "utf8");
  const models = await readFile(new URL("backend/Models.cs", root), "utf8");
  const database = await readFile(new URL("backend/Database.cs", root), "utf8");
  const reactions = await readFile(new URL("backend/Database.Reactions.cs", root), "utf8");
  const program = await readFile(new URL("backend/Program.cs", root), "utf8");
  const css = await readFile(new URL("app/globals.css", root), "utf8");

  assert.match(room, /className="chat-message-author"/);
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
  assert.match(css, /\.message-reaction-picker[\s\S]*?position:fixed/);
});

test("não confunde sessão expirada com senha incorreta e oferece caminho de volta ao login", async () => {
  const apiClient = await readFile(new URL("app/api-client.ts", root), "utf8");
  const account = await readFile(new URL("app/page.tsx", root), "utf8");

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
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  const workspace = await readFile(new URL("app/workspace-client.tsx", root), "utf8");
  const emojiPicker = await readFile(new URL("app/complete-emoji-picker.tsx", root), "utf8");
  const css = await readFile(new URL("app/globals.css", root), "utf8");

  for (const source of [room, workspace]) assert.doesNotMatch(source, />Fechar<\/button>/);
  const modalCloseButtons = [...room.matchAll(/className="window-title">.*?<\/div>/g), ...workspace.matchAll(/className="window-title">.*?<\/div>/g)];
  assert.ok(modalCloseButtons.length > 0);
  assert.match(css, /\.retro-modal \.window-title button\.modal-close \{/);

  assert.doesNotMatch(emojiPicker, /Theme\.AUTO/);
  assert.match(emojiPicker, /function readAppTheme\(\)/);
  assert.match(emojiPicker, /useState<Theme>\(\(\) => readAppTheme\(\)\)/);
  assert.match(emojiPicker, /MutationObserver/);

  assert.doesNotMatch(workspace, /--voice-level/);
  assert.match(css, /@keyframes voice-talking-pulse/);
  assert.match(css, /\.voice-tree-members>div\.talking \.voice-member-avatar:before/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\n {2}\.voice-tree-members>div\.talking \.voice-member-avatar:before/);

  assert.match(css, /\.danger-button \{ border: 1px solid #7a382f !important; border-radius: var\(--form-radius, 4px\); background: var\(--danger\) !important;/);
  assert.match(css, /\.delete-symbol \{ width: 44px; height: 44px; margin: 0 auto 4px; border: 1px solid #b98f89; border-radius: 5px; background: var\(--signal-soft\); color: var\(--danger\);/);
});

test("atualiza a fala em tempo real e mantém o destaque somente ao redor do avatar", async () => {
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  const workspace = await readFile(new URL("app/workspace-client.tsx", root), "utf8");
  const css = await readFile(new URL("app/globals.css", root), "utf8");

  assert.match(room, /timestamp - lastActivitySentRef\.current > 80/);
  assert.match(room, /broadcastVoiceActivity\(visibleLevel, micMutedRef\.current, outputMutedRef\.current\)/);
  assert.match(room, /function broadcastVoiceActivity\(level: number, muted: boolean, outputMuted: boolean\) \{/);
  assert.match(room, /broadcastWire\(\{ type: "voice_activity", level, muted, outputMuted \}\)/);
  assert.match(room, /data\.type === "voice_activity"/);
  assert.match(room, /onVoicePresenceUpsert\(voiceMemberFromPeer\(updated\)\)/);
  assert.match(room, /startMicrophoneMeter\(capturedStream, nextSuppressor\?\.context\)/);
  assert.match(room, /analyser\.getFloatTimeDomainData\(samples\)/);
  assert.match(room, /Math\.round\(\(decibels \+ 58\) \* 2\.5\)/);
  assert.match(room, /preferOpusAudioCodec\(peer\.getTransceivers\(\)\.find\(\(transceiver\) => transceiver\.sender === micSender\)\)/);
  assert.match(room, /codec\.mimeType\.toLowerCase\(\) === "audio\/opus"/);
  assert.match(workspace, /previousTalking === nextTalking/);
  assert.match(css, /\.voice-tree-members>div\.talking \{ background: transparent; color: inherit; font-weight: inherit; \}/);
  assert.match(css, /\.voice-tree-members>div\.talking \.voice-member-avatar \{ background: transparent; \}/);
  assert.match(css, /box-shadow: 0 0 0 2px rgba\(102,165,116,\.16\), 0 0 9px rgba\(102,165,116,\.48\);/);
});

test("favorita GIFs de verdade numa aba pessoal, vazia até o usuário marcar algo", async () => {
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");

  assert.doesNotMatch(room, /GIF_DISCOVERY_TERMS = \[\s*"Favoritos"/);
  assert.match(room, /const GIF_DISCOVERY_TERMS = \["GIFs em alta", "hello", "lol", "love", "happy birthday"\];/);
  assert.match(room, /const GIF_FAVORITES_KEY = "concord-gif-favorites";/);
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
  const css = await readFile(new URL("app/globals.css", root), "utf8");
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  const workspace = await readFile(new URL("app/workspace-client.tsx", root), "utf8");
  const program = await readFile(new URL("backend/Program.cs", root), "utf8");
  const database = await readFile(new URL("backend/Database.Communities.cs", root), "utf8");
  const models = await readFile(new URL("backend/Models.cs", root), "utf8");

  assert.match(css, /\.complete-emoji-picker input\[type="text"\] \{ color:#30322d!important; background-color:#fffdf7!important; \}/);
  assert.match(css, /community-shell\[data-theme="dark"\] \.complete-emoji-picker input\[type="text"\] \{ color:#efebe2!important; background-color:#171814!important; \}/);

  assert.doesNotMatch(room, /disabled=\{!activeVoiceChannelId\} onClick=\{\(\) => void copyInvite\(\)\}/);

  assert.match(program, /MapGet\("\/api\/servers\/\{serverId:guid\}\/members"/);
  assert.match(database, /ListServerMembersAsync/);
  assert.match(models, /record ServerMember\(/);
  assert.match(workspace, /async function openMembers\(\)/);
  assert.match(workspace, /api<\{ members: ServerMember\[\] \}>\(`\/api\/servers\/\$\{server\.id\}\/members`\)/);
  assert.match(workspace, /className="members-sidebar" id="server-members-panel"/);
  assert.doesNotMatch(workspace, /membersOpen && <div className="retro-modal social-modal"/);
});

test("moderniza upload de avatar/banner e move membros para a barra do canal", async () => {
  const workspace = await readFile(new URL("app/workspace-client.tsx", root), "utf8");
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  const css = await readFile(new URL("app/globals.css", root), "utf8");

  assert.match(workspace, /className="avatar-upload-trigger"/);
  assert.match(workspace, /className="avatar-upload-overlay" aria-hidden="true"/);
  assert.match(workspace, /className="banner-upload-trigger"/);
  assert.doesNotMatch(workspace, /className="profile-asset-actions"/);
  assert.match(css, /\.avatar-upload-trigger:hover \.avatar-upload-overlay, \.avatar-upload-trigger:focus-within \.avatar-upload-overlay \{ opacity: 1; \}/);

  assert.match(workspace, /onOpenMembers=\{\(\) => void openMembers\(\)\}/);
  assert.match(workspace, /membersPanelOpen=\{membersOpen\}/);
  assert.match(room, /className=\{`members-toolbar-button\$\{membersPanelOpen \? " active" : ""\}`\}/);
  assert.doesNotMatch(workspace, /className="server-switcher-actions"/);
  assert.match(css, /\.chat-toolbar-actions \.members-toolbar-button \{/);

  assert.match(room, /className="sync-vote-button"/);
  assert.match(room, /pauseSyncPlaybackFromVote/);
  assert.match(room, /Pausar a sessão sincronizada\?/);

  // criar e remover servidor ficam agrupados no painel "Servidores" (caixa de entrada; remover só pro dono)
  assert.match(workspace, /setServerMenuOpen\(false\); setDialog\("server"\)/);
  assert.match(workspace, /item\.server\.ownerId === user\.id && <button type="button" className="server-inbox-item-remove"/);

  assert.match(workspace, /server\?\.ownerId === user\.id \? openServerSettings : undefined/);
});

test("mostra ações no hover e persiste edição e resposta", async () => {
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  const models = await readFile(new URL("backend/Models.cs", root), "utf8");
  const database = await readFile(new URL("backend/Database.cs", root), "utf8");
  const communities = await readFile(new URL("backend/Database.Communities.cs", root), "utf8");
  const direct = await readFile(new URL("backend/Database.Direct.cs", root), "utf8");
  const program = await readFile(new URL("backend/Program.cs", root), "utf8");
  const css = await readFile(new URL("app/globals.css", root), "utf8");

  assert.match(room, /const QUICK_REACTIONS = \["❤️", "😂", "👍"\]/);
  assert.match(room, /className="message-hover-actions"/);
  assert.match(room, /startReply\(item\)/);
  assert.match(room, /startEditing\(item\)/);
  assert.match(room, /className="edited-marker"/);
  assert.match(room, /className="message-reply-reference"/);
  assert.match(room, /replyToMessageId: replyingTo\?\.id \?\? null/);
  assert.match(models, /record EditMessageRequest/);
  assert.match(models, /record MessageReply/);
  assert.match(database, /reply_to_message_id uuid NULL REFERENCES channel_messages/);
  assert.match(database, /reply_to_message_id uuid NULL REFERENCES direct_messages/);
  assert.match(communities, /EditMessageAsync/);
  assert.match(direct, /EditDirectMessageAsync/);
  assert.match(program, /MapPatch\("\/api\/channels\/\{channelId:guid\}\/messages\/\{messageId:guid\}"/);
  assert.match(program, /MapPatch\("\/api\/direct\/\{conversationId:guid\}\/messages\/\{messageId:guid\}"/);
  assert.match(css, /\.chat-log article:hover>\.message-hover-actions[\s\S]*?opacity:1/);
});

test("oferece emojis completos, digitação efêmera, áudio compacto e perfis ancorados", async () => {
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  const workspace = await readFile(new URL("app/workspace-client.tsx", root), "utf8");
  const program = await readFile(new URL("backend/Program.cs", root), "utf8");
  const r2 = await readFile(new URL("backend/CloudflareR2Service.cs", root), "utf8");
  const pkg = JSON.parse(await readFile(new URL("package.json", root), "utf8"));

  assert.equal(pkg.dependencies["emoji-picker-react"], "4.19.1");
  assert.match(room, /lazy\(\(\) => import\("\.\/complete-emoji-picker"\)\)/);
  assert.match(room, /audioBitsPerSecond: 24_000/);
  assert.match(room, /mediaKind: "audio"/);
  assert.match(room, /typingEndpoint/);
  assert.match(program, /api\/channels\/\{channelId:guid\}\/typing/);
  assert.match(program, /api\/direct\/\{conversationId:guid\}\/typing/);
  assert.match(r2, /"webm", "audio\/webm"/);
  assert.match(workspace, /profile-card-popover/);
  assert.match(workspace, /theme-icon-toggle/);
  assert.match(workspace, /channel-server-title.*editable/);
});

test("isola o seletor de emojis dos controles globais e evita popover cortado", async () => {
  const picker = await readFile(new URL("app/complete-emoji-picker.tsx", root), "utf8");
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  const css = await readFile(new URL("app/globals.css", root), "utf8");

  assert.match(picker, /height = "100%"/);
  assert.match(room, /const width = Math\.min\(360, window\.innerWidth - 20\)/);
  assert.match(room, /const estimatedHeight = Math\.min\(390, window\.innerHeight - 20\)/);
  assert.match(css, /\.message-reaction-picker \{[\s\S]*?height:min\(390px,calc\(100dvh - 20px\)\)/);
  assert.match(css, /\.retro-chat-form button:not\(\.EmojiPickerReact button\)/);
  assert.match(css, /\.retro-chat-form input:not\(\.EmojiPickerReact input\)/);
  assert.match(css, /--epr-search-input-height:40px/);
  assert.doesNotMatch(css, /\.complete-emoji-picker \.epr-category-nav \.epr-cat-btn/);
});

test("segunda passada de modernização dá profundidade, espaçamento e hierarquia real além de cantos arredondados", async () => {
  const css = await readFile(new URL("app/globals.css", root), "utf8");

  // sombra separando as camadas (sidebar/toolbar/composer), não só um filete de 1px
  assert.match(css, /\.channel-list \{ box-shadow: 2px 0 16px rgba\(20,19,16,\.1\); \}/);
  assert.match(css, /\.chat-toolbar \{ box-shadow: 0 2px 10px rgba\(20,19,16,\.14\); \}/);
  assert.match(css, /community-shell\[data-theme="dark"\] \.channel-list \{ box-shadow: 2px 0 16px rgba\(0,0,0,\.35\); \}/);

  // espaçamento revisado na sidebar, não só nos pontos tocados na rodada anterior
  assert.match(css, /\.channel-row>\.channel-primary \{ min-height: 42px; padding: 0 12px; gap: 11px; font-size: 13px; \}/);
  assert.match(css, /\.voice-tree-members>div \{[\s\S]*?min-height: 36px;[\s\S]*?padding: 5px 9px;[\s\S]*?gap: 8px;[\s\S]*?\}/);

  // hierarquia tipográfica: nome do autor mais perto do corpo, timestamp claramente secundário
  assert.match(css, /\.chat-message-author \{ font-size: 13px; letter-spacing: \.01em; \}/);
  assert.match(css, /\.chat-message-meta time \{ color: #a29d92; font-size: 9\.5px; letter-spacing: \.01em; \}/);

  // estados interativos com transição e foco visível em itens de lista/ícones
  assert.match(css, /\.icon-action:active:not\(:disabled\)/);
  assert.match(css, /\.channel-row>\.channel-primary:focus-visible, \.icon-action:focus-visible, \.chat-toolbar-actions button:focus-visible \{/);

  // popovers com o mesmo raio generoso dos modais, não outra geração de UI
  assert.match(css, /\.notification-panel, \.own-profile-popover, \.profile-card-popover, \.message-reaction-picker \{ border-radius: 10px; \}/);
});

test("busca vídeos do YouTube por dentro do Concord, com debounce e degradação graciosa sem a chave", async () => {
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  const css = await readFile(new URL("app/globals.css", root), "utf8");
  const program = await readFile(new URL("backend/Program.cs", root), "utf8");
  const service = await readFile(new URL("backend/YouTubeSearchService.cs", root), "utf8");
  const backendEnv = await readFile(new URL("backend/.env.example", root), "utf8");
  const worker = await readFile(new URL("worker/index.ts", root), "utf8");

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

  assert.match(css, /\.youtube-search-tile \{/);
  assert.match(css, /\.youtube-search-results \{/);
});

test("catálogo FilmesJr usa credenciais somente no backend e convive com URL direta", async () => {
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  const catalog = await readFile(new URL("app/room-client/catalog.tsx", root), "utf8");
  const css = await readFile(new URL("app/globals.css", root), "utf8");
  const program = await readFile(new URL("backend/Program.cs", root), "utf8");
  const service = await readFile(new URL("backend/FilmesJrCatalogService.cs", root), "utf8");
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
  assert.match(room, /onEnded=\{playNextFilmesJrEpisode\}/);
  assert.match(room, /filmesJrQueueRef\.current = \{ title, playbacks: ordered, currentIndex \}/);
  assert.match(room, /Próximo episódio: \$\{next\.label\}/);
  assert.match(room, /className="sync-source-tabs"/, "fontes alternativas devem ocupar abas em vez de blocos empilhados");
  assert.match(room, /catalogEpisodeName\(playback, index\)/, "episódios devem receber nomes legíveis");
  assert.match(catalog, /function CatalogArtwork/, "capas devem trocar automaticamente para uma fonte alternativa");
  assert.match(room, /src=\{displayedMediaUrl\(source\)\}/, "imagens externas do catálogo devem passar pelo proxy autenticado");
  assert.match(room, /className="player-now-playing"|className=\{`player-now-playing/, "player deve preservar título e contexto da mídia");
  assert.match(room, /hasNextFilmesJrEpisode/, "condutor deve poder avançar sem esperar o fim do episódio");
  assert.match(room, /aria-label="Mostrar episódios"/, "player de séries deve reabrir a lista de episódios");
  assert.match(room, /className="player-episodes-panel"/, "episódios devem abrir sobre o player sem sair da sessão");
  assert.match(room, /startFilmesJrPlayback\(filmesJrQueue\.title, playback\)/, "condutor deve poder trocar o episódio pela lista do player");
  assert.match(room, /id="sync-url"/, "link direto continua disponível");
  assert.doesNotMatch(room, /FILMESJR_(?:EMAIL|PASSWORD)/, "segredo não pode entrar no bundle do navegador");
  assert.match(css, /\.catalog-search-results \{/);
  assert.match(css, /\.catalog-detail-hero \{/);
  assert.match(css, /\.catalog-episode-row \{/);
  assert.match(css, /\.sync-player-dialog \.catalog-episode-main \{/);
  assert.match(css, /\.catalog-playbacks \{/);
  assert.match(css, /\.player-center-play \{/);
  assert.match(css, /\.player-episodes-panel \{/);
  assert.match(css, /\.player-episode-row\.current \{/);
  assert.match(css, /\.catalog-detail-artwork \{/);
  assert.match(css, /\.retro-modal>\.sync-player-dialog \{[^}]*position:relative/, "o fechar do detalhe deve ficar ancorado ao modal no mobile");
});

test("supressão de ruído forte por padrão, lista de amigos clicável, convite a servidor via amizade e prévia de convite", async () => {
  const voiceSettings = await readFile(new URL("app/voice-settings.ts", root), "utf8");
  const workspace = await readFile(new URL("app/workspace-client.tsx", root), "utf8");
  const program = await readFile(new URL("backend/Program.cs", root), "utf8");
  const social = await readFile(new URL("backend/Database.Social.cs", root), "utf8");
  const models = await readFile(new URL("backend/Models.cs", root), "utf8");
  const css = await readFile(new URL("app/globals.css", root), "utf8");

  // 1. supressão de ruído forte como padrão
  assert.match(voiceSettings, /noiseSuppression: "strong",/);

  // 2. lista de amigos aparece e chama startDirect (antes era código morto, sem gatilho de UI)
  assert.match(workspace, /className="friends-hub-list"/);
  assert.match(workspace, /friendsHubList\.map\(\(friend\) => <li key=\{friend\.id\}>[\s\S]*?onClick=\{\(\) => void startDirect\(friend\)\}/);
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
  assert.match(workspace, /api<\{ server: InvitePreviewServer \}>\(`\/api\/invites\/\$\{encodeURIComponent\(invite\)\}\/preview`/);
  assert.doesNotMatch(workspace, /const invite = hash\.get\("invite"\);\s*if \(invite\) \{\s*try \{\s*await api\(`\/api\/invites\/\$\{encodeURIComponent\(invite\)\}\/accept`/);
  assert.match(workspace, /function cancelPendingInvite\(\)/);
  assert.match(workspace, /async function confirmPendingInvite\(\)/);
  assert.match(workspace, /className="retro-modal invite-preview-modal"/);
  assert.match(css, /\.invite-preview-dialog \{/);
});

test("tela de Amigos em largura cheia (abas, busca, ativo agora) e gate com hold time contra clique de teclado", async () => {
  const workspace = await readFile(new URL("app/workspace-client.tsx", root), "utf8");
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  const voiceSettings = await readFile(new URL("app/voice-settings.ts", root), "utf8");

  // 1. abas da tela de Amigos: Disponível / Todos / Pendente / Adicionar amigo
  assert.match(workspace, /const \[friendsTab, setFriendsTab\] = useState<"online" \| "all" \| "pending">\("online"\)/);
  assert.match(workspace, /className="friends-hub-tabs" role="tablist"/);
  assert.match(workspace, />Disponível<\/button>/);
  assert.match(workspace, />Todos<\/button>/);
  assert.match(workspace, /onClick=\{\(\) => setFriendsTab\("pending"\)\}>Pendente/);
  assert.match(workspace, /className="friends-hub-add" onClick=\{\(\) => setPeopleOpen\(true\)\}/);
  // "Disponível" reaproveita presenceStatus === "online", já que o Concord não tem conceito de offline real
  assert.match(workspace, /social\.friends\.filter\(\(friend\) => friend\.presenceStatus === "online"\)/);

  // 2. busca client-side dentro da lista já carregada, sem endpoint novo
  assert.match(workspace, /const \[friendsFilter, setFriendsFilter\] = useState\(""\)/);
  assert.match(workspace, /id="friends-filter" value=\{friendsFilter\}/);
  assert.match(workspace, /const matchesFriendsFilter = \(person: \{ displayName: string; username: string \}\)/);

  // 3. lista de amigos em largura cheia com avatar, status, mensagem e menu de mais ações
  assert.match(workspace, /onClick=\{\(\) => void startDirect\(friend\)\}/);
  assert.match(workspace, /title="Enviar mensagem"/);
  assert.match(workspace, /MoreVertical/);
  assert.match(workspace, /function requestFriendRemoval\(friend: FriendSummary\)/);
  assert.match(workspace, /Remover amizade/);
  assert.match(workspace, /\{ kind: "friend"; id: string; name: string \}/);
  assert.match(workspace, /await api<void>\(`\/api\/friends\/\$\{deleteTarget\.id\}`, \{ method: "DELETE" \}\)/);

  // 4. coluna "Ativo agora" cruza voiceMembers (sala de voz) e privateCall (ligação privada); some em telas estreitas (lg:flex)
  assert.match(workspace, /<aside className="hidden w-64 shrink-0 flex-col gap-2 border-l border-stone-200 pl-4 lg:flex/);
  assert.match(workspace, /Ativo agora<\/h2>/);
  assert.match(workspace, /const activeFriends = useMemo\(\(\) => social\.friends\.map/);
  assert.match(workspace, /privateCall\.status === "accepted" && \(privateCall\.callerId === friend\.id \|\| privateCall\.calleeId === friend\.id\)/);

  // 5. hold time no gate do modo forte: cliques de teclado (picos curtos) não sustentam o
  // threshold por tempo suficiente para abrir o gate, então nunca deixam passar o ruído
  assert.match(voiceSettings, /export const STRONG_GATE_HOLD_MS = 70;/);
  assert.match(voiceSettings, /noiseGate: "aggressive",/);
  assert.match(room, /STRONG_GATE_HOLD_MS/);
  assert.match(room, /let aboveSince: number \| null = null;/);
  assert.match(room, /if \(!gateOpen && now - aboveSince >= STRONG_GATE_HOLD_MS \/ 1000\) gateOpen = true;/);

  // 6. corte estreito na faixa de clique de teclado (~3kHz), antes do realce de presença
  assert.match(voiceSettings, /export const MIC_CLICK_CUT_HZ = 3000;/);
  assert.match(room, /clickCut\.frequency\.value = MIC_CLICK_CUT_HZ/);
  assert.match(room, /chainEnd\.connect\(proximityCut\)\.connect\(clickCut\)\.connect\(presenceBoost\)\.connect\(compressor\);/);
  assert.match(workspace, /~70&nbsp;ms de fala sustentada/);
});

test("mobile ≤760px: hambúrguer vira drawer a sidebar de canais e uma barra compacta de voz gruda acima do composer", async () => {
  const workspace = await readFile(new URL("app/workspace-client.tsx", root), "utf8");
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  const css = await readFile(new URL("app/globals.css", root), "utf8");

  // 1. hambúrguer acessível no cabeçalho — só aparece a ≤760px; a navegação
  // Servidores/Amigos preserva sua faixa larga própria logo abaixo.
  assert.match(workspace, /const \[channelDrawerOpen, setChannelDrawerOpen\] = useState\(false\)/);
  assert.match(workspace, /className="channel-drawer-toggle" aria-expanded=\{channelDrawerOpen\} aria-controls="channel-list-drawer" aria-label=\{channelDrawerOpen \? "Fechar lista de salas" : "Abrir lista de salas"\}/);
  assert.match(workspace, /<FontAwesomeIcon icon=\{channelDrawerOpen \? faXmark : faBars\} fixedWidth \/>/);
  assert.match(css, /\.channel-drawer-toggle \{ display: none; \}/);
  assert.match(css, /\.community-account \.channel-drawer-toggle \{[\s\S]*?order: -1;[\s\S]*?width: 46px;/);
  assert.match(css, /\.community-account \{[\s\S]*?height: 116px;[\s\S]*?flex-wrap: wrap;/);
  assert.match(css, /\.workspace-tabs \{[\s\S]*?order: 3;[\s\S]*?width: calc\(100% \+ 20px\);[\s\S]*?height: 54px;/);

  // 2. drawer fechado por padrão — sidebar some, chat ganha a única linha do grid (não mais 38%/62%)
  assert.match(css, /\.community-layout \{ min-height: 0; flex: 1; display: grid; grid-template-columns: 1fr; grid-template-rows: minmax\(0,1fr\); \}/);
  assert.match(css, /\.channel-list \{[\s\S]*?visibility: hidden;[\s\S]*?transform: translateX\(-104%\);/);
  assert.match(css, /\.channel-list\.drawer-open \{[\s\S]*?visibility: visible;[\s\S]*?transform: translateX\(0\);/);
  assert.match(workspace, /<aside className=\{`channel-list\$\{channelDrawerOpen \? " drawer-open" : ""\}`\} id="channel-list-drawer">/);
  assert.match(workspace, /className="mobile-workspace-scrim" aria-label="Fechar painel lateral"/);

  // 3. fecha ao selecionar sala de texto/voz ou conversa, ao clicar fora (mesmo efeito
  // já usado pelos outros popovers) e ao tocar o hambúrguer de novo
  assert.match(workspace, /function selectText\(target: Channel\) \{[\s\S]*?setChannelDrawerOpen\(false\);/);
  assert.match(workspace, /function selectVoiceChat\(target: Channel\) \{[\s\S]*?setChannelDrawerOpen\(false\);/);
  assert.match(workspace, /if \(await registerVoice\(target\.id\)\) \{[\s\S]*?setChannelDrawerOpen\(false\);/);
  assert.match(workspace, /if \(channelDrawerOpen && !target\.closest\("\.channel-list, \.channel-drawer-toggle"\)\) setChannelDrawerOpen\(false\);/);

  // 4. barra compacta de status de voz — vive dentro do RoomClient, logo acima do composer,
  // só aparece quando activeVoiceChannelId (já escopado por instância) está setado
  assert.match(room, /mobileVoiceLabel\?: string;/);
  assert.match(room, /onMobileVoiceHangup\?\(\): void;/);
  assert.match(room, /\{activeVoiceChannelId && <div className="voice-status-bar mobile-voice-status">[\s\S]*?<\/div>}\s*<form className="retro-chat-form chat-composer"/);
  assert.match(css, /\.mobile-voice-status \{ display: none; \}/);
  assert.match(css, /\.mobile-voice-status \{[\s\S]*?min-height: 54px;[\s\S]*?display: flex;[\s\S]*?background: #ded8cd;/);

  // 5. escala tátil/legível e barra do player reorganizada, sem comprimir o desktop.
  assert.match(css, /\.chat-composer \{ --composer-height: 50px; \}/);
  assert.match(css, /\.chat-log article p \{ font-size: 15px;/);
  assert.match(css, /\.player-controlbar \{[\s\S]*?flex-direction: column;[\s\S]*?border-radius: 16px;/);
  assert.match(css, /\.player-controlbar button \{ width: 42px; min-width: 42px; height: 42px;/);
  assert.match(css, /\.player-episodes-panel \{ width: 100%; min-width: 0; \}/);

  // 6. cada instância de RoomClient recebe o rótulo já resolvido (servidor/sala ou nome
  // da pessoa) e a função de desconectar certa — sem prop drilling de estado extra
  assert.match(workspace, /mobileVoiceLabel=\{activeVoiceLabel\} mobileVoiceHangupTitle="Encerrar ligação" onMobileVoiceHangup=\{\(\) => void endPrivateCall\(\)\}/);
  assert.match(workspace, /mobileVoiceLabel=\{`\$\{activeVoiceServerName\} \/ \$\{activeVoiceLabel\}`\} mobileVoiceHangupTitle="Desconectar" onMobileVoiceHangup=\{\(\) => void leaveVoice\(\)\}/);
});

test("chat desktop e mobile compartilham mensagens planas e uma única dock de composição", async () => {
  const css = await readFile(new URL("app/globals.css", root), "utf8");

  assert.match(css, /\.chat-log article,\s*\.chat-log article\.mine,\s*\.chat-log article\.theirs \{[\s\S]*?width: 100%;[\s\S]*?border-radius: 0;[\s\S]*?background: transparent;/);
  assert.match(css, /\.chat-log article\.mentions-me \{[\s\S]*?border-left-color: #8b7b48;/);
  assert.match(css, /\.chat-composer>\.composer-row \{[\s\S]*?grid-template-columns: 40px minmax\(80px,1fr\) 40px 40px;[\s\S]*?border-radius: 14px;/);
  assert.match(css, /\.retro-chat-form\.chat-composer>\.composer-row>input \{[\s\S]*?border: 0;[\s\S]*?background: transparent;/);
  assert.match(css, /\.chat-composer>\.composer-row>\.composer-file-button,[\s\S]*?\.voice-record-button \{[\s\S]*?border-color: transparent;[\s\S]*?background: transparent;/);
  assert.match(css, /\.community-shell\[data-theme="dark"\] \.chat-composer>\.composer-row \{[\s\S]*?background: #181a17;/);
});
