import type { ReactNode } from "react";
import type { StageMenuItem } from "./stage-menu";
import type { SfuTrackDescriptor } from "../cloudflare-sfu";
import type { VoiceSettings } from "../voice-settings";
import type { User, VoiceMember } from "../workspace-client";
import type { PresenceStatus } from "../workspace-client/types";
import type { VoiceChain } from "./voice-chain";
import type { VoiceGateLevel } from "./voice-gate-worklet";
import type { CallGridParticipant } from "./call-grid-layout";
import type { ConnectionTestResult, RouteType } from "./network-diagnostics";
import type { DiagnosticsReport } from "./diagnostics-report";
import type { CeilingReason } from "./voice-priority";
import type { CallConnectionState } from "./call-connection-state";
import type { SnapshotMedia } from "./screen-announcements";

export type Channel = { id: string; serverId: string; name: string; kind: "text" | "voice"; createdBy: string; createdAt: string };
export type MessageReaction = { kind: "emoji" | "sticker"; value: string; count: number; reactedByMe: boolean };
export type MessageReply = { id: string; userId: string; displayName: string; body: string; mediaKind?: "image" | "gif" | "sticker" | "audio" | "file" | null };
export type ChatMessage = { id: string; channelId?: string; conversationId?: string; userId: string; displayName: string; body: string; createdAt: string; mediaUrl?: string | null; mediaKind?: "image" | "gif" | "sticker" | "audio" | "file" | null; reactions?: MessageReaction[] | null; editedAt?: string | null; replyTo?: MessageReply | null };
export type UserSticker = { id: string; userId: string; name: string; url: string; createdAt: string };
export type GifResult = { id: string; url: string; previewUrl: string; description: string };
export type YouTubeVideo = { videoId: string; title: string; channelTitle: string; thumbnailUrl: string };
export type FilmesJrPlayback = { label: string; name?: string | null; url: string; backupUrl?: string | null; seasonNumber?: number | null; episodeNumber?: number | null; durationMinutes?: number | null; imageUrl?: string | null };
export type FilmesJrTitle = { id: string; name: string; year?: number | null; isSeries: boolean; imageUrl?: string | null; backdropUrl?: string | null; description?: string | null; genres?: string[]; streamingProviders?: string[]; playbacks: FilmesJrPlayback[] };
export type FilmesJrQueue = { title: FilmesJrTitle; playbacks: FilmesJrPlayback[]; currentIndex: number };
export type SyncSourceTab = "catalog" | "youtube" | "url";
export type MentionCandidate = { id: string; displayName: string; username: string; avatarUrl?: string | null };
export type ChatMediaTab = "gifs" | "stickers" | "emoji";

/** `screenSharing` vem do backend (presence_state, signal_ready, peer_joined); `media` é o anúncio de tela/webcam pelo SFU guardado
 * no registro da sessão (signal_ready/peer_joined) — a fonte da verdade que substitui os anúncios locais (screen-announcements.ts). */
export type PeerInfo = { sessionId: string; userId: string; displayName: string; avatarUrl?: string | null; accentColor?: string; level?: number; muted?: boolean; outputMuted?: boolean; joinedAt?: string; callStartedAt?: string | null; lastSeen?: string; screenSharing?: boolean; syncSession?: boolean; syncSessionConductor?: boolean; media?: SnapshotMedia[] | null };
/** Payload authoritativo de início de sessão sincronizada — o mesmo shape trafega em `signal_ready.syncState` e em `SignalMessage["sync_state"].payload`.
 * `epoch` muda sempre que uma sessão nova começa ou o condutor troca — nunca reaproveitado.
 * `revision` é monotônica DENTRO do mesmo epoch; o backend rejeita revision menor que a já aplicada e qualquer mensagem de quem não é o condutor daquele epoch. */
export type SyncStatePayload = { id: string; epoch: string; revision: number; mediaUrl: string; mediaTitle: string; kind?: SyncKind; positionSeconds: number; paused: boolean };
export type SignalMessage =
  | { type: "signal_ready"; sessionId: string; peers: PeerInfo[]; syncState?: SyncStatePayload | null }
  | ({ type: "peer_joined" } & PeerInfo)
  | { type: "peer_left"; sessionId: string; userId: string }
  | ({ type: "presence_state" } & PeerInfo)
  // reason "linger": o backend avisa que o WebSocket de quem transmite caiu (a capa sai; o que já é assistido continua).
  | { type: "media_stop"; senderSessionId: string; kind: "screen" | "camera"; streamId: string; reason?: "linger" }
  | { type: "sfu_media_state"; senderSessionId: string; senderUserId: string; displayName: string; kind: "screen" | "camera"; active: boolean; streamId: string; sfuSessionId?: string | null; sfuTracks?: SfuTrackDescriptor[] | null; e2ee?: boolean | null }
  // Plano de controle confiável pelo WebSocket para a sessão sincronizada
  // (início/fim apenas — a posição a cada heartbeat continua só no
  // datachannel, que é mais barato e mais frequente). Backend cacheia o
  // último estado por sala e replica em `signal_ready` para quem entra depois.
  | { type: "sync_state"; senderSessionId: string; active: boolean; payload?: SyncStatePayload | null }
  | { type: "offer" | "answer"; senderSessionId: string; description: RTCSessionDescriptionInit }
  | { type: "ice_candidate"; senderSessionId: string; candidate: RTCIceCandidateInit }
  // Enviado pelo backend a todos os clientes de uma sala pouco antes de um
  // deploy/graceful shutdown fechar o socket (ver VoiceSignalingRegistry).
  // Não é uma sala removida (4004): o cliente deve reconectar imediatamente,
  // sem esperar o backoff normal, assim que o socket fechar de fato.
  | { type: "server_draining" }
  // Eco do ping de RTT ao servidor (popover "Conexão de voz") — tratado antes da fila serializada.
  | { type: "pong"; id: string }
  // Resposta ao heartbeat. `rosterActive` (servidor novo): o lease global foi renovado agora — a
  // presença está confirmada; false = o socket vive, mas o servidor não confirmou a sessão no roster.
  | { type: "heartbeat_ack"; rosterActive?: boolean }
  // Espectador avisando que a publicação SFU desta tela ficou inválida no proxy (1:1, via servidor).
  | { type: "sfu_republish_request"; senderSessionId: string; streamId: string; sfuSessionId?: string | null };

export type VoteChoice = "yes" | "no";
export type VoteState = { id: string; yes: number; no: number; choice: VoteChoice | null; total: number };
export type WireMessage =
  | { type: "vote_request"; id: string; total: number }
  | { type: "vote"; id: string; choice: VoteChoice }
  | { type: "vote_result"; id: string; approved: boolean }
  | { type: "playback_state"; paused: boolean }
  | { type: "screen_state"; active: boolean }
  // Quem transmite pelo app desktop minimizou (ou restaurou) a janela transmitida: o Windows
  // para de entregar quadro dela, e quem assiste troca o "Carregando…" por um aviso.
  | { type: "screen_source_state"; minimized: boolean }
  | { type: "media_state"; kind: "screen" | "camera"; active: boolean; streamId: string; displayName: string; transport?: "mesh" | "sfu"; sfuSessionId?: string; sfuTracks?: SfuTrackDescriptor[]; e2ee?: boolean }
  | { type: "sync_start"; id: string; mediaUrl: string; mediaTitle: string; positionSeconds: number; paused: boolean; kind?: SyncKind }
  | { type: "sync_state"; id: string; positionSeconds: number; paused: boolean }
  | { type: "sync_ready"; id: string; mediaUrl: string }
  | { type: "sync_stop"; id: string }
  | { type: "voice_activity"; level: number; muted: boolean; outputMuted: boolean }
  // Pedido direto (pelo canal de dados já existente com o transmissor, não
  // pelo WebSocket da sala) de reenvio da tela por P2P quando a assinatura
  // via SFU falha de vez para este espectador — ver subscribeSfuBroadcast e
  // addScreenTracksToMeshPeer em room-client.tsx. Nunca falha
  // silenciosamente: se o SFU não entrega, o par mesh já existe (é a mesma
  // ligação de voz) e pode carregar a tela também.
  | { type: "request_mesh_fallback"; streamId: string }
  /** Quem assiste voltou ao SFU depois da reserva P2P: quem transmite solta a cópia P2P desse par (sfu-return.ts). */
  | { type: "release_mesh_fallback"; streamId: string }
  // Alguém tocou um som do soundboard: cada receptor toca o MP3 localmente
  // (volume/mudo próprios) e acende o anel azul de quem tocou. O remetente
  // vem do datachannel (senderSessionId), nunca do payload.
  | { type: "soundboard_play"; mp3Url: string; durationMs?: number }
  // Criptografia ponta a ponta do SFU (ADR 0004): a chave de quem transmite, só pelo datachannel P2P (DTLS entre
  // navegadores; o backend não conhece estes tipos e nunca os repassa). keyId 0–255, key = 16 bytes em base64.
  | { type: "e2ee_key"; keyId: number; key: string }
  // Uma faixa assinada chegou cifrada com chave desconhecida: pede de novo as chaves de quem transmite.
  | { type: "e2ee_key_request" }
  // Relatório automático de transmissão ruim (ADR 0006): quem detectou pede ao outro lado (quem transmite, ou quem assiste
  // esta tela) a parte dele do log de estatísticas, com o mesmo reportId. Quem desligou o relatório ignora.
  // `kind` "watch_failed" (2026-11-12): quem assiste clicou em Assistir e a tela nunca abriu; ausente = "quality".
  | { type: "quality_report_request"; reportId: string; streamId: string; kind?: "quality" | "watch_failed" }
  // Quem está assistindo (2026-11-12, room-client/stream-viewers.ts): a lista inteira dos streamIds das telas que o
  // remetente tem abertas agora, a cada mudança e a cada canal que abre. Só presença; o backend não conhece o tipo.
  | { type: "watch_state"; streams: string[] }
  // Quem quer assistir perdeu o anúncio da tela de alguém que ainda diz transmitir (2026-11-13: uma sessão antiga da
  // mesma pessoa o substituiu e saiu, e nada o reenviava): pede de novo. Quem transmite responde com o `media_state`
  // da tela atual, o mesmo de quando o canal abre. Só identificadores; cliente antigo ignora.
  | { type: "media_state_request" };

// Assinatura mínima da IFrame Player API oficial do YouTube que este arquivo
// realmente usa — evita depender de um pacote de tipos só para isso.
export type YouTubePlayerState = -1 | 0 | 1 | 2 | 3 | 5;
export type YouTubePlayerInstance = {
  getCurrentTime(): number;
  getPlayerState(): YouTubePlayerState;
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  setPlaybackRate(rate: number): void;
  /** volume LOCAL do player (0–100) e mudo: nunca trafega para a sala, cada pessoa tem o seu */
  setVolume(volume: number): void;
  mute(): void;
  unMute(): void;
  destroy(): void;
  getIframe(): HTMLIFrameElement;
};
export type YouTubeApi = { Player: new (element: HTMLElement, options: Record<string, unknown>) => YouTubePlayerInstance };
declare global { interface Window { YT?: YouTubeApi; onYouTubeIframeAPIReady?: () => void } }

export type SyncMedia = { title: string; url: string };
// "video": <video> HTML5 tocando URL direta de arquivo (não passa pelo backend).
// "youtube": IFrame Player API oficial do YouTube — nem o link vira arquivo,
// nem o backend chega a ver o vídeo; só id, posição e play/pause trafegam.
export type SyncKind = "video" | "youtube";
export type SyncSession = { id: string; conductor: boolean; mediaUrl: string; mediaTitle: string; kind: SyncKind };
/** Recorte de SyncSession pro popover de atividade — só o que dá pra mostrar
 * sem entrar na sala (ver getSyncPreview em room-client.tsx). */
export type SyncPreview = { kind: SyncKind; mediaUrl: string; mediaTitle: string };

export type VoiceSuppressorHandle = {
  rawStream: MediaStream;
  outputStream: MediaStream;
  /** Mesma voz processada antes do micMuteGain — só para o retorno local do teste do microfone. */
  monitorStream: MediaStream;
  monitorDestination: MediaStreamAudioDestinationNode;
  context: AudioContext;
  source: MediaStreamAudioSourceNode;
  destination: MediaStreamAudioDestinationNode;
  /** Silencia só a contribuição do mic (não a track inteira) — o soundboard
   * conecta direto em `destination`, por fora deste gain, e continua
   * audível pros outros mesmo com o mic mutado. Ver setMicrophoneMuted. */
  micMuteGain: GainNode;
  /** Cadeia do microfone montada por buildVoiceChain (app/room-client/voice-chain.ts): supressor, gate de atividade de voz, volume, soft clip. */
  chain: VoiceChain;
};

export type ScreenSenders = { video?: RTCRtpSender; audio?: RTCRtpSender };
export type RemoteBroadcast = { id: string; sessionId: string; userId: string; displayName: string; kind: "screen" | "camera"; stream: MediaStream };

export type ConcordDisplayMediaOptions = DisplayMediaStreamOptions & {
  monitorTypeSurfaces?: "include" | "exclude";
  preferCurrentTab?: boolean;
  selfBrowserSurface?: "include" | "exclude";
  surfaceSwitching?: "include" | "exclude";
  systemAudio?: "include" | "exclude";
  windowAudio?: "exclude" | "window" | "system";
};

export type RoomClientHandle = {
  prepareMicrophone(deviceId?: string): Promise<boolean>;
  changeMicrophone(deviceId: string): Promise<boolean>;
  applyVoiceSettings(settings: VoiceSettings, deviceId?: string): Promise<boolean>;
  setMuted(muted: boolean): void;
  setOutputMuted(muted: boolean): void;
  updatePresence(level: number, muted: boolean, outputMuted: boolean): void;
  toggleScreenShare(): void;
  toggleCamera(): void;
  toggleSyncSession(): void;
  /** Seleciona uma fonte ao vivo somente depois de uma ação explícita do
   * espectador. Se a mídia ainda estiver negociando, mantém a intenção por
   * alguns segundos e a aplica assim que a faixa chegar. */
  watchLive(userId: string, kind: "screen" | "camera" | "sync"): void;
  /** Desiste do pedido de "Assistir" em andamento (ex.: não deu para entrar na voz). */
  cancelLiveWatch(): void;
  /** Retorna somente uma faixa já negociada para a prévia do popover. Não
   * conecta na chamada, não seleciona o player e nunca inicia áudio. */
  getLivePreview(userId: string, kind: "screen" | "camera"): MediaStream | null;
  /** Metadados (não a mídia em si) da sessão sincronizada ativa nesta sala,
   * pro popover mostrar algo sem entrar na chamada. Sem stream porque não
   * existe: sessão sincronizada nunca passa vídeo pelo WebRTC do Concord. */
  getSyncPreview(): SyncPreview | null;
  getConnectionStats(): Promise<VoiceConnectionStats>;
  /** "Copiar diagnóstico": estatísticas de cada conexão resumidas, sem IP, nome nem conteúdo (diagnostics-report.ts). */
  getDiagnosticsReport(): Promise<DiagnosticsReport>;
  /** "Testar conexão" (~10 s): ping ao servidor, ping ao SFU, upload estimado por um envio de teste ao SFU (WebRTC —
   * nunca ao backend) e rota da malha. Com a tela já indo pelo SFU, lê a própria transmissão em vez de enviar outra coisa. */
  runConnectionTest(): Promise<ConnectionTestResult>;
  /** Faixa de áudio já processada (saída do supressor de ruído, ou a faixa
   * crua se a cadeia própria não estiver ativa) para o teste de microfone se
   * ouvir. Nunca cria captura nova — só expõe o que já está em uso na
   * chamada, então nunca gera um segundo pipeline concorrente. */
  getMicMonitorStream(): MediaStream | null;
  /** Último relatório do gate de atividade de voz (nível, piso e limiar em RMS) para o medidor da sensibilidade; null sem cadeia própria. */
  getVoiceGateLevel(): VoiceGateLevel | null;
  leaveVoice(): void;
  /** Antecipa a próxima tentativa de reconexão (a automática nunca desiste; isto só pula a espera do backoff). Sem efeito com a voz conectada. */
  retryVoiceConnection(): void;
  /** Estado em camadas da chamada (voz, presença confirmada, SFU, tela) — ver room-client/call-connection-state.ts. */
  getCallConnectionState(): CallConnectionState;
  /** sessionId de voz CONFIRMADO desta aba (o do último signal_ready), para a saída da presença remover só ela (RT-01). */
  getVoiceSessionId(): string | null;
  /** Abre a grade da chamada (ao clicar na sala de voz). */
  showCallGrid(): void;
  /** Fecha a grade/o player e volta ao chat (ao clicar numa sala de texto). */
  closeCallView(): void;
  /** Saiu da sala de voz (sala de texto, Amigos) assistindo algo: a fonte continua no miniplayer flutuante em vez de
   * fechar; sem nada assistido, igual a `closeCallView`. */
  minimizeCallView(): void;
  /** Voltou para a sala de voz: o miniplayer some e o palco reaparece como estava. */
  restoreCallView(): void;
  /** Busca+decodifica (com cache por URL) um som do soundboard, avisa a malha
   * (`soundboard_play` pelo datachannel — cada participante toca localmente,
   * com o próprio volume/mudo) e toca aqui também. Devolve a duração em ms
   * (para o estado "tocando" do botão), ou 0 quando não está na chamada ou a
   * busca/decodificação falha. */
  playSoundboardSound(mp3Url: string): Promise<number>;
};

export type VoiceConnectionStats = {
  status: "offline" | "waiting" | "connecting" | "recovering" | "connected" | "degraded" | "failed";
  peers: number;
  latencyMs: number | null;
  jitterMs: number | null;
  packetLossPercent: number | null;
  route: "direct" | "relay" | "mixed" | "unknown";
  protocol: string | null;
  /** Perfil de supressão de ruído em uso no microfone local (rótulo pt-BR), mostrado no popover de estatísticas. */
  suppression: string;
  /** Estado individual por participante — nunca escondido atrás do status
   * agregado acima (ver app/room-client/connection-recovery.ts, perPeerStatus). */
  perPeer: { userId: string; displayName: string; status: "connecting" | "connected" | "recovering" | "failed"; rttMs: number | null; lossPercent: number | null; jitterMs: number | null; route: RouteType | null }[];
  /** Ping ao servidor do Concord pela sinalização (eco ping/pong); null sem socket ou sem resposta a tempo. */
  serverRttMs: number | null;
  /** Conexão com o SFU da Cloudflare, quando há transmissão indo ou chegando por ele. */
  sfu: { rttMs: number | null; publishing: boolean; watching: boolean } | null;
  /** Minha transmissão de tela, quando estou transmitindo. */
  transmission: { viaSfu: boolean; sendKbps: number | null; limitation: string | null; availableKbps: number | null; ceilingKbps: number | null; ceilingReason: CeilingReason | null; saturating: boolean } | null;
};

/** De onde veio o clique que abriu um popover do painel de voz: o painel do usuário na sidebar ou a barra de controles da chamada. */
export type PopoverOrigin = "dock" | "call";

export type RoomClientProps = {
  user: User;
  channel: Channel;
  activeVoiceChannelId: string;
  callRoomId?: string;
  messageScope?: "channel" | "direct";
  voiceSettings: VoiceSettings;
  /** dono do servidor ou admin: apaga mensagem de qualquer pessoa (na conversa direta, nunca) */
  canModerateMessages?: boolean;
  directPeerName?: string;
  directPeerId?: string;
  /** Status do amigo no cabeçalho da conversa; sem ele, offline (nunca "disponível" por padrão). */
  directPeerPresence?: PresenceStatus;
  masterVolume?: number;
  memberVolumes?: Record<string, number>;
  micGain?: number;
  onOpenProfile?(userId: string, anchor?: { left: number; right: number; top: number; bottom: number }): void;
  onStartPrivateCall?(): void;
  onOpenMembers?(): void;
  membersPanelOpen?: boolean;
  onVoicePresenceUpsert(member: VoiceMember): void;
  /** sessionId (quando conhecido) permite ao chamador remover só ESSA sessão do usuário — ver app/workspace-client/voice-roster.ts. */
  onVoicePresenceRemove(userId: string, sessionId?: string): void;
  /** `rawLevel` é o nível do microfone mesmo mutado (para o teste do microfone). */
  onLocalVoiceActivity(level: number, muted: boolean, rawLevel?: number): void;
  onMediaStateChange?(state: { screen: boolean; camera: boolean; movie: boolean; movieConductor: boolean }): void;
  onVoiceChannelUnavailable(): void;
  /** Barra compacta de status de voz só ≤760px, grudada acima do composer —
   * ver .mobile-voice-status no CSS. activeVoiceChannelId (acima) já controla
   * quando ela aparece; estas props só cobrem o rótulo e o botão de encerrar. */
  mobileVoiceLabel?: string;
  mobileVoiceHangupTitle?: string;
  onMobileVoiceHangup?(): void;
  /** Alterna mic/áudio ligados pelo workspace (`toggleVoiceMute`/`toggleOutputMute`) —
   * o overlay de tela cheia do player chama por aqui em vez de duplicar estado:
   * o mute em si continua só em `micMuted`/`outputMuted`, internos a este componente. */
  onToggleMic?(): void;
  onToggleOutput?(): void;
  /** Menu rápido de dispositivo aberto no painel do usuário — a barra de chamada em tela
   * cheia abre os MESMOS menus pelas setas (`toggleQuickAudioMenu` do workspace). */
  audioMenu?: "mic" | "output" | "";
  onToggleAudioMenu?(kind: "mic" | "output", origin?: PopoverOrigin): void;
  soundboardOpen?: boolean;
  onToggleSoundboard?(origin?: PopoverOrigin): void;
  /** Host dentro do .player-shell (só existe com a barra de chamada em tela cheia montada):
   * o workspace renderiza os popovers do painel do usuário nele por portal, porque um
   * portal para document.body fica por baixo do elemento em tela cheia. */
  onFullscreenPopoverHost?(host: HTMLElement | null): void;
  /** Host centralizado acima da barra de controles embaixo da grade/do player: os mesmos
   * popovers abrem nele quando o clique veio dessa barra (`origin === "call"`), e não no
   * painel do usuário da sidebar. */
  onCallBarPopoverHost?(host: HTMLElement | null): void;
  /** "Voltar para a chamada" do miniplayer: o workspace navega até a sala de voz ativa. */
  onReturnToCall?(): void;
  /** Volume (0–1) e mudo LOCAIS dos efeitos do soundboard — o que eu ouço, nunca o que os outros ouvem. */
  soundboardVolume?: number;
  soundboardMuted?: boolean;
  /** Alguém (eu ou outro participante) tocou um som: o workspace acende o anel azul dele por `durationMs`. */
  onSoundboardActivity?(userId: string, durationMs: number): void;
  /** Botão de abrir a gaveta de servidores/canais (só em telas estreitas) — o workspace decide o conteúdo; aqui só ocupa o início do cabeçalho. */
  navigationSlot?: ReactNode;
  /** Ações globais (notificações, tema) que o workspace pendura na ponta direita do cabeçalho — canal e conversa privada. */
  headerActions?: ReactNode;
  /** Versão em menu das ações globais (bug, notificações, tema, sair) para o cabeçalho do palco da chamada, que não tem espaço para quatro ícones soltos. */
  stageMenuItems?: StageMenuItem[];
  /** Linha secundária do cabeçalho do canal (o modelo de dados não tem tópico por canal — o workspace monta um resumo). */
  channelTopic?: string;
  /** Avatar/cor por userId para o cabeçalho dos grupos de mensagens — ChatMessage não carrega avatar, então o workspace junta o que já conhece (membros, amigos, você). */
  authorDirectory?: ReadonlyMap<string, { avatarUrl?: string | null; accentColor?: string; /** cor do cargo mais alto com cor (só em servidor) */ roleColor?: string | null }>;
  /** Quem está na chamada de voz ativa (fala/mudo/avatar), para a grade de quadradinhos do painel de mídia — o workspace já tem o roster; aqui só desenha. */
  callParticipants?: CallGridParticipant[];
  /** Botão de convidar no cabeçalho da tela da chamada e na dica de quem está sozinho (copia o convite da sala de voz). */
  onInviteToCall?(): void;
  /** "⋯" de um quadradinho da chamada: o workspace abre o mesmo menu de volume por pessoa da sidebar, ancorado no botão. */
  onOpenParticipantMenu?(userId: string, displayName: string, anchor: { left: number; right: number; top: number; bottom: number }): void;
  /** Anel de quem fala DENTRO da chamada: calculado aqui a partir do áudio (o meu que sai e o de cada pessoa que chega), só nas transições. */
  onSpeakingChange?(userId: string, speaking: boolean): void;
  /** Mudou o que a UI mostra do estado em camadas da chamada (dock "Voz conectada"/"Reconectando…", selo da transmissão). */
  onCallConnectionStateChange?(state: CallConnectionState): void;
  /** Configurações → Voz e vídeo → "Priorizar quem está falando" (desligado por padrão): quem transmite/fala sobe na grade e na fileira. */
  prioritizeSpeakers?: boolean;
  /** Configurações → Voz e vídeo → "Mostrar participantes sem vídeo" (ligado por padrão): desligado, a grade só mostra telas e webcams. */
  showNonVideoParticipants?: boolean;
  /** Configurações → Voz e vídeo → "Enviar relatório automático quando a transmissão estiver ruim" (ligado por padrão, ADR 0006). */
  qualityReports?: boolean;
};

export type TurnConfiguration = {
  turnConfigured?: boolean;
  iceServers?: RTCIceServer[];
  turnExpiresAt?: string | null;
};
