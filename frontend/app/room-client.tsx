"use client";

import { FormEvent, type PointerEvent as ReactPointerEvent, Suspense, forwardRef, lazy, useCallback, useEffect, useEffectEvent, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { RiExternalLinkFill, RiPictureInPictureExitFill, RiCastFill, RiHashtag, RiMicFill, RiMicOffFill, RiHeadphoneFill, RiPauseFill, RiPhoneFill, RiPlayFill, RiSkipForwardFill, RiVolumeUpFill, RiVolumeMuteFill, RiStarFill, RiArrowDownSFill, RiAttachmentFill, RiPencilFill, RiEmotionFill, RiGroupFill, RiPlayListFill, RiImageFill as ImageIcon, RiAccountCircleFill, RiReplyFill, RiSearchFill, RiStopFill, RiCloseFill, RiVideoOnFill, RiVideoOffFill, RiMovieFill, RiSoundModuleFill, RiLayoutColumnFill, RiLayoutGridFill, RiDeleteBinFill, RiErrorWarningFill, RiLoader4Fill, RiRefreshFill, RiRestartFill, RiHistoryFill, RiPulseFill, RiChat3Fill, RiUserAddFill, RiLayoutTop2Fill, RiMore2Fill, RiCollapseDiagonalFill } from "@remixicon/react";
import type { EmojiSelection } from "./complete-emoji-picker";
import { ApiError, api, apiUrl } from "./api-client";
import ChatVoiceNote from "./chat-voice-note";
import { useEscapeClose } from "./overlay-utils";
import { StageMenu } from "./room-client/stage-menu";
import { CAMERA_MAX_BITRATE_BPS, CAMERA_MAX_FRAMERATE, SCREEN_TUNE_INTERVAL_MS, screenDegradationPreference, screenEncodingFor, screenEncodingKey, simulcastLowLayer, type ScreenQualityProfile } from "./screen-quality";
import { Avatar, BrandMark, Button, DeferredSkeleton, Dialog, EmojiGridSkeleton, FormError, IconButton, MessageSkeleton, Select, TextInput, TileGridSkeleton, Toast, useNotice } from "./ui";
import { AnimatedImage } from "./ui/animated-image";
import { RiFileCopyFill, RiFileTextFill } from "@remixicon/react";
import { MAX_PENDING_ATTACHMENTS, MAX_TEXT_ATTACHMENT_BYTES, createAttachmentPreview, formatAttachmentSize, isAttachableImage, isTextFile, mediaKindLabel, messageBecomesFile, outgoingMediaKind, pasteBecomesFile, planOutgoingMessages, remainingChars, revokeAttachmentPreview, textAttachmentFile, type OutgoingMedia, type PendingAttachmentKind } from "./room-client/composer-attachments";
import { TextAttachmentCard } from "./room-client/text-attachment";
import { MediaViewer, chatImageViewerMedia, type ViewerMedia } from "./room-client/media-viewer";
import { EMPTY_SCREEN_WATCHERS, applyWatchState, dropWatcherSession, normalizeWatchState, shouldAnnounceViewer, streamIdOfBroadcast, streamViewers, viewerChanges, watchedScreenStreamIds, type ScreenWatchers, type StreamViewer } from "./room-client/stream-viewers";
import { StreamViewersBadge } from "./room-client/stream-viewers-badge";
import { convertEmoticons, formatClockTime, readAppPreferences } from "./workspace-client/app-preferences";
import { PresenceRing, ProfileAvatar } from "./workspace-client/profile-avatar";
import { PRESENCE_LABELS } from "./workspace-client/profile-card";
import { useAppPreferences } from "./workspace-client/use-app-preferences";
import { SYNC_HEARTBEAT_MS, catalogDurationSeconds, correctionFor, expectedPosition, extractYouTubeVideoId, formatPosition, needsSecureSource, normalizeCatalogPlaybacks, normalizeMediaUrl, sameCatalogPlayback, shouldReloadSyncMedia, shouldResolveAfterError } from "./playback-sync";
import { playUiSound, primeUiSounds } from "./ui-sounds";
import { captureFpsCeiling, displayAudioConstraints, displayVideoConstraints, shareAudioIncludesCallVoices, type BrowserCaptureFps } from "./screen-capture";
import { ensureConcordDesktopBridge, isConcordDesktop, type CaptureErrorInfo, type CaptureSource, type CaptureState } from "./concord-desktop";
import { createDesktopGameAudioTrack, desktopAudioStats } from "./desktop-capture-audio";
import { createDesktopGameVideoTrack } from "./desktop-capture-video";
import { CloudflareSfuSession, type SfuConnectionPhase, type SfuPublication, type SfuSubscribeOptions, type SfuTrackDescriptor } from "./cloudflare-sfu";
import { sfuProxyFailureOf } from "./room-client/sfu-recovery";
import { withoutColorSpace } from "./room-client/sfu-sdp";
import { concordEvents, installConcordEventCapture } from "./room-client/concord-events";
import { keepSfuOverMesh, sfuReturnDelayMs, sfuReturnStillWanted, videoReceiving } from "./room-client/sfu-return";
import { CALL_CONNECTION_IDLE, SCREEN_MESH_BRIDGE_AFTER_ATTEMPTS, SCREEN_RECOVERY_BACKOFF, SCREEN_RECOVERY_GIVE_UP_MS, VOICE_RECONNECT_BACKOFF, SESSION_LOST_REPEAT_WINDOW_MS, deriveCallConnectionState, sameCallConnectionState, screenPublishStillCurrent, screenRepublishStep, sessionLostRetry, type CallConnectionState } from "./room-client/call-connection-state";
import { SfuRecoveryController } from "./room-client/sfu-recovery-controller";
import { AsyncSerialQueue } from "./room-client/async-message-queue";
import { SignalIntentQueue, type SignalIntentKey } from "./room-client/signal-intent-queue";
import { DEFAULT_SOUNDBOARD_PREFS, fetchAndDecodeSound, isSoundboardSoundUrl, playSoundboardBuffer, soundboardRingMs } from "./room-client/soundboard";
import { MIC_MAX_BITRATE_BPS, NOISE_SUPPRESSOR_LABELS, isWorkletSuppressor, micProcessing, orderVoiceCodecs, sameCaptureProcessing, tuneOpusSdp, type NoiseSuppressor, type VoiceSettings, type WorkletSuppressor } from "./voice-settings";
import { PLAYBACK_BOOST_IDLE, SPEAKING_ANALYSER, SPEAKING_IDLE, speakingThresholdFor, stepPlaybackBoost, stepSpeaking, timeDomainRms, type PlaybackBoostState, type SpeakingState } from "./voice-activity";
import type { VoiceGateLevel } from "./room-client/voice-gate-worklet";
import type { VoiceMember } from "./workspace-client";
import type { ChatMediaTab, ChatMessage, ConcordDisplayMediaOptions, FilmesJrPlayback, FilmesJrQueue, FilmesJrTitle, GifResult, MentionCandidate, MessageReaction, PeerInfo, RemoteBroadcast, RoomClientHandle, RoomClientProps, ScreenSenders, SignalMessage, SyncKind, SyncMedia, SyncPreview, SyncSession, SyncSourceTab, TurnConfiguration, UserSticker, VoiceConnectionStats, VoiceSuppressorHandle, VoteChoice, VoteState, WireMessage, YouTubeApi, YouTubePlayerInstance, YouTubePlayerState, YouTubeVideo } from "./room-client/types";
import { ICE_RELAY_FALLBACK_ATTEMPTS, baseRtcConfig, meshIceServers, safeStunServers, safeTurnServers, sfuIceServers } from "./room-client/rtc-config";
import { E2EE_ROTATION_DELAY_MS, E2eeKeyStore, encodeKeyMessage, parseKeyMessage } from "./room-client/e2ee";
import { buildDiagnosticsReport, type DiagnosticsReport } from "./room-client/diagnostics-report";
import { displayedMediaUrl, mediaCdnUrl } from "./room-client/media-cdn";
import { CatalogArtwork, catalogEpisodeCode, catalogEpisodeName, catalogTitleName, catalogTitleTags, catalogTitleYear } from "./room-client/catalog";
import { DEFAULT_YOUTUBE_VOLUME, YOUTUBE_VOLUME_STORAGE_KEY, parseYoutubeVolume, serializeYoutubeVolume, toggledYoutubeVolume, youtubePlayerCommand, youtubeSliderValue, youtubeVolumeFromSlider, type YoutubeVolume } from "./room-client/youtube-volume";
import { catalogProgressBody, catalogResumeLabel, catalogResumePlan, shouldSaveCatalogProgress, type CatalogProgress, type CatalogSaveReason } from "./room-client/catalog-progress";
import { formatMessageDay, messageDayKey, messageMentionsUsername, renderMessageBody } from "./room-client/message-helpers";
import { startsMessageGroup } from "./room-client/message-grouping";
import { InviteMessageEmbed, extractInviteLink } from "./room-client/invite-message-embed";
import { MediaTile } from "./room-client/media-tile";
import { SourceTile } from "./room-client/source-tile";
import { CallGrid, CallMembersRow, CallStreamVideo, CallTile, type TileStreamController } from "./room-client/call-grid";
import { CALL_STAGE_IDLE_MS, arrangeCallTiles, buildCallTiles, pickDefaultFocusTile, splitViewTiles, type CallGridParticipant, type CallGridSource, type CallGridTile, type CallStreamTile } from "./room-client/call-grid-layout";
import { StreamPicker } from "./room-client/stream-picker";
import { MESSAGE_PAGE_SIZE, mergeLatestPage, newestUnknownMessages, olderPagePath, prependOlderPage } from "./room-client/message-history";
import { useCallSpeakerRanks } from "./room-client/use-call-speaker-ranks";
import { ScreenShareDialog } from "./room-client/screen-share-dialog";
import { aggregateCallStatus, classifyTicketFailure, closeCodeForcesFreshSession, computeBackoffDelayMs, decideOfferCollision, decideSessionResumption, iceCandidateMatchesRemoteDescription, iceRouteIsStable, isPolitePeer, offerComesFromNewConnection, offerResendDelayMs, offerRestartsIce, perPeerStatus, resumeSessionIdFor, shouldForceRelay, shouldHardResetVoice, shouldTeardownAfterSignalingLoss, type SignalingPhase } from "./room-client/connection-recovery";
import { VoiceSignalConnection, SIGNAL_LOCAL_CLOSE_CODES, type SignalConnectCallbacks, type SignalConnectDeps, type SignalSocketLike } from "./room-client/voice-signal-connection";
import { buildSignalHeartbeat, mediaPresence, screenLivenessAction, type ScreenTrackState } from "./room-client/media-presence";
import { appendConnectionLog, connectionEpisodeReportable, connectionEpisodeSummary, connectionLogEntry, connectionReportStreamId, formatConnectionLog, startConnectionEpisode, type ConnectionEpisode, type ConnectionResume } from "./room-client/connection-report";
import { buildVoiceChain, type PackageWorklet, type SuppressorWasm, type VoiceChain } from "./room-client/voice-chain";
import { StreamDebugOverlay } from "./room-client/stream-debug-overlay";
import { applyOutputToElement, onOutputDeviceChange, routedOutput } from "./audio-output";
import { STREAM_DEBUG_STORAGE_KEY, outboundUsesHardware, readVideoStats, sentKbpsAllLayers, topLayerSoftwareFallback, type StreamStatsSnapshot } from "./room-client/stream-stats";
import { appendStreamLog, formatStreamLog, readScreenAudioInbound, readSharedAudio, readStreamLogCounters, stepStreamLog, streamLogReaderIdle, type ScreenAudioSnapshot, type SharedAudioSnapshot, type StreamLogEntry } from "./room-client/stream-log";
import { appendWatchLog, sanitizeDiagnosticError, selectedPairType, senderWatchEntry, senderWatchSummary, watchFailureReportable, watchFailureSummary, watchLogEntry, watchReportStreamId, type SenderWatchSnapshot, type WatchProbe } from "./room-client/watch-report";
import { QUALITY_LOG_LIMIT, QUALITY_RING_SECONDS, QUALITY_TAIL_MS, parseQualityReportRequest, qualityAnswerSummary, qualityBroadcastKey, qualityReportBody, qualitySummary, qualityWatchIdle, stepQualityWatch, viewerSeesScreen, type QualityReportBody, type QualitySource } from "./room-client/quality-report";
import { BOTTLENECK_NOTICE_IDLE, CAPTURE_ADAPTATION_IDLE, CAPTURE_FALLBACK_FPS, SCREEN_BOTTLENECK_LABELS, SCREEN_BOTTLENECK_NOTICES, captureFpsBetween, diagnoseScreenBottleneck, markBottleneckAnnounced, pushScreenSample, stepBottleneckNotice, stepCaptureAdaptation, type ScreenBottleneck, OUTBOUND_RECOVERY_GATE_IDLE, evaluateOutboundStall, readOutboundProbe, stepOutboundRecoveryGate, type OutboundStallState, nativeSourceExpectsMotion, type NativeCaptureReading, withSourceMinimized } from "./room-client/stream-health";
import { StreamStallIndicator } from "./room-client/stream-stall";
import { MediaController, type MediaVolume } from "./room-client/media-controller";
import { StreamAudioControl } from "./room-client/stream-audio-control";
import { audibleScreenIdsFor, controllerActions } from "./room-client/media-controller-state";
import { Miniplayer } from "./room-client/miniplayer";
import { StreamPopoutWindow } from "./room-client/stream-popout-window";
import { miniplayerSourceFor, nextPopoutSlot, popoutFeatures, popoutPictureInPictureTarget, popoutWindowName, popoutsToClose, screensToStopWatching, type PopoutScreen } from "./room-client/stream-popout";
import { STREAM_VOLUMES_STORAGE_KEY, clampVolume, defaultStreamVolumeFrom, parseStreamVolumes, playbackBlockedBy, serializeStreamVolumes, streamVolumeKey, streamVolumeOf, toggledStreamVolume, withStreamVolume, type StreamVolumes } from "./room-client/stream-volume";
import { audioCountersDelta, lossPercentBetween, lowUploadNotice, median, readInboundAudio, readOutboundVideoBytes, readSelectedPair, summarizeUploadTest, worstRoute, type AudioCounters, type ConnectionTestResult } from "./room-client/network-diagnostics";
import { PRIORITY_SAMPLE_MS, UPLOAD_CEILING_IDLE, UPLOAD_LOW_RATIO, VOICE_PRIORITY_IDLE, effectiveScreenKbps, screenCeilingReason, stepUploadCeiling, stepVoicePriority, uploadSaturationSuspected, type CeilingReason } from "./room-client/voice-priority";
import type { VoiceGateNode } from "./room-client/voice-gate-worklet";
import { LIVE_WATCH_ATTEMPT_MS, LIVE_WATCH_IDLE, liveWatchDescription, liveWatchEnded, liveWatchTimedOut, liveWatchTitle, matchLiveWatch, retryLiveWatch, screenSourceGone, startLiveWatch, type LiveWatchState } from "./room-client/live-watch";
import { MediaAnnouncements, announcementId, isWatchableScreen, requiresEncryption, safeSfuTracks, snapshotReplayOrder, streamRequestAnswer, wireFromSfuMediaState, wireFromSnapshotMedia, type MediaAnnouncement } from "./room-client/screen-announcements";

export type { RoomClientHandle, VoiceConnectionStats } from "./room-client/types";

const QUICK_REACTIONS = ["❤️", "😂", "👍"] as const;
const EMPTY_MEMBER_VOLUMES: Record<string, number> = {};
const EMPTY_CALL_PARTICIPANTS: CallGridParticipant[] = [];
/** Leitura de fala de uma fonte de áudio ("local" = o que sai do meu microfone; senão, a sessão remota). */
/** Anexo na fila do campo de mensagem (composer-attachments.ts): `url` existe só depois do upload ao R2. */
type PendingAttachment = { id: string; kind: PendingAttachmentKind; name: string; size: number; previewUrl: string | null; status: "uploading" | "ready" | "failed"; url: string | null };

type SpeakingProbe = { stream: MediaStream; source: MediaStreamAudioSourceNode; analyser: AnalyserNode; samples: Float32Array<ArrayBuffer>; state: SpeakingState; boost: PlaybackBoostState; userId: string; reported: boolean };
const GIF_DISCOVERY_TERMS = ["GIFs em alta", "Oi", "Rindo", "Amor", "Parabéns"];
const GIF_FAVORITES_KEY = "dispeak-gif-favorites";
const CompleteEmojiPicker = lazy(() => import("./complete-emoji-picker"));

type WebkitFullscreenDocument = Document & {
  webkitExitFullscreen?: () => Promise<void> | void;
  webkitFullscreenElement?: Element | null;
};

type WebkitFullscreenElement = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};

type WebkitFullscreenVideo = HTMLVideoElement & {
  webkitEnterFullscreen?: () => void;
};

// Uma queda de WebSocket não pode derrubar peers/mídia na hora — dá esta
// janela para a sinalização se recompor (o backend também segura a vaga por
// um tempo compatível, ver VoiceSignalingRegistry) antes de desistir de vez.
// O plano de mídia já estabelecido continua independente do WebSocket. Um
// cold start/deploy do Railway pode facilmente ultrapassar os 12s antigos;
// preservar a malha por um minuto evita transformar indisponibilidade breve
// do backend em queda artificial de áudio, webcam ou transmissão.
const SIGNALING_RECONNECT_GRACE_MS = 60_000;
// Nenhuma chamada de rede da sinalização pode ficar presa por tempo
// indeterminado — sem isso, uma rede que "black-hola" pacotes (em vez de
// recusar a conexão) trava a tentativa de reconexão silenciosamente.
const TICKET_FETCH_TIMEOUT_MS = 8_000;
const SOCKET_OPEN_TIMEOUT_MS = 10_000;
// O socket pode abrir (upgrade HTTP concluído) sem o backend nunca confirmar
// a sessão via signal_ready (ticket rejeitado tardiamente, retomada que
// expirou, backend sobrecarregado) — sem este prazo, a tentativa ficaria presa
// em "awaiting-signal-ready" para sempre. Fecha só ESTA tentativa e deixa o
// backoff normal reconectar (ver VoiceSignalConnection.onSignalReadyTimeout).
const SIGNAL_READY_TIMEOUT_MS = 8_000;
// Prazo de cada mensagem na fila de sinalização (AsyncSerialQueue.itemTimeoutMs): uma promise do WebRTC que nunca
// resolve (par fechado no meio da negociação) não pode mais travar a fila e a chamada inteira.
const SIGNAL_QUEUE_ITEM_TIMEOUT_MS = 10_000;
// Vigia de chamada presa (shouldHardResetVoice em connection-recovery.ts).
const STUCK_VOICE_CHECK_MS = 5_000;
// O edge do Railway pode encerrar um WebSocket ocioso antes do primeiro
// heartbeat antigo de 10s (em produção os 1006 apareciam ~7s após ready).
// Envia um frame imediatamente e mantém tráfego de aplicação a cada 5s;
// isso também renova o lease distribuído com folga sobre seu TTL de 30s.
const SIGNAL_HEARTBEAT_MS = 5_000;
// "Testar conexão": ~7 s de envio de teste ao SFU (com a criação da sessão e os pings, ~10 s no total), até 20 Mbps
// — o teto que CloudflareSfuSession.publish aceita. Acima disso o resultado vira "pelo menos 20 Mbps".
const CONNECTION_TEST_LOAD_MS = 7_000;
const CONNECTION_TEST_MAX_BPS = 20_000_000;
// Depois de "ready", se nenhuma mensagem (heartbeat_ack, presence_state,
// qualquer coisa) chegar por este prazo, o socket é considerado meio-aberto
// (proxy engoliu o FIN mas não entrega mais nada) e é fechado para forçar uma
// recuperação controlada. 35s tolera throttling temporário da aba sem esperar
// o timeout nativo (às vezes minutos) do navegador/proxy.
const SIGNAL_LIVENESS_STALE_MS = 35_000;
// Código de fechamento que o backend usa para avisar de um graceful shutdown
// (deploy). Diferente de 4004 (sala removida): aqui o cliente deve reconectar
// na hora, sem tratar como saída definitiva.
const SERVER_DRAINING_CLOSE_CODE = 4009;
// Exclusividade cross-plataforma (VoiceSignalingRegistry.EvictedByOtherPlatformCloseCode
// no backend): a MESMA conta entrou numa chamada de voz por outra plataforma
// (web↔desktop) — a sessão nova "roubou" o lugar de propósito, então
// reconectar aqui criaria um cabo de guerra. Sai da chamada como num
// hangup normal, igual a 4004.
const EVICTED_BY_OTHER_PLATFORM_CLOSE_CODE = 4011;
// VoiceSignalingRegistry.SessionLostCloseCode: o lease desta sessão expirou no
// roster global (>30 s sem mensagem — aba estrangulada, suspensão). O servidor
// já avisou a sala com peer_left; retomar a mesma sessionId não é possível, então
// a próxima tentativa vai SEM resumeSessionId e entra de novo (peer_joined).
const SESSION_LOST_CLOSE_CODE = 4012;
// Quem assiste e recebe "Track remota indisponível" pede a republicação a quem
// transmite no máximo uma vez por esta janela (por transmissão); quem transmite
// também ignora pedidos repetidos dentro dela — o rate limit "sfu" é 180/min por IP.
const SFU_REPUBLISH_REQUEST_COOLDOWN_MS = 8_000;
// Depois que a tela volta ao SFU, a ponte P2P continua por este tempo para quem
// assiste trocar para as faixas novas sem ficar sem imagem no meio.
const SCREEN_BRIDGE_HANDOFF_MS = 6_000;
// Por quanto tempo o selo "Falhou" fica no dock depois de uma desistência final.
const SCREEN_ERROR_BADGE_MS = 30_000;
// Só considera uma rota ICE "recuperada" (pode zerar o contador de tentativas
// de restart) depois de ficar estável por essa janela — ver connection-recovery.ts.
const ICE_STABILITY_WINDOW_MS = 30_000;
// Depois de oferecer/reiniciar o ICE de um par, se ele não voltar a
// "connected" dentro deste prazo, a negociação é considerada irrecuperável e
// o RTCPeerConnection inteiro é recriado do zero.
const PEER_CONNECTIVITY_WATCHDOG_MS = 15_000;
const ICE_RESTART_CONNECTIVITY_WATCHDOG_MS = 10_000;
// O watchdog de conectividade só pode recriar um RTCPeerConnection se a
// sinalização estiver "ready" continuamente há pelo menos esta janela. Sem
// isso, durante um blip do backend (ex.: reinício no Railway) o socket abre,
// fica "ready" por alguns segundos e cai de novo (código 1006) antes do
// ICE/troca de candidatos ter qualquer chance de convergir — o watchdog então
// recria o peer repetidamente sem jamais poder ter sucesso, só gerando churn.
// Ver armConnectivityWatchdog: usa o mesmo iceRouteIsStable de ICE_STABILITY_WINDOW_MS.
const SIGNAL_STABILITY_WINDOW_MS = 5_000;
// `RTCPeerConnection.connectionState` passa por "disconnected" com frequência
// só por uma oscilação momentânea de rede que se autorresolve sozinha (o
// próprio handleIceConnectionState só decide de fato reiniciar o ICE depois de
// ~4s, para dar essa chance) — mas antes desta constante existir, o indicador
// visível ao usuário (peerStatus/perPeerStatus, ver connection-recovery.ts)
// reagia no primeiríssimo tick, fazendo o participante "sumir"/piscar como
// desconectado na sidebar mesmo quando a mídia nunca chegou a cair. Um estado
// que MELHORA (voltou a "connected") ainda é refletido na hora — só a
// degradação espera essa folga.
const PEER_STATUS_SETTLE_MS = 2_500;
// A posição do heartbeat corre pelo datachannel a cada SYNC_HEARTBEAT_MS (fast
// path). Só a cada N desses ticks ela também viaja pelo plano de controle
// confiável (WebSocket) — mantém o snapshot do backend vivo para quem entra
// no meio sem inundar a sinalização com uma mensagem a cada 2s.
const SYNC_WS_HEARTBEAT_EVERY = 5;
const MESSAGE_POLL_INTERVAL_MS = 3_000;
const MESSAGE_POLL_MAX_BACKOFF_MS = 30_000;
const TYPING_POLL_INTERVAL_MS = 1_200;
const TYPING_POLL_MAX_BACKOFF_MS = 12_000;
// Uma assinatura de track do SFU (CloudflareSfuSession.subscribe) pode
// falhar por um motivo transitório — corrida entre a publicação do outro
// lado terminar de propagar no Cloudflare Calls e a nossa assinatura
// chegar, ou um blip curto do backend (mesma classe de instabilidade já
// vista na sinalização de voz — ver SIGNAL_STABILITY_WINDOW_MS) derrubando
// a chamada HTTP de negociação/renegociação. Repetir a MESMA chamada é
// seguro (as tracks que falharam nunca entraram no `subscribed` da sessão,
// então são pedidas de novo do zero). Um único retry de 1,5s não sobrevivia
// a um blip de alguns segundos — as duas tentativas caíam dentro da mesma
// janela de instabilidade e a transmissão (em especial compartilhamento de
// tela) ficava simplesmente sem assinar pro espectador. Várias tentativas
// com backoff, cobrindo uma janela comparável, resolvem isso sem precisar
// tocar na sessão SFU inteira.
const SFU_SUBSCRIBE_MAX_ATTEMPTS = 4;
const SFU_SUBSCRIBE_RETRY_BASE_MS = 1_000;
// Webcam pelo SFU quando o deploy tem SFU (ADR 0003): uma cópia sobe, em vez de uma por participante.
// false devolve a webcam à malha (reversão).
const CAMERA_VIA_SFU = true;
const SFU_SUBSCRIBE_RETRY_CAP_MS = 4_000;

/* Barra de chamada em tela cheia: botões de 48, raio 8, ícone 24, gap 8, sobre gradiente
   escuro (fica sempre por cima de vídeo, então não segue o tema claro). Mutado = ícone vermelho. */
/* passar o mouse: o botão sobe 2px e o ícone cresce (150ms, ease-out); mic e fone sobem inteiros com a seta, pelo slot */
const CALL_BAR_HOVER_LIFT = "!transition-[background-color,color,translate,scale] !duration-150 !ease-out hover:enabled:-translate-y-0.5 motion-reduce:!translate-y-0";
const CALL_BAR_SPLIT_SLOT_CLASS = "flex gap-px transition-transform duration-150 ease-out hover:-translate-y-0.5 motion-reduce:!translate-y-0";
const CALL_BAR_BUTTON_CLASS = "!h-12 !w-12 !rounded-lg focus-visible:!outline-white [&>svg]:transition-transform [&>svg]:duration-150 [&>svg]:ease-out hover:enabled:[&>svg]:scale-110 motion-reduce:[&>svg]:!scale-100";
/* sem cor de texto fixa: !text-stone-100 e !text-danger-400 juntos fazem o cinza vencer e o mudo não fica vermelho */
const CALL_BAR_SPLIT_MAIN_CLASS = `${CALL_BAR_BUTTON_CLASS} !rounded-r-none !bg-transparent hover:!bg-white/10`;
const CALL_BAR_SPLIT_CARET_CLASS = "voice-dock-shortcut-caret !h-12 !w-5 !rounded-l-none !rounded-r-lg !bg-transparent !text-stone-400 !transition-colors !duration-150 hover:!bg-white/10 hover:!text-white focus-visible:!outline-white";
const CALL_BAR_MENU_ITEM_CLASS = "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm font-medium text-stone-200 transition-colors duration-150 hover:bg-white/10 hover:text-white focus-visible:bg-white/10";
const CALL_PILL_BUTTON_CLASS = "flex h-9 items-center gap-2 whitespace-nowrap rounded-lg bg-stone-800 px-3.5 text-sm font-medium text-white transition-colors duration-150 hover:bg-stone-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white";
const CALL_BAR_MUTED_CLASS = "!text-danger-400";
const CALL_BAR_IDLE_ICON_CLASS = "!text-stone-300 hover:!text-white";
/* desligar: pílula própria, mais larga, o único vermelho cheio da barra */
const CALL_BAR_HANGUP_CLASS = `${CALL_BAR_BUTTON_CLASS} ${CALL_BAR_HOVER_LIFT} !w-16 !rounded-xl !bg-danger-600 !text-white hover:!bg-danger-700`;
/* grupos da barra da chamada: pílulas de 56 (48 + 4 de respiro), raio 12, preto de verdade com borda fina; o espaço entre elas (8) vem da barra */
const CALL_BAR_GROUP_CLASS = "flex h-14 items-center gap-1 rounded-xl border border-white/10 bg-black/90 p-1 shadow-lg shadow-black/40 backdrop-blur";
/* cabeçalho sobreposto ao palco da chamada: botões de 32 claros sobre o escuro, nos dois temas (o palco é sempre escuro) */
/* cabeçalho e barra do palco somem juntos, deslizando para fora (cabeçalho sobe, barra desce) e voltando:
   transition de translate (no Tailwind 4 o translate-y é a propriedade translate, não transform), 250ms em ease-out */
const STAGE_CHROME_MOTION = "transition-[opacity,translate] duration-[250ms] ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:!translate-y-0";
const STAGE_HEADER_BUTTON_CLASS = "!text-stone-300 !transition-colors !duration-150 hover:!bg-white/10 hover:!text-white";
/* ativo = branco (nada de verde na chamada); inativo = cinza que clareia ao passar o mouse */
const callBarActionClass = (active: boolean) => `${CALL_BAR_BUTTON_CLASS} ${CALL_BAR_HOVER_LIFT} ${active ? "!bg-white/15 !text-white hover:!bg-white/25" : "!bg-transparent !text-stone-300 hover:!bg-white/10 hover:!text-white"}`;

/* Os controles do player não somem com foco de teclado dentro dele nem com um menu
   da barra de chamada aberto (os popovers do workspace entram por portal no host). */
function playerControlsPinned(player: HTMLElement | null, popoverHost: HTMLElement | null) { const focused = document.activeElement; return Boolean(popoverHost?.childElementCount) || Boolean(player && focused && player.contains(focused) && focused.matches(":focus-visible")); }

const RoomClient = forwardRef<RoomClientHandle, RoomClientProps>(function RoomClient(
  { user, channel, activeVoiceChannelId, callRoomId = channel.id, stageMenuItems, messageScope = "channel", canModerateMessages = false, voiceSettings, directPeerName, directPeerId, directPeerPresence = "invisible", masterVolume = 1, memberVolumes = EMPTY_MEMBER_VOLUMES, micGain = 1, onOpenProfile, onStartPrivateCall, onOpenMembers, membersPanelOpen = false, onVoicePresenceUpsert, onVoicePresenceRemove, onLocalVoiceActivity, onMediaStateChange, onVoiceChannelUnavailable, mobileVoiceLabel, mobileVoiceHangupTitle, onMobileVoiceHangup, onToggleMic, onToggleOutput, audioMenu = "", onToggleAudioMenu, soundboardOpen = false, onToggleSoundboard, onFullscreenPopoverHost, onCallBarPopoverHost, onReturnToCall, soundboardVolume = DEFAULT_SOUNDBOARD_PREFS.volume, soundboardMuted = false, onSoundboardActivity, navigationSlot, headerActions, channelTopic, authorDirectory, callParticipants = EMPTY_CALL_PARTICIPANTS, onInviteToCall, onOpenParticipantMenu, onSpeakingChange, onCallConnectionStateChange, prioritizeSpeakers = false, showNonVideoParticipants = true, qualityReports: qualityReportsOn = true },
  ref,
) {
  const videoRef = useRef<HTMLVideoElement>(null);
  // Palco da chamada (painel de mídia): a barra some sozinha com transmissões na tela. Tela cheia é sempre de UM player
  // (o ampliado, um quadradinho ou a janela separada), nunca do palco inteiro com cabeçalho e barra.
  const stageRef = useRef<HTMLElement>(null);
  const stageIdleTimerRef = useRef<number | null>(null);
  const [stageIdle, setStageIdle] = useState(false);
  // Menu "…" da barra da chamada (soundboard e opções de áudio): fecha com Esc e com clique fora.
  const [callMoreOpen, setCallMoreOpen] = useState(false);
  useEffect(() => {
    if (!callMoreOpen) return;
    const onPointerDown = (event: PointerEvent) => { if (!(event.target instanceof Element) || !event.target.closest(".call-more-root")) setCallMoreOpen(false); };
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") { event.stopPropagation(); setCallMoreOpen(false); } };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown, true);
    return () => { document.removeEventListener("pointerdown", onPointerDown); document.removeEventListener("keydown", onKeyDown, true); };
  }, [callMoreOpen]);
  const streamVideoRef = useRef<HTMLVideoElement>(null);
  const playerShellRef = useRef<HTMLDivElement>(null);
  const fullscreenPopoverHostRef = useRef<HTMLDivElement | null>(null);
  const bindFullscreenPopoverHost = useCallback((node: HTMLDivElement | null) => { fullscreenPopoverHostRef.current = node; onFullscreenPopoverHost?.(node); }, [onFullscreenPopoverHost]);
  // Um <audio> por tela de outra pessoa que está sendo assistida (no palco, na grade, em outra janela ou no miniplayer):
  // cada transmissão toca uma vez só, com o próprio volume; os <video> são sempre mudos.
  const screenAudiosRef = useRef(new Map<string, HTMLAudioElement>());
  const audibleScreenIdsRef = useRef<ReadonlySet<string>>(new Set());
  const streamVolumesRef = useRef<StreamVolumes>({});
  const rememberedStreamVolumesRef = useRef(new Map<string, number>());
  // Volume das telas sem valor próprio: o volume único de antes ("dispeak-screen-volume"), lido uma vez.
  const defaultStreamVolumeRef = useRef(1);
  // Transmissões abertas em outra janela (about:blank do mesmo documento, desenhado por portal).
  const popoutWindowsRef = useRef(new Map<string, Window>());
  const popoutSlotsRef = useRef(new Map<string, number>());
  const chatLogRef = useRef<HTMLDivElement>(null);
  // Rolagem do chat: acompanha o fim só se a pessoa já estava nele; ao entrar uma página antiga por cima, a leitura não sai do lugar.
  const chatPinnedToEndRef = useRef(true);
  const chatViewKeyRef = useRef("");
  const olderPageAnchorRef = useRef<{ height: number; top: number } | null>(null);
  const messageEndpointRef = useRef("");
  const screenVolumeRef = useRef(1);
  const previousScreenVolumeRef = useRef(1);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const remoteScreenStreamRef = useRef<MediaStream | null>(null);
  const remoteScreenOwnerRef = useRef<string | null>(null);
  const remoteScreenStreamIdsRef = useRef(new Set<string>());
  const remoteBroadcastsRef = useRef<RemoteBroadcast[]>([]);
  const stoppedBroadcastsRef = useRef(new Set<string>());
  const selectedViewRef = useRef("");
  // Espelho de callGridOpen para os caminhos assíncronos (publicar tela/webcam) não roubarem a grade com auto-seleção.
  const callGridOpenRef = useRef(false);
  // Pedido de "Assistir" em andamento (room-client/live-watch.ts). Sobrevive a
  // closeVoiceMesh de propósito: o pedido costuma chegar ANTES da malha da
  // sala nova existir, e o desmonte da malha antiga (efeito de
  // activeVoiceChannelId) apagava o pedido — o player nunca abria.
  const liveWatchRef = useRef<LiveWatchState>(LIVE_WATCH_IDLE);
  const liveWatchTimerRef = useRef<number | null>(null);
  const remoteTrackStreamsRef = useRef(new Map<string, MediaStream>());
  const pendingRemoteAudioTimersRef = useRef(new Map<string, number>());
  const persistedMediaUrlsRef = useRef(new Set<string>());
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordingStreamRef = useRef<MediaStream | null>(null);
  const recordingChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<number | null>(null);
  const cancelRecordingRef = useRef(false);
  const typingStopTimerRef = useRef<number | null>(null);
  const lastTypingTouchRef = useRef(0);
  const micStreamRef = useRef<MediaStream | null>(null);
  const voiceSuppressorRef = useRef<VoiceSuppressorHandle | null>(null);
  // AudioBuffer decodificado não é amarrado ao AudioContext que o decodificou —
  // cache por URL de mp3, nunca rebusca/redecodifica o mesmo som (ver
  // app/room-client/soundboard.ts).
  const soundboardCacheRef = useRef<Map<string, AudioBuffer>>(new Map());
  // Contexto só de reprodução dos sons (meus e dos outros), criado no primeiro
  // som e fechado ao desmontar — fora do grafo do microfone, que é recriado a
  // cada troca de perfil/dispositivo.
  const soundboardPlaybackRef = useRef<AudioContext | null>(null);
  // Volume geral dos efeitos: todo som passa por aqui, então mudar o volume ou
  // silenciar vale na hora, inclusive para o som que já está tocando.
  const soundboardMasterGainRef = useRef<GainNode | null>(null);
  const soundboardOutputRef = useRef<{ node: AudioNode; dispose(): void } | null>(null);
  // O datachannel guarda o handler da renderização em que abriu: volume/mudo
  // e o aviso ao workspace precisam vir de um ref, não do closure.
  const soundboardLastPlayRef = useRef(new Map<string, number>());
  const soundboardMixRef = useRef({ volume: soundboardVolume, muted: soundboardMuted, masterVolume, memberVolumes, onActivity: onSoundboardActivity });
  // Supressores em worklet que já falharam (montar ou rodar) nesta aba — não
  // são tentados de novo; a cadeia cai para o filtro do navegador (ver
  // onSuppressorError em createVoiceSuppressor).
  const brokenNeuralSuppressorsRef = useRef<Set<WorkletSuppressor>>(new Set());
  const micGainRef = useRef(1);
  // Preferências com que a cadeia atual foi montada: decide se uma troca é ao vivo (supressor/sensibilidade) ou reabre o microfone.
  const appliedVoiceSettingsRef = useRef<VoiceSettings | null>(null);
  // Último relatório do gate (medidor da sensibilidade nas configurações).
  const voiceGateLevelRef = useRef<VoiceGateLevel | null>(null);
  // Gate que está mandando relatórios agora e o prazo para desligá-los (ver readVoiceGateLevel).
  const gateReportingRef = useRef<VoiceGateNode | null>(null);
  const gateReportTimerRef = useRef<number | null>(null);
  // Anel de quem fala (app/voice-activity.ts): calculado AQUI a partir do áudio — um AnalyserNode no que sai do
  // meu microfone ("local") e um no que chega de cada sessão —, lido a cada 50 ms num contexto só de análise.
  const speakingContextRef = useRef<AudioContext | null>(null);
  const speakingProbesRef = useRef(new Map<string, SpeakingProbe>());
  const speakingTimerRef = useRef<number | null>(null);
  const speakingLastTickRef = useRef(0);
  const localSpeakingRef = useRef(false);
  // Reforço automático de quem fala baixo, por sessão (multiplica o volume por pessoa).
  const playbackBoostRef = useRef(new Map<string, number>());
  const playbackMixRef = useRef({ masterVolume, memberVolumes });
  const onSpeakingChangeRef = useRef(onSpeakingChange);
  const signalSocketRef = useRef<WebSocket | null>(null);
  const rtcConfigRef = useRef<RTCConfiguration>(baseRtcConfig);
  const voiceMeshPeersRef = useRef(new Map<string, RTCPeerConnection>());
  const voiceMeshChannelsRef = useRef(new Map<string, RTCDataChannel>());
  const voiceMeshAudiosRef = useRef(new Map<string, HTMLAudioElement>());
  const voiceMeshMicSendersRef = useRef(new Map<string, RTCRtpSender>());
  const voicePeerInfoBySessionRef = useRef(new Map<string, PeerInfo>());
  const screenMeshSendersRef = useRef(new Map<string, ScreenSenders>());
  const sfuSessionRef = useRef<CloudflareSfuSession | null>(null);
  const sfuSessionPromiseRef = useRef<Promise<CloudflareSfuSession | null> | null>(null);
  const sfuUnavailableRef = useRef(false);
  // Máquina de estados da autorrecuperação de sessão SFU (epoch-based, ver
  // app/room-client/sfu-recovery-controller.ts) — uma única recuperação em
  // voo, cada episódio com seu próprio snapshot do que precisa ser restaurado.
  const sfuRecoveryControllerRef = useRef(new SfuRecoveryController<CloudflareSfuSession>({
    wait: (ms) => new Promise((resolve) => window.setTimeout(resolve, ms)),
  }));
  // Preenchido por beginSfuRecovery só enquanto uma recuperação está em voo —
  // cancelSfuRecovery() usa isto para nunca deixar `sfuSessionPromiseRef`
  // travado numa promise que ia resolver só quando o controller chamasse
  // onRecovered/onExhausted, o que nunca acontece se a recuperação foi
  // cancelada no meio (sair da sala/parar a transmissão).
  const sfuRecoverySettleRef = useRef<((session: CloudflareSfuSession | null) => void) | null>(null);
  const screenSfuPublicationRef = useRef<SfuPublication | null>(null);
  const screenTransportStartingRef = useRef(false);
  // Persistência da chamada/transmissão (2026-11-01) — ver room-client/call-connection-state.ts.
  // Fase da sessão SFU vigente (onStateChange), recuperação da MINHA tela em andamento, ponte
  // P2P aberta enquanto o SFU não volta, motivo da desistência final e o vigia do envio.
  const sfuPhaseRef = useRef<SfuConnectionPhase | null>(null);
  const screenRecoveringRef = useRef(false);
  const screenRecoveryStartedAtRef = useRef<number | null>(null);
  const screenMeshBridgeRef = useRef(false);
  const screenPublishRetryTimerRef = useRef<number | null>(null);
  const screenErrorRef = useRef<string | null>(null);
  const screenErrorTimerRef = useRef<number | null>(null);
  const outboundStallRef = useRef<OutboundStallState | null>(null);
  // Freio entre recuperações disparadas pelo vigia do envio (60 s, dobrando) — ver stepOutboundRecoveryGate.
  const outboundRecoveryGateRef = useRef(OUTBOUND_RECOVERY_GATE_IDLE);
  // Época das tentativas de publicar a minha tela (A3/M4) e a ponte P2P: quais pares receberam
  // a tela COMO ponte (só esses são desfeitos na retirada), de qual stream, e o timer da retirada.
  const screenPublishEpochRef = useRef(0);
  const screenMeshBridgeSessionsRef = useRef(new Set<string>());
  // Quem assiste: transmissões que caíram na reserva P2P e esperam voltar ao SFU (sfu-return.ts), e o último anúncio
  // SFU de cada uma (para assinar de novo sem esperar outro media_state).
  const sfuReturnRef = useRef(new Map<string, { attempt: number; timer: number | null }>());
  const sfuAnnouncedRef = useRef(new Map<string, { senderSessionId: string; senderUserId: string; streamId: string; kind: "screen" | "camera"; displayName: string; tracks: SfuTrackDescriptor[]; e2ee: boolean }>());
  const screenMeshBridgeStreamIdRef = useRef<string | null>(null);
  const screenBridgeRetireTimerRef = useRef<number | null>(null);
  // Último 4012 (lease perdido): um segundo em menos de 5 min não vira laço de reentrada.
  const sessionLostAtRef = useRef<number | null>(null);
  const sessionFlappingUntilRef = useRef<number | null>(null);
  const republishRequestedAtRef = useRef(new Map<string, number>());
  const republishHandledAtRef = useRef(0);
  // Camadas de voz/presença: confirmada pelo servidor (signal_ready, heartbeat_ack.rosterActive),
  // alguma sessão já confirmada neste episódio, sinalização fora além dos 60 s (a malha caiu, mas
  // segue tentando), próxima tentativa agendada e "a próxima entrada é uma sessão nova" (4012).
  const presenceConfirmedRef = useRef(false);
  const everConfirmedRef = useRef(false);
  const offlineRetryingRef = useRef(false);
  const nextReconnectAtRef = useRef<number | null>(null);
  const forceFreshSessionRef = useRef(false);
  // Relatório de conexão presa (connection-report.ts, ADR 0006 extensão de 2026-12-02): o episódio em curso e o último
  // de cada coisa que a linha do tempo registra (preenchidos pelos callbacks da conexão no efeito de voz).
  const connectionEpisodeRef = useRef<ConnectionEpisode | null>(null);
  const connectionDiagRef = useRef<{ attempt: number; closeCode: number | null; closeReason: string | null; ticketStatus: number | null; resume: ConnectionResume; queueTimeouts: number; hardReset: boolean }>({ attempt: 0, closeCode: null, closeReason: null, ticketStatus: null, resume: null, queueTimeouts: 0, hardReset: false });
  const callConnectionRef = useRef<CallConnectionState>(CALL_CONNECTION_IDLE);
  const onCallConnectionStateChangeRef = useRef(onCallConnectionStateChange);
  const sfuRemoteTracksRef = useRef(new Map<string, SfuTrackDescriptor[]>());
  const sfuPendingBroadcastsRef = useRef(new Set<string>());
  const cameraMeshSendersRef = useRef(new Map<string, RTCRtpSender>());
  // Webcam publicada pelo SFU (ADR 0003); null = webcam pela malha (sem SFU, falha ou queda da sessão).
  const cameraSfuPublicationRef = useRef<SfuPublication | null>(null);
  // Chaves da criptografia ponta a ponta do SFU (ADR 0004): a minha e as de cada participante, trocadas pelo
  // datachannel P2P. Criado na primeira vez (e2eeKeys()).
  const e2eeKeysRef = useRef<E2eeKeyStore | null>(null);
  const e2eeRotationTimerRef = useRef<number | null>(null);
  // Transmissões assinadas cujo dono anunciou E2EE (broadcastId → true): quadro em claro nelas é descartado.
  const sfuBroadcastE2eeRef = useRef(new Map<string, boolean>());
  // Anúncios de tela/webcam de cada sessão, numa estrutura só (screen-announcements.ts): a capa "Assistir" é a tela
  // anunciada no SFU com faixas. Entrar na sala não baixa a transmissão de ninguém: a assinatura só acontece quando a
  // pessoa clica em Assistir. O backend é a fonte da verdade (snapshot em signal_ready).
  const announcementsRef = useRef(new MediaAnnouncements());
  const [announcedScreens, setAnnouncedScreens] = useState<MediaAnnouncement[]>([]);
  /** Imagem ou mensagem.txt aberta no visualizador do app (no lugar de abrir o CDN no navegador). */
  const [viewerMedia, setViewerMedia] = useState<ViewerMedia | null>(null);
  const closeViewer = useCallback(() => setViewerMedia(null), []);
  // Última resposta "essa transmissão acabou" por streamId (um espectador insistindo não vira enxurrada de media_stop).
  const endedStreamAnsweredAtRef = useRef(new Map<string, number>());
  const pendingIceRef = useRef(new Map<string, RTCIceCandidateInit[]>());
  const iceRestartTimersRef = useRef(new Map<string, number>());
  const iceRestartAttemptsRef = useRef(new Map<string, number>());
  // Só zera o contador de tentativas de restart quando a rota fica estável
  // por ICE_STABILITY_WINDOW_MS — ver handleIceConnectionState e
  // app/room-client/connection-recovery.ts (iceRouteIsStable).
  const iceStableSinceRef = useRef(new Map<string, number>());
  const connectivityWatchdogTimersRef = useRef(new Map<string, number>());
  // Oferta enviada ainda sem resposta, por par: timer do reenvio (ver offerResendDelayMs).
  const offerResendRef = useRef(new Map<string, number>());
  // Dá uma folga antes de refletir um estado "problemático" no peerStatus
  // visível (sidebar/roster) — ver PEER_STATUS_SETTLE_MS: um "disconnected"
  // de um único tick que se autorrecupera não deveria piscar o participante.
  const peerStatusSettleTimersRef = useRef(new Map<string, number>());
  // "Perfect negotiation" mínimo: sinaliza quando ESTE lado está com uma
  // oferta em voo para aquele par, para handleSignalMessage resolver glare
  // (colisão de ofertas) de forma determinística em vez de sempre dar
  // rollback na oferta local — ver isPolitePeer.
  const makingOfferRef = useRef(new Map<string, boolean>());
  // Fica true enquanto uma oferta recebida foi deliberadamente ignorada (lado
  // "não educado" em colisão) — candidatos ICE relacionados a ela também
  // precisam ser ignorados, não só a description.
  const ignoreOfferRef = useRef(new Map<string, boolean>());
  // Verdadeiro só durante o await de setRemoteDescription(answer) — fecha a
  // janela onde signalingState ainda não refletiu a resposta (implementação
  // de alguns navegadores demora um tick), evitando um falso "stable" no
  // meio da aplicação da resposta.
  const isSettingRemoteAnswerPendingRef = useRef(new Map<string, boolean>());
  // renegotiatePeer() não pode simplesmente desistir quando o par está no
  // meio de outra negociação — fica pendente aqui e é disparada de novo assim
  // que peer.onsignalingstatechange volta para "stable".
  const pendingRenegotiationRef = useRef(new Set<string>());
  const signalingPhaseRef = useRef<SignalingPhase>("idle");
  const signalingDisconnectedAtRef = useRef<number | null>(null);
  // Desde quando a sinalização está continuamente "ready" nesta tentativa —
  // null enquanto não está pronta. Ver SIGNAL_STABILITY_WINDOW_MS/armConnectivityWatchdog.
  const signalReadySinceRef = useRef<number | null>(null);
  const meshTeardownTimerRef = useRef<number | null>(null);
  // Preenchido pelo efeito de sinalização; permite ao botão manual "Tentar
  // novamente" (só aparece depois que a recuperação automática desiste, ver
  // peerStatus === "failed") forçar uma nova tentativa sem esperar o usuário
  // sair e entrar de novo na sala de voz.
  const manualRetryRef = useRef<(() => void) | null>(null);
  // Última sessão CONFIRMADA por um signal_ready — nunca escrita pelo ticket
  // (candidato) diretamente. Ver app/room-client/voice-signal-connection.ts e
  // decideSessionResumption em connection-recovery.ts.
  const localSessionIdRef = useRef("");
  // Instância viva da máquina de conexão do efeito de sinalização abaixo —
  // permite a handleSignalMessage (definida fora daquele efeito) confirmar um
  // signal_ready só se a época dele ainda for a vigente.
  const voiceSignalConnectionRef = useRef<VoiceSignalConnection<{ ticket: string; sessionId: string } & TurnConfiguration> | null>(null);
  // Fila de INTENÇÕES de sinalização (não de mensagens brutas) para quando
  // sendSignal falha por causa do WebSocket estar fechado — ver sendSignal,
  // flushPendingSignalIntents e app/room-client/signal-intent-queue.ts.
  const pendingSignalIntentsRef = useRef(new SignalIntentQueue());
  const screenSignalStateRef = useRef<{ active: true; streamId: string; publication: SfuPublication } | { active: false; streamId: string } | null>(null);
  const cameraSignalStateRef = useRef<{ active: false; streamId: string } | null>(null);
  const screenSharingRef = useRef(false);
  const outputMutedRef = useRef(false);
  const micMutedRef = useRef(false);
  const audioContextRef = useRef<AudioContext | null>(null);
  const desktopAudioContextRef = useRef<AudioContext | null>(null);
  const desktopGameCaptureActiveRef = useRef(false);
  // Última taxa da fonte informada pelo app nativo (capture.stats), para não chamar de gargalo o jogo parado.
  const nativeCaptureReadingRef = useRef<NativeCaptureReading | null>(null);
  // setInterval, não requestAnimationFrame: rAF é pausado/quase zerado pelo
  // navegador em aba oculta/sem foco, e esse loop é quem chama
  // broadcastVoiceActivity — com rAF, a presença "quente" de alguém
  // congelava pros outros sempre que essa pessoa saía de foco da aba do
  // Concord (bug relatado: anel verde só aparecia com a aba efetivamente
  // aberta). setInterval continua rodando em background (só mais
  // espaçado depois de um tempo oculto), o que já é suficiente aqui.
  const meterIntervalRef = useRef<number | null>(null);
  const meterSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const meterAnalyserRef = useRef<AnalyserNode | null>(null);
  const meterOwnsAudioContextRef = useRef(false);
  const lastActivitySentRef = useRef(0);
  const resolvedVotesRef = useRef(new Set<string>());
  const screenTuneTimerRef = useRef<number | null>(null);
  const screenProfileRef = useRef<ScreenQualityProfile>("clarity");
  const screenTargetFpsRef = useRef(30);
  // Relatório automático de transmissão ruim (ADR 0006): fontes que o coletor acompanha (minha tela e a tela que assisto),
  // transmissões que já geraram relatório nesta página e a preferência atual (lida pelo datachannel).
  const qualitySourcesRef = useRef(new Map<string, QualitySource>());
  const qualityReportedRef = useRef(new Set<string>());
  const qualityReportsRef = useRef(qualityReportsOn);
  // "Clicou em Assistir e nunca abriu" (ADR 0006, 2026-11-12, watch-report.ts): o log de diagnóstico do "Conectando…" da
  // tela pedida, o estado da assinatura no SFU de cada transmissão de tela e a chave estável desta página (sem anúncio).
  const watchDiagRef = useRef<{ userId: string; startedAt: number; log: StreamLogEntry[] } | null>(null);
  const watchSubscribeRef = useRef(new Map<string, { phase: string; error: string | null; tries: number }>());
  const watchPageKeyRef = useRef("");
  // Última codificação aplicada por sender da tela (ver applyScreenEncoding).
  const appliedScreenEncodingRef = useRef(new WeakMap<RTCRtpSender, string>());
  // Saúde da transmissão (room-client/stream-health.ts): leituras recentes do sender de vídeo, a decisão de baixar
  // a captura para 30 fps e o gargalo já avisado. Reiniciados a cada startScreenTuning.
  const screenHealthSamplesRef = useRef<StreamStatsSnapshot[]>([]);
  const captureAdaptationRef = useRef(CAPTURE_ADAPTATION_IDLE);
  const bottleneckNoticeRef = useRef(BOTTLENECK_NOTICE_IDLE);
  // Vigia do encoder por publicação no SFU (checkScreenEncoderFallback): já viu hardware e já avisou a queda da camada de cima.
  const screenEncoderWatchRef = useRef<{ publication: SfuPublication | null; sawHardware: boolean; warned: boolean }>({ publication: null, sawHardware: false, warned: false });
  // Prioridade da voz e teto pelo upload (room-client/voice-priority.ts): estado dos dois controles, a última leitura
  // (throttle de PRIORITY_SAMPLE_MS) e o aviso de upload baixo, uma vez por transmissão. Reiniciados a cada startScreenTuning.
  const voicePriorityRef = useRef(VOICE_PRIORITY_IDLE);
  const uploadCeilingRef = useRef(UPLOAD_CEILING_IDLE);
  const prioritySampledAtRef = useRef(0);
  const lowUploadNoticeShownRef = useRef(false);
  // Ping ao servidor (eco "ping"/"pong" pela sinalização): quem espera cada id.
  const signalPingsRef = useRef(new Map<string, () => void>());
  // Contadores da voz de cada par na leitura anterior do popover: a perda mostrada é a do intervalo.
  const voiceAudioCountersRef = useRef(new Map<string, AudioCounters>());
  const connectionTestRef = useRef<Promise<ConnectionTestResult> | null>(null);
  const syncMediaRef = useRef<SyncMedia | null>(null);
  const syncSessionRef = useRef<SyncSession | null>(null);
  const syncSourceResolvedAtRef = useRef(Number.NEGATIVE_INFINITY); // última busca do endereço seguro do vídeo (playback-sync.ts)
  // Epoch do anúncio de sessão sincronizada pelo WebSocket (plano de controle
  // confiável) — reaproveita o próprio session.id: já é gerado uma vez por
  // `crypto.randomUUID()` no início de cada sessão/troca de condutor (ver
  // startSyncSessionWithOptions/startYoutubeSync), então nunca é reaproveitado
  // entre sessões diferentes, exatamente a garantia que o backend exige.
  // `syncRevisionRef` é monotônica DENTRO desse epoch; zera quando o epoch muda.
  const syncEpochRef = useRef<string | null>(null);
  const syncRevisionRef = useRef(0);
  const syncHeartbeatRef = useRef<number | null>(null);
  const syncHeartbeatTickRef = useRef(0);
  const filmesJrQueueRef = useRef<FilmesJrQueue | null>(null);
  // "Continuar de onde parou" (room-client/catalog-progress.ts): sala/título/episódio que o condutor está gravando,
  // o minuto a buscar quando o vídeo carregar e o progresso salvo de cada título aberto nesta sala.
  const catalogProgressRef = useRef<{ roomId: string; titleId: string; playback: FilmesJrPlayback; lastSavedAt: number; finished: boolean } | null>(null);
  const catalogResumeSeekRef = useRef(0);
  const catalogProgressRequestRef = useRef("");
  const catalogSavedProgressRef = useRef(new Map<string, CatalogProgress | null>());
  const syncAutoplayRef = useRef(false);
  const lastSyncRef = useRef<{ position: number; paused: boolean; at: number } | null>(null);
  const youtubeContainerRef = useRef<HTMLDivElement>(null);
  const youtubePlayerRef = useRef<YouTubePlayerInstance | null>(null);
  const youtubeApiPromiseRef = useRef<Promise<YouTubeApi> | null>(null);
  const youtubeCorrectionRef = useRef<number | null>(null);
  const knownMessageIdsRef = useRef<Set<string> | null>(null);
  const messageInputRef = useRef<HTMLInputElement>(null);
  const onMediaStateChangeRef = useRef(onMediaStateChange);
  onMediaStateChangeRef.current = onMediaStateChange;
  const voiceSettingsRef = useRef(voiceSettings);
  voiceSettingsRef.current = voiceSettings;

  const [shareAudio, setShareAudio] = useState(true);
  const [shareProfile, setShareProfile] = useState<ScreenQualityProfile>("clarity");
  const [browserCaptureFps, setBrowserCaptureFps] = useState<BrowserCaptureFps>(30);
  const [shareModal, setShareModal] = useState(false);
  const [shareCaptureError, setShareCaptureError] = useState("");
  const [desktopSources, setDesktopSources] = useState<CaptureSource[]>([]);
  const [desktopDiagnostic, setDesktopDiagnostic] = useState<string | null>(null);
  const [desktopSourcesLoading, setDesktopSourcesLoading] = useState(false);
  const [desktopCaptureStarting, setDesktopCaptureStarting] = useState(false);
  const desktopCaptureStartingRef = useRef(false);
  const desktopNativeEndHandlingRef = useRef(false);
  const stopCurrentScreenRef = useRef<(renegotiate: boolean) => Promise<void>>(async () => undefined);
  // A minha janela transmitida pelo app desktop está minimizada (capture.stats do nativo).
  const nativeSourceMinimizedRef = useRef(false);
  const announceSourceMinimizedRef = useRef<(minimized: boolean) => void>(() => undefined);
  const [desktopCaptureState, setDesktopCaptureState] = useState<CaptureState | null>(null);
  const [desktopTab, setDesktopTab] = useState<"screen" | "window">("window");
  const [desktopSelectedKey, setDesktopSelectedKey] = useState<string | null>(null);
  const [desktopQuality, setDesktopQuality] = useState<480 | 720 | 1080>(1080);
  const [desktopFps, setDesktopFps] = useState<15 | 30 | 60>(30);
  const desktopFilteredSources = desktopSources.filter((source) => source.kind === desktopTab);
  const desktopSelectedSource = desktopFilteredSources.find((source) => desktopSourceKey(source) === desktopSelectedKey) ?? null;
  const [screenSharing, setScreenSharing] = useState(false);
  // Gargalo estável de quem transmite (muda raramente): bolinha no botão da transmissão, rodapé do player e depuração.
  const [screenBottleneck, setScreenBottleneck] = useState<ScreenBottleneck | null>(null);
  // Teto automático da tela em vigor (prioridade da voz / upload) — muda no máximo a cada 5 s, para o painel de depuração.
  const [screenCeiling, setScreenCeiling] = useState<{ kbps: number; reason: CeilingReason } | null>(null);
  const [cameraSharing, setCameraSharing] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [, setReceivingScreen] = useState(false);
  const [remoteBroadcasts, setRemoteBroadcasts] = useState<RemoteBroadcast[]>([]);
  // Quem assiste cada tela (stream-viewers.ts): `watch_state` de cada par pelo datachannel, por sessão. O ref espelha o
  // estado para o diff síncrono do som; o que eu assisto vai em watchedScreensRef (reenviado a cada canal que abre).
  const [screenWatchers, setScreenWatchers] = useState<ScreenWatchers>(EMPTY_SCREEN_WATCHERS);
  const screenWatchersRef = useRef<ScreenWatchers>(EMPTY_SCREEN_WATCHERS);
  const watchedScreensRef = useRef<string[]>([]);
  const viewerDroppedAtRef = useRef(new Map<string, number>());
  // Sessões cuja janela transmitida pelo app desktop está minimizada (screen_source_state).
  const [minimizedScreenSessions, setMinimizedScreenSessions] = useState<ReadonlySet<string>>(() => new Set());
  const [selectedBroadcastId, setSelectedBroadcastId] = useState("");
  const [callGridOpen, setCallGridOpen] = useState(false);
  // Foco sem player: id do quadradinho em destaque (participante sem webcam ou tela ainda não assistida). Fonte com player usa selectedBroadcastId.
  const [pinnedTileId, setPinnedTileId] = useState("");
  // "Só transmissões": a grade mostra apenas telas. Escondidas = as que não dá para deixar de baixar (a minha, as recebidas por P2P).
  const [streamsOnly, setStreamsOnly] = useState(false);
  const [hiddenSplitIds, setHiddenSplitIds] = useState<ReadonlySet<string>>(new Set());
  const [micMuted, setMicMuted] = useState(false);
  const [outputMuted, setOutputMutedState] = useState(false);
  const [screenVolume, setScreenVolume] = useState(1);
  const [screenHasAudio, setScreenHasAudio] = useState(false);
  const [streamVolumes, setStreamVolumes] = useState<StreamVolumes>({});
  // Volume LOCAL do YouTube de quem não conduz (room-client/youtube-volume.ts): nunca vai para a sala.
  const [youtubeVolume, setYoutubeVolume] = useState<YoutubeVolume>(DEFAULT_YOUTUBE_VOLUME);
  const youtubeVolumeRef = useRef<YoutubeVolume>(DEFAULT_YOUTUBE_VOLUME);
  const [streamPopouts, setStreamPopouts] = useState<ReadonlyArray<{ id: string; win: Window }>>([]);
  // Fora da sala de voz assistindo algo: o palco some e a fonte continua no miniplayer.
  const [callViewMinimized, setCallViewMinimized] = useState(false);
  const [miniplayerSourceId, setMiniplayerSourceId] = useState("");
  const [playerFullscreen, setPlayerFullscreen] = useState(false);
  const [pictureInPicture, setPictureInPicture] = useState(false);
  // o PiP aberto é o do player de transmissão: a tela dele (a selecionada) continua audível com o palco fechado (ver
  // audibleScreenIdsFor) — segue a seleção, então republicação e troca de tela com o PiP aberto não o deixam mudo
  const [streamPictureInPicture, setStreamPictureInPicture] = useState(false);
  // o <video> do player ficou mudo porque o navegador recusou tocar com som (applyPlayerSound), não por pedido da pessoa
  const playerAutoplayMuteRef = useRef(false);
  // ponto na linha da barra da chamada (à direita) onde os botões da tela compartilhada entram por portal
  const [streamButtonsHost, setStreamButtonsHost] = useState<HTMLDivElement | null>(null);
  const [pictureInPictureSupported, setPictureInPictureSupported] = useState(false);
  const [audioPlaybackBlocked, setAudioPlaybackBlocked] = useState(false);
  // Nível cru do medidor (0–100, a cada 80 ms): ref, não estado — nada o desenha aqui, e como estado ele re-renderizava a sala inteira 12×/s.
  const micLevelRef = useRef(0);
  const [peerStatus, setPeerStatus] = useState<"offline" | "waiting" | "connecting" | "recovering" | "connected" | "degraded" | "failed">("offline");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  /* só apresentação: endpoint cuja primeira carga já terminou; diferente do atual = histórico ainda carregando */
  const [loadedMessagesEndpoint, setLoadedMessagesEndpoint] = useState("");
  const [message, setMessage] = useState("");
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionCandidates, setMentionCandidates] = useState<MentionCandidate[]>([]);
  const [messageSearch, setMessageSearch] = useState("");
  const [chatToolsOpen, setChatToolsOpen] = useState(false);
  const [liveSourcePickerOpen, setLiveSourcePickerOpen] = useState(false);
  const [liveWatch, setLiveWatchState] = useState<LiveWatchState>(LIVE_WATCH_IDLE);
  // Depuração da transmissão (taxa, fps, resolução, encoder…): para todos. A preferência é local.
  const [streamDebug, setStreamDebug] = useState(() => { try { return localStorage.getItem(STREAM_DEBUG_STORAGE_KEY) === "1"; } catch { return false; } });
  const [chatMediaTab, setChatMediaTab] = useState<ChatMediaTab>("gifs");
  const [reactionPicker, setReactionPicker] = useState<{ messageId: string; left: number; top: number } | null>(null);
  const [reactionTab, setReactionTab] = useState<"emoji" | "sticker">("emoji");
  const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null);
  const [editingMessage, setEditingMessage] = useState<ChatMessage | null>(null);
  const [historyComplete, setHistoryComplete] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [pendingRemoval, setPendingRemoval] = useState<{ kind: "message"; message: ChatMessage } | { kind: "sticker"; sticker: UserSticker } | null>(null);
  const [removing, setRemoving] = useState(false);
  const [editBody, setEditBody] = useState("");
  const [mediaSearch, setMediaSearch] = useState("");
  const [stickerComposerOpen, setStickerComposerOpen] = useState(false);
  const [gifQuery, setGifQuery] = useState("");
  const [gifResults, setGifResults] = useState<GifResult[]>([]);
  const [gifFeatured, setGifFeatured] = useState<GifResult[]>([]);
  const [gifNext, setGifNext] = useState("");
  const [gifLoading, setGifLoading] = useState(false);
  const [gifError, setGifError] = useState("");
  const [gifSubTab, setGifSubTab] = useState<"discover" | "favorites">("discover");
  const [gifFavorites, setGifFavorites] = useState<GifResult[]>(() => { try { return JSON.parse(localStorage.getItem(GIF_FAVORITES_KEY) ?? "[]"); } catch { return []; } });
  // Anexos esperando o envio (composer-attachments.ts): cada um sobe ao R2 assim que entra na fila; a prévia de imagem é uma
  // URL de objeto local, revogada ao remover, ao enviar, ao trocar de conversa e ao desmontar.
  const [pendingAttachments, setPendingAttachments] = useState<PendingAttachment[]>([]);
  const attachmentPreviewUrlsRef = useRef(new Set<string>());
  // ids na fila, atualizado na hora (o limite de anexos não pode esperar o setState de vários arquivos soltos juntos)
  const pendingAttachmentIdsRef = useRef(new Set<string>());
  const [sendingMessage, setSendingMessage] = useState(false);
  const [stickers, setStickers] = useState<UserSticker[]>([]);
  const [stickerName, setStickerName] = useState("");
  const [stickerUrl, setStickerUrl] = useState("");
  const [mediaUploading, setMediaUploading] = useState(false);
  const [attachDragging, setAttachDragging] = useState(false);
  const attachDragDepthRef = useRef(0);
  const [recordingAudio, setRecordingAudio] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [typingUsers, setTypingUsers] = useState<{ userId: string; displayName: string }[]>([]);
  // Configurações → Aparência/Acessibilidade/Mensagens e mídia/Privacidade/Avançado (workspace-client/app-preferences.ts)
  const preferences = useAppPreferences();
  const compactMessages = preferences.messageDisplay === "compact";
  const [notice, setNotice, dismissNotice] = useNotice();
  const [vote, setVote] = useState<VoteState | null>(null);
  const [, setPlaybackPaused] = useState(false);
  const [syncSession, setSyncSession] = useState<SyncSession | null>(null);
  const [syncMedia, setSyncMedia] = useState<SyncMedia | null>(null);
  const [syncUrl, setSyncUrl] = useState("");
  const [syncModal, setSyncModal] = useState(false);
  const [syncSourceTab, setSyncSourceTab] = useState<SyncSourceTab>("catalog");
  const [youtubeQuery, setYoutubeQuery] = useState("");
  const [youtubeResults, setYoutubeResults] = useState<YouTubeVideo[]>([]);
  const [youtubeSearching, setYoutubeSearching] = useState(false);
  const [youtubeSearchError, setYoutubeSearchError] = useState("");
  const [filmesJrQuery, setFilmesJrQuery] = useState("");
  const [filmesJrFeatured, setFilmesJrFeatured] = useState<FilmesJrTitle[]>([]);
  const [filmesJrResults, setFilmesJrResults] = useState<FilmesJrTitle[]>([]);
  const [filmesJrSelected, setFilmesJrSelected] = useState<FilmesJrTitle | null>(null);
  const [filmesJrSelectedSeason, setFilmesJrSelectedSeason] = useState<number | null>(null);
  const [filmesJrSelectedProgress, setFilmesJrSelectedProgress] = useState<CatalogProgress | null>(null);
  const [catalogResumeHint, setCatalogResumeHint] = useState<{ label: string; sessionId: string } | null>(null);
  const [filmesJrEpisodesOpen, setFilmesJrEpisodesOpen] = useState(false);
  const [filmesJrEpisodesSeason, setFilmesJrEpisodesSeason] = useState<number | null>(null);
  const [filmesJrSearching, setFilmesJrSearching] = useState(false);
  const [filmesJrSearchError, setFilmesJrSearchError] = useState("");
  const [syncReady, setSyncReady] = useState<Record<string, string>>({});
  const [syncPosition, setSyncPosition] = useState(0);
  const [syncDuration, setSyncDuration] = useState(0);
  const [syncPlayerPaused, setSyncPlayerPaused] = useState(true);
  // O que está de fato rodando no microfone (pode ser o filtro do navegador depois de uma falha) — popover de estatísticas.
  const [voiceSuppressionMode, setVoiceSuppressionMode] = useState<"loading" | "studio" | NoiseSuppressor>("off");
  const [chatOpenDuringBroadcast, setChatOpenDuringBroadcast] = useState(false);

  const isCurrentVoiceChannel = Boolean(activeVoiceChannelId) && activeVoiceChannelId === callRoomId;
  // Camera/tela nao dependem de estar olhando a sala conectada: o stream e a
  // malha P2P ja existem via activeVoiceChannelId, entao continuam funcionando
  // ao navegar para outro servidor sem soltar a chamada.
  const isConnectedToVoice = Boolean(activeVoiceChannelId);
  const messageEndpoint = messageScope === "direct" ? `/api/direct/${channel.id}/messages` : `/api/channels/${channel.id}/messages`;
  const typingEndpoint = `${messageEndpoint.replace(/\/messages$/, "")}/typing`;
  const mentionEndpoint = messageScope === "direct" ? `/api/direct/${channel.id}/mentions` : `/api/channels/${channel.id}/mentions`;
  // Trocou de conversa (ou desmontou): a fila de anexos é desta conversa — some, e as prévias locais são liberadas.
  useEffect(() => {
    const previews = attachmentPreviewUrlsRef.current;
    const pendingIds = pendingAttachmentIdsRef.current;
    return () => { previews.forEach((url) => revokeAttachmentPreview(url)); previews.clear(); pendingIds.clear(); setPendingAttachments([]); };
  }, [messageEndpoint]);
  const connected = peerStatus === "connected";
  // Mídia disponível não significa mídia aberta: entrar na voz mantém o chat
  // intacto. O player só ocupa a sala depois que o usuário escolhe uma fonte.
  const focusedBroadcast = Boolean(
    (selectedBroadcastId === "sync" && syncSession)
    || (selectedBroadcastId === "local-screen" && screenSharing)
    || (selectedBroadcastId === "local-camera" && cameraSharing)
    || remoteBroadcasts.some((item) => item.id === selectedBroadcastId),
  );
  // Quadradinhos da chamada (room-client/call-grid.tsx): sessão, telas/webcams e uma vaga por participante.
  const callSources: CallGridSource[] = [];
  // Plateia de cada tela (stream-viewers.ts): pares que avisaram pelo datachannel + eu, quando também assisto.
  const selfViewer: StreamViewer = { userId: user.id, displayName: user.displayName, avatarUrl: user.avatarUrl, accentColor: user.accentColor };
  const lookupViewer = (userId: string): StreamViewer | undefined => { const person = callParticipants.find((item) => item.userId === userId); return person && { userId, displayName: person.displayName, avatarUrl: person.avatarUrl, accentColor: person.accentColor }; };
  const viewersOf = (streamId: string, ownerUserId: string, watching: boolean) => streamViewers(screenWatchers, streamId, { ownerUserId, self: watching ? selfViewer : null, lookup: lookupViewer });
  // O anúncio da transmissão guarda o nome de quando começou; o do participante acompanha a troca de perfil.
  const currentName = (item: { userId: string; displayName: string }) => callParticipants.find((person) => person.userId === item.userId)?.displayName ?? item.displayName;
  if (screenStreamRef.current) callSources.push({ id: "local-screen", userId: user.id, displayName: user.displayName, kind: "screen", stream: screenStreamRef.current, local: true, viewers: viewersOf(screenStreamRef.current.id, user.id, false) });
  if (cameraStreamRef.current) callSources.push({ id: "local-camera", userId: user.id, displayName: user.displayName, kind: "camera", stream: cameraStreamRef.current, local: true });
  for (const item of remoteBroadcasts) callSources.push({ id: item.id, userId: item.userId, displayName: currentName(item), kind: item.kind, stream: item.stream, local: false, sourceMinimized: item.kind === "screen" && minimizedScreenSessions.has(item.sessionId), viewers: item.kind === "screen" ? viewersOf(streamIdOfBroadcast(item.id), item.userId, true) : undefined });
  const unwatchedScreens = announcedScreens.filter((item) => !remoteBroadcasts.some((broadcast) => broadcast.id === item.id));
  for (const item of unwatchedScreens) callSources.push({ id: item.id, userId: item.userId, displayName: currentName(item), kind: "screen", stream: null, local: false, viewers: viewersOf(streamIdOfBroadcast(item.id), item.userId, false) });
  const callTiles = buildCallTiles(isConnectedToVoice ? callParticipants : EMPTY_CALL_PARTICIPANTS, callSources, syncSession ? syncSession.mediaTitle : null);
  // Ordem da grade e da fileira (call-grid-layout.ts): telas primeiro, depois participantes; "Priorizar quem está falando" e
  // "Mostrar participantes sem vídeo" vêm das configurações de Voz e vídeo. Quem falou por último fica em ref (destaque padrão do Foco).
  const { ranks: speakerRanks, lastSpeakerRef } = useCallSpeakerRanks(isConnectedToVoice ? callParticipants : EMPTY_CALL_PARTICIPANTS, [...new Set(callSources.filter((source) => source.kind === "screen").map((source) => source.userId))], prioritizeSpeakers);
  const displayTiles = arrangeCallTiles(callTiles, { showNonVideo: showNonVideoParticipants, ranks: speakerRanks });
  // Painel aberto sem nada ampliado = grade; ampliar um quadradinho mostra o player de sempre e
  // os demais descem para a faixa de baixo (sem segundo <video> para a fonte ampliada).
  // A grade só existe com voz conectada: fora da chamada o pedido de grade fica guardado e
  // volta sozinho na próxima entrada.
  // Pedido de "Assistir" em andamento abre o player na hora (em "Conectando…"), antes da mídia chegar.
  // (o pedido feito em "Só transmissões" abre dentro da grade, sem o player).
  const liveWatchActive = liveWatch.phase !== "idle" && !liveWatch.request.inGrid && !focusedBroadcast;
  const splitConnectingUserId = liveWatch.phase === "connecting" && liveWatch.request.inGrid ? liveWatch.request.userId : null;
  const splitView = splitViewTiles(callTiles, { hiddenIds: hiddenSplitIds, connectingUserId: splitConnectingUserId });
  const gridTiles = streamsOnly ? splitView.shown : displayTiles;
  const liveWatchName = liveWatch.phase === "idle" ? "" : callParticipants.find((item) => item.userId === liveWatch.request.userId)?.displayName ?? "";
  // Destaque sem player (Foco): some sozinho — e a grade volta — quando o quadradinho fixado sai da chamada ou a tela dele termina.
  const pinnedTile = callGridOpen && isConnectedToVoice && !focusedBroadcast && !liveWatchActive && pinnedTileId ? callTiles.find((tile) => tile.id === pinnedTileId) ?? null : null;
  const callGridActive = callGridOpen && isConnectedToVoice && !focusedBroadcast && !liveWatchActive && !pinnedTile && callTiles.length > 0;
  const broadcastOpen = focusedBroadcast || liveWatchActive || callGridActive || Boolean(pinnedTile);
  // Minimizado (sala de texto/Amigos), o palco não aparece: a fonte segue no miniplayer.
  const broadcastActive = broadcastOpen && !callViewMinimized;
  // Sozinho na chamada: o próprio quadradinho e, acima da barra, os botões Convidar e Escolher atividade.
  const aloneInCall = callGridActive && callTiles.length === 1 && callTiles[0].kind === "participant";
  const callStageHidden = stageIdle && broadcastActive;
  // Fileira de membros do Foco: todos os outros, na ordem da grade, sem repetir o destaque (nem segundo <video> para a fonte ampliada).
  const callStripTiles = (streamsOnly ? splitView.screens : displayTiles).filter((tile) => tile.focusId !== selectedBroadcastId && tile.id !== pinnedTile?.id);
  const focusedStreamTrack = focusedBroadcast && selectedBroadcastId !== "sync" ? callSources.find((source) => source.id === selectedBroadcastId)?.stream?.getVideoTracks()[0] ?? null : null;
  // Depuração da transmissão para todos (decisão do dono, 2026-11-10): o painel só lê getStats local, nada vai ao servidor.
  // A exceção é o relatório automático de transmissão ruim (ADR 0006, qualityTick abaixo), com aviso e opção de desligar.
  const debugStreamTrack = focusedStreamTrack;
  const conductingSyncSession = Boolean(syncSession?.conductor);
  const selectedRemoteBroadcast = remoteBroadcasts.find((item) => item.id === selectedBroadcastId) ?? null;
  // Tela em destaque (player ampliado ou quadradinho fixado): a plateia dela vai também para o cabeçalho do palco.
  const focusedScreenSource = pinnedTile?.kind === "stream" ? pinnedTile.source : callSources.find((source) => source.id === selectedBroadcastId) ?? null;
  const focusedScreenViewers = focusedScreenSource?.kind === "screen" ? focusedScreenSource.viewers ?? [] : [];
  const viewingSyncSession = Boolean(syncSession && selectedBroadcastId === "sync");
  const viewingRemoteBroadcast = Boolean(selectedRemoteBroadcast);
  const watchingBroadcast = viewingSyncSession || viewingRemoteBroadcast;
  const showViewerControls = watchingBroadcast;
  const fullscreenCallBar = playerFullscreen && isConnectedToVoice;
  /* o controlador do player some com o mouse parado; fica fixo só para quem conduz a sessão, fora da tela cheia */
  const playerControlsAutoHide = !(viewingSyncSession && conductingSyncSession) || fullscreenCallBar;
  // Janelas separadas e miniplayer: só fonte com MediaStream (tela/webcam); a sessão toca no próprio player.
  const poppedOutIds = new Set(streamPopouts.map((item) => item.id));
  const liveSourceIds = new Set(callSources.filter((source) => source.stream).map((source) => source.id));
  const liveSourcesKey = [...liveSourceIds].sort().join("|");
  const selectedPoppedOut = Boolean(selectedBroadcastId) && poppedOutIds.has(selectedBroadcastId);
  const miniplayerSource = callViewMinimized && miniplayerSourceId && miniplayerSourceId !== "sync" ? callSources.find((source) => source.id === miniplayerSourceId && source.stream && !poppedOutIds.has(source.id)) ?? null : null;
  const miniplayerSync = callViewMinimized && miniplayerSourceId === "sync" && Boolean(syncSession);
  const miniplayerAvailable = Boolean(miniplayerSource) || miniplayerSync;
  // Telas que tocam áudio agora: a ampliada, a fixada no Foco, todas as assistidas na grade, as de outra janela e a do miniplayer.
  const audibleScreenIds = audibleScreenIdsFor({ screenIds: remoteBroadcasts.filter((item) => item.kind === "screen").map((item) => item.id).filter((id) => !(streamsOnly && callGridActive && !callViewMinimized && hiddenSplitIds.has(id) && !poppedOutIds.has(id))), poppedOutIds, minimized: callViewMinimized, miniplayerSourceId, stageActive: broadcastActive, selectedId: selectedBroadcastId, pinnedId: pinnedTile?.kind === "stream" ? pinnedTile.id : "", gridActive: callGridActive, pictureInPictureId: streamPictureInPicture ? selectedBroadcastId : "" });
  const audibleScreensKey = audibleScreenIds.join("|");
  const playerSourceKind = viewingSyncSession ? "sync" : selectedRemoteBroadcast?.kind ?? (selectedBroadcastId === "local-camera" ? "camera" : "screen");
  const playerActions = controllerActions({ kind: playerSourceKind, local: selectedBroadcastId === "local-screen" || selectedBroadcastId === "local-camera", hasStream: liveSourceIds.has(selectedBroadcastId), stoppable: Boolean(selectedRemoteBroadcast) && announcedScreens.some((item) => item.id === selectedBroadcastId), youtube: viewingSyncSession && syncSession?.kind === "youtube", conductor: Boolean(syncSession?.conductor) }, { variant: "player", popoutSupported: true, pictureInPictureSupported: true });
  const playerLabel = viewingSyncSession && syncSession ? syncSession.mediaTitle : selectedRemoteBroadcast?.displayName ?? user.displayName;
  const playerKicker = viewingSyncSession ? "Sessão sincronizada" : playerSourceKind === "camera" ? "Webcam ao vivo" : "Transmissão ao vivo";
  const voiceSuppressionLabel = voiceSuppressionMode === "loading" ? "Carregando…" : voiceSuppressionMode === "studio" ? "Estúdio (sem processamento)" : NOISE_SUPPRESSOR_LABELS[voiceSuppressionMode];
  const availableRemoteLiveCount = Number(Boolean(syncSession)) + remoteBroadcasts.length + unwatchedScreens.length;
  const liveSourceTrigger = !broadcastActive && availableRemoteLiveCount > 0 && <button type="button" className="live-source-trigger inline-flex h-8 items-center gap-1.5 rounded-lg bg-danger-600 px-2 text-xs font-bold text-white shadow-sm hover:bg-danger-700" aria-expanded={liveSourcePickerOpen} onClick={() => setLiveSourcePickerOpen((open) => !open)}><i className="h-1.5 w-1.5 rounded-full bg-white/90 ring-1 ring-white/35" />Ao vivo{availableRemoteLiveCount > 1 ? ` · ${availableRemoteLiveCount}` : ""}</button>;
  const callGridTrigger = !broadcastActive && isConnectedToVoice && callTiles.length > 0 && <IconButton size="sm" onClick={() => setCallGrid(true)} aria-label="Ver chamada em grade" title="Ver chamada em grade"><RiLayoutGridFill className="h-5 w-5" /></IconButton>;
  const visibleMessages = messageScope === "direct" && messageSearch.trim()
    ? messages.filter((item) => `${item.displayName} ${item.body}`.toLocaleLowerCase("pt-BR").includes(messageSearch.trim().toLocaleLowerCase("pt-BR")))
    : messages;
  const filmesJrVisibleTitles = filmesJrQuery.trim().length >= 2 ? filmesJrResults : filmesJrFeatured;
  const filmesJrQueue = filmesJrQueueRef.current;
  const filmesJrCurrentPlayback = filmesJrQueue?.playbacks[filmesJrQueue.currentIndex] ?? null;
  const syncCatalogDuration = catalogDurationSeconds(filmesJrCurrentPlayback?.durationMinutes);
  const effectiveSyncDuration = syncDuration > 0 ? syncDuration : syncCatalogDuration;
  const filmesJrPlayerSeasons = filmesJrQueue?.title.isSeries
    ? [...new Set(filmesJrQueue.playbacks.map((item) => item.seasonNumber).filter((value): value is number => value !== null && value !== undefined))]
      .sort((left, right) => left - right)
      .map((seasonNumber) => ({ seasonNumber, playbacks: filmesJrQueue.playbacks.filter((item) => item.seasonNumber === seasonNumber) }))
    : [];
  const filmesJrPlayerActiveSeason = filmesJrEpisodesSeason ?? filmesJrCurrentPlayback?.seasonNumber ?? filmesJrPlayerSeasons[0]?.seasonNumber ?? null;
  const hasFilmesJrEpisodeList = Boolean(filmesJrQueue?.title.isSeries && filmesJrPlayerSeasons.length);
  const hasNextFilmesJrEpisode = Boolean(filmesJrQueue && filmesJrQueue.currentIndex + 1 < filmesJrQueue.playbacks.length);
  const filmesJrSeasons = filmesJrSelected
    ? [...new Set(filmesJrSelected.playbacks.map((item) => item.seasonNumber).filter((value): value is number => value !== null && value !== undefined))].sort((left, right) => left - right)
    : [];
  const filmesJrActiveSeason = filmesJrSelectedSeason ?? filmesJrSeasons[0] ?? null;
  const filmesJrVisiblePlaybacks = filmesJrSelected
    ? normalizeCatalogPlaybacks(filmesJrSelected.playbacks)
      .filter((item) => filmesJrActiveSeason === null || item.seasonNumber === filmesJrActiveSeason)
    : [];
  const filmesJrLeadPlayback = filmesJrVisiblePlaybacks[0] ?? filmesJrSelected?.playbacks[0] ?? null;
  // Progresso salvo da sala: o botão principal retoma o episódio e o minuto (ou o próximo episódio, se esse terminou).
  const filmesJrResumePlan = filmesJrSelected && filmesJrSelectedProgress ? catalogResumePlan(normalizeCatalogPlaybacks(filmesJrSelected.playbacks), filmesJrSelectedProgress) : null;
  const filmesJrSelectedYear = filmesJrSelected ? catalogTitleYear(filmesJrSelected) : null;
  const filmesJrSelectedTags = filmesJrSelected ? catalogTitleTags(filmesJrSelected) : [];

  // Guarda os avisos "Concord:" para o "Copiar diagnóstico" (quem não abre o DevTools manda o porquê junto).
  useEffect(() => { installConcordEventCapture(); }, []);

  useEffect(() => {
    const savedVolume = Number(localStorage.getItem("dispeak-screen-volume") ?? Number.NaN);
    if (Number.isFinite(savedVolume) && savedVolume >= 0 && savedVolume <= 1) {
      screenVolumeRef.current = savedVolume;
      if (savedVolume > 0) previousScreenVolumeRef.current = savedVolume;
      setScreenVolume(savedVolume);
    }
    // Tela nova nasce no volume do player de sessão, mas nunca muda só porque um filme foi mutado.
    defaultStreamVolumeRef.current = defaultStreamVolumeFrom(localStorage.getItem("dispeak-screen-volume"));
    let savedStreamVolumes: StreamVolumes = {};
    try { savedStreamVolumes = parseStreamVolumes(localStorage.getItem(STREAM_VOLUMES_STORAGE_KEY)); } catch { /* armazenamento bloqueado: começa com o padrão */ }
    streamVolumesRef.current = savedStreamVolumes;
    setStreamVolumes(savedStreamVolumes);
    let savedYoutubeVolume = DEFAULT_YOUTUBE_VOLUME;
    try { savedYoutubeVolume = parseYoutubeVolume(localStorage.getItem(YOUTUBE_VOLUME_STORAGE_KEY)); } catch { /* armazenamento bloqueado: começa em 100% */ }
    youtubeVolumeRef.current = savedYoutubeVolume;
    setYoutubeVolume(savedYoutubeVolume);
    const savedProfile = localStorage.getItem("dispeak-screen-profile");
    if (savedProfile === "clarity" || savedProfile === "game") {
      screenProfileRef.current = savedProfile;
      setShareProfile(savedProfile);
    }
  }, []);

  useEffect(() => {
    const bridge = ensureConcordDesktopBridge();
    if (!bridge) return;
    const unsubscribeState = bridge.onCaptureState((state) => {
      setDesktopCaptureState(state);
      if ((state.state === "Idle" || state.state === "Failed") && desktopGameCaptureActiveRef.current && !desktopNativeEndHandlingRef.current) {
        desktopNativeEndHandlingRef.current = true;
        // O nativo já encerrou; evita mandar um segundo stop e esperar por um
        // Idle que corretamente não será emitido de novo.
        desktopGameCaptureActiveRef.current = false;
        void desktopAudioContextRef.current?.close();
        desktopAudioContextRef.current = null;
        void stopCurrentScreenRef.current(true).finally(() => {
          desktopNativeEndHandlingRef.current = false;
          if (state.reason) setNotice({ kind: "warning", title: "A transmissão nativa foi encerrada", description: state.reason });
        });
      }
    });
    const unsubscribeError = bridge.onCaptureError((error: CaptureErrorInfo) => {
      setShareCaptureError(error.message);
      if (!desktopCaptureStartingRef.current) setNotice({ kind: "error", title: error.message });
    });
    const unsubscribeStats = bridge.onCaptureStats?.((stats) => {
      nativeCaptureReadingRef.current = { at: Date.now(), sourceFps: stats.sourceFps };
      if (desktopGameCaptureActiveRef.current && stats.sourceMinimized !== nativeSourceMinimizedRef.current) announceSourceMinimizedRef.current(stats.sourceMinimized);
    }) ?? (() => undefined);
    return () => { unsubscribeState(); unsubscribeError(); unsubscribeStats(); };
  }, [setNotice]);

  useEffect(() => {
    if (shareModal && isConcordDesktop()) void refreshDesktopCaptureSources();
  }, [shareModal]);

  useEffect(() => {
    let active = true;
    let timer: number | null = null;
    let failures = 0;
    knownMessageIdsRef.current = null;
    messageEndpointRef.current = messageEndpoint;
    const loadMessages = async () => {
      try {
        const result = await api<{ messages: ChatMessage[] }>(messageEndpoint);
        if (!active) return;
        failures = 0;
        const known = knownMessageIdsRef.current;
        // menção a mim toca "mention" pelo workspace (notificação); aqui só a mensagem comum da conversa aberta
        if (known && newestUnknownMessages(result.messages, known).some((item) => item.userId !== user.id && !messageMentionsUsername(item.body, user.username))) playUiSound(messageScope === "direct" ? "message-direct" : "message");
        knownMessageIdsRef.current = new Set(result.messages.map((item) => item.id));
        // primeira carga desta conversa: troca tudo; depois, o histórico já carregado continua por cima
        if (known) setMessages((current) => mergeLatestPage(current, result.messages));
        else { setMessages(result.messages); setHistoryComplete(result.messages.length < MESSAGE_PAGE_SIZE); }
      } catch { failures += 1; }
      finally {
        setLoadedMessagesEndpoint(messageEndpoint);
        // reagenda só com o efeito vivo (if em vez de `return` dentro do finally — no-unsafe-finally)
        if (active) {
          const delay = failures === 0
            ? MESSAGE_POLL_INTERVAL_MS
            : computeBackoffDelayMs(failures, { baseMs: MESSAGE_POLL_INTERVAL_MS, capMs: MESSAGE_POLL_MAX_BACKOFF_MS });
          timer = window.setTimeout(() => void loadMessages(), delay);
        }
      }
    };
    void loadMessages();
    return () => { active = false; if (timer !== null) window.clearTimeout(timer); };
  }, [channel.id, messageEndpoint, messageScope, user.id]);

  useEffect(() => {
    let active = true;
    let timer: number | null = null;
    let failures = 0;
    const refreshTyping = async () => {
      try {
        const result = await api<{ users: { userId: string; displayName: string }[] }>(typingEndpoint, { cache: "no-store" });
        if (active) { failures = 0; setTypingUsers(result.users); }
      } catch { if (active) { failures += 1; setTypingUsers([]); } }
      finally {
        if (active) {
          const delay = failures === 0
            ? TYPING_POLL_INTERVAL_MS
            : computeBackoffDelayMs(failures, { baseMs: TYPING_POLL_INTERVAL_MS, capMs: TYPING_POLL_MAX_BACKOFF_MS });
          timer = window.setTimeout(() => void refreshTyping(), delay);
        }
      }
    };
    void refreshTyping();
    return () => {
      active = false;
      if (timer !== null) window.clearTimeout(timer);
      if (typingStopTimerRef.current) window.clearTimeout(typingStopTimerRef.current);
      void api(typingEndpoint, { method: "DELETE" }).catch(() => undefined);
    };
  }, [typingEndpoint]);

  useEffect(() => {
    if (mentionQuery === null) { setMentionCandidates([]); return; }
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const result = await api<{ users: MentionCandidate[] }>(`${mentionEndpoint}?q=${encodeURIComponent(mentionQuery)}`, { cache: "no-store" });
        if (active) setMentionCandidates(result.users);
      } catch { if (active) setMentionCandidates([]); }
    }, 120);
    return () => { active = false; window.clearTimeout(timer); };
  }, [mentionEndpoint, mentionQuery]);

  useEffect(() => {
    setMentionQuery(null);
    setMentionCandidates([]);
    closeMediaPicker();
    setLiveSourcePickerOpen(false);
    closeReactionPicker();
    setReplyingTo(null);
    setEditingMessage(null);
    setEditBody("");
  }, [channel.id, messageScope]);

  useEffect(() => {
    if (!chatToolsOpen && !liveSourcePickerOpen && mentionQuery === null && reactionPicker === null) return;
    const closeAllFloatingPanels = () => {
      closeMediaPicker();
      setLiveSourcePickerOpen(false);
      setMentionQuery(null);
      setMentionCandidates([]);
      closeReactionPicker();
    };
    const dismissFloatingPanels = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (chatToolsOpen && !target.closest(".media-picker, .chat-tool-toggle")) closeMediaPicker();
      if (liveSourcePickerOpen && !target.closest(".live-source-picker, .live-source-trigger")) setLiveSourcePickerOpen(false);
      if (mentionQuery !== null && !target.closest(".mention-suggestions, #chat-input")) {
        setMentionQuery(null);
        setMentionCandidates([]);
      }
      if (reactionPicker && !target.closest(".message-reaction-picker, .message-reaction-add")) closeReactionPicker();
    };
    const dismissOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") closeAllFloatingPanels(); };
    document.addEventListener("pointerdown", dismissFloatingPanels, true);
    document.addEventListener("keydown", dismissOnEscape);
    return () => { document.removeEventListener("pointerdown", dismissFloatingPanels, true); document.removeEventListener("keydown", dismissOnEscape); };
  }, [chatToolsOpen, liveSourcePickerOpen, mentionQuery, reactionPicker]);
  /* Esc fecha modais não-destrutivos da sala; votação e transmissão nunca são destrutivas ao fechar. */
  useEscapeClose(Boolean(vote), () => setVote(null));
  useEscapeClose(shareModal, () => { setShareCaptureError(""); setShareModal(false); });
  useEscapeClose(syncModal, closeSyncModal);
  useEscapeClose(Boolean(pendingRemoval) && !removing, () => setPendingRemoval(null));
  // Esc com uma fonte ampliada volta para a grade — nunca em tela cheia (o Esc é do navegador),
  // digitando, ou com algum modal/popover aberto (o Esc é dele).
  const escapeReturnsToGrid = (focusedBroadcast || Boolean(pinnedTile)) && callTiles.length > 1 && !playerFullscreen && !shareModal && !syncModal && !vote && !liveSourcePickerOpen && !filmesJrEpisodesOpen;
  const onEscapeToGrid = useEffectEvent(() => showCallGrid());
  useEffect(() => {
    if (!escapeReturnsToGrid) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || document.fullscreenElement || document.querySelector("[role='dialog']")) return;
      if (event.target instanceof HTMLElement && event.target.closest("input, textarea, select, [contenteditable='true']")) return;
      onEscapeToGrid();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [escapeReturnsToGrid]);

  useEffect(() => {
    onMediaStateChangeRef.current?.({ screen: screenSharing, camera: cameraSharing, movie: Boolean(syncSession), movieConductor: Boolean(syncSession?.conductor) });
  }, [cameraSharing, screenSharing, syncSession]);

  useEffect(() => () => onMediaStateChangeRef.current?.({ screen: false, camera: false, movie: false, movieConductor: false }), []);

  useEffect(() => {
    api<{ stickers: UserSticker[] }>("/api/stickers").then((result) => setStickers(result.stickers)).catch(() => undefined);
  }, []);

  const firstMessageId = messages[0]?.id ?? "";
  const lastMessage = messages.at(-1);
  const lastMessageId = lastMessage?.id ?? "";
  const lastMessageIsMine = lastMessage?.userId === user.id;
  useLayoutEffect(() => {
    const log = chatLogRef.current;
    if (!log) return;
    const anchor = olderPageAnchorRef.current;
    olderPageAnchorRef.current = null;
    if (anchor) { log.scrollTop = anchor.top + log.scrollHeight - anchor.height; return; }
    const viewKey = `${channel.id}|${messageSearch}|${loadedMessagesEndpoint}`;
    if (chatViewKeyRef.current !== viewKey || chatPinnedToEndRef.current || lastMessageIsMine) { log.scrollTop = log.scrollHeight; chatPinnedToEndRef.current = true; }
    chatViewKeyRef.current = viewKey;
  }, [channel.id, messageSearch, loadedMessagesEndpoint, firstMessageId, lastMessageId, lastMessageIsMine]);

  useEffect(() => {
    if (!chatToolsOpen || chatMediaTab !== "gifs") return;
    const query = gifQuery.trim();
    if (query.length < 2) { setGifResults([]); setGifNext(""); setGifError(""); return; }
    const controller = new AbortController();
    const timeout = window.setTimeout(async () => {
      setGifLoading(true);
      setGifError("");
      try {
        const result = await api<{ results: GifResult[]; next?: string }>(`/api/gifs/search?q=${encodeURIComponent(query)}`, { signal: controller.signal });
        setGifResults(result.results);
        setGifNext(result.next ?? "");
      } catch (caught) {
        if (!(caught instanceof DOMException && caught.name === "AbortError")) setGifError(caught instanceof Error ? caught.message : "Não foi possível buscar GIFs.");
      } finally {
        if (!controller.signal.aborted) setGifLoading(false);
      }
    }, 350);
    return () => { window.clearTimeout(timeout); controller.abort(); };
  }, [chatMediaTab, chatToolsOpen, gifQuery]);

  useEffect(() => {
    if (!chatToolsOpen || chatMediaTab !== "gifs" || gifQuery.trim().length >= 2 || gifFeatured.length) return;
    const controller = new AbortController();
    api<{ results: GifResult[] }>("/api/gifs/featured", { signal: controller.signal })
      .then((result) => setGifFeatured(result.results.slice(0, GIF_DISCOVERY_TERMS.length)))
      .catch(() => undefined);
    return () => controller.abort();
  }, [chatMediaTab, chatToolsOpen, gifFeatured.length, gifQuery]);

  useEffect(() => {
    if (!syncModal || syncSourceTab !== "youtube") return;
    const query = youtubeQuery.trim();
    if (query.length < 2) { setYoutubeResults([]); setYoutubeSearchError(""); return; }
    const controller = new AbortController();
    const timeout = window.setTimeout(async () => {
      setYoutubeSearching(true);
      setYoutubeSearchError("");
      try {
        const result = await api<{ results: YouTubeVideo[] }>(`/api/youtube/search?q=${encodeURIComponent(query)}`, { signal: controller.signal });
        setYoutubeResults(result.results);
      } catch (caught) {
        if (!(caught instanceof DOMException && caught.name === "AbortError")) setYoutubeSearchError(caught instanceof Error ? caught.message : "Não foi possível buscar vídeos.");
      } finally {
        if (!controller.signal.aborted) setYoutubeSearching(false);
      }
    }, 400);
    return () => { window.clearTimeout(timeout); controller.abort(); };
  }, [syncModal, syncSourceTab, youtubeQuery]);

  useEffect(() => {
    if (!syncModal || syncSourceTab !== "catalog" || (syncSession && !syncSession.conductor) || filmesJrFeatured.length || filmesJrQuery.trim().length >= 2) return;
    const controller = new AbortController();
    setFilmesJrSearching(true);
    setFilmesJrSearchError("");
    api<{ results: FilmesJrTitle[] }>("/api/filmesjr/featured", { signal: controller.signal })
      .then((result) => setFilmesJrFeatured(result.results))
      .catch((caught) => {
        if (!(caught instanceof DOMException && caught.name === "AbortError")) setFilmesJrSearchError(caught instanceof Error ? caught.message : "Não foi possível abrir o catálogo privado.");
      })
      .finally(() => { if (!controller.signal.aborted) setFilmesJrSearching(false); });
    return () => controller.abort();
  }, [filmesJrFeatured.length, filmesJrQuery, syncModal, syncSession, syncSourceTab]);

  useEffect(() => {
    if (!syncModal || syncSourceTab !== "catalog" || (syncSession && !syncSession.conductor)) return;
    const query = filmesJrQuery.trim();
    if (query.length < 2) { setFilmesJrResults([]); setFilmesJrSearchError(""); return; }
    const controller = new AbortController();
    const timeout = window.setTimeout(async () => {
      setFilmesJrSearching(true);
      setFilmesJrSearchError("");
      setFilmesJrSelected(null);
      setFilmesJrSelectedSeason(null);
      try {
        const result = await api<{ results: FilmesJrTitle[] }>(`/api/filmesjr/search?q=${encodeURIComponent(query)}`, { signal: controller.signal });
        setFilmesJrResults(result.results);
      } catch (caught) {
        if (!(caught instanceof DOMException && caught.name === "AbortError")) setFilmesJrSearchError(caught instanceof Error ? caught.message : "Não foi possível consultar o catálogo privado.");
      } finally {
        if (!controller.signal.aborted) setFilmesJrSearching(false);
      }
    }, 350);
    return () => { window.clearTimeout(timeout); controller.abort(); };
  }, [filmesJrQuery, syncModal, syncSession, syncSourceTab]);

  useEffect(() => { localStorage.setItem(GIF_FAVORITES_KEY, JSON.stringify(gifFavorites)); }, [gifFavorites]);

  useEffect(() => { remoteBroadcastsRef.current = remoteBroadcasts; }, [remoteBroadcasts]);
  // Abri ou fechei uma tela (inclusive em outra janela ou no miniplayer): conto aos pares. Só presença, nunca mídia.
  const watchedScreensKey = watchedScreenStreamIds(remoteBroadcasts).join("\n");
  useEffect(() => {
    const streams = watchedScreensKey ? watchedScreensKey.split("\n") : [];
    if (streams.join("\n") === watchedScreensRef.current.join("\n")) return;
    watchedScreensRef.current = streams;
    broadcastWire({ type: "watch_state", streams });
  }, [watchedScreensKey]);
  // Quem pediu para assistir uma tela já abre a sessão no SFU enquanto a malha
  // ainda negocia — antes ela só começava depois do anúncio pelo DataChannel,
  // somando a criação da sessão ao atraso de abrir a transmissão.
  const prewarmLiveWatchSfu = useEffectEvent(() => { void ensureSfuSession(); });
  useEffect(() => { if (liveWatch.phase === "connecting" && liveWatch.request.kind === "screen" && activeVoiceChannelId) prewarmLiveWatchSfu(); }, [liveWatch, activeVoiceChannelId]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      const stale = remoteBroadcastsRef.current.filter((item) => !item.stream.active || item.stream.getVideoTracks().every((track) => track.readyState === "ended"));
      for (const item of stale) removeRemoteBroadcast(item.id);
    }, 1800);
    return () => window.clearInterval(interval);
  }, []);


  // Áudio das telas assistidas: um <audio> por transmissão audível (ver audibleScreenIds), criado e solto aqui.
  // A tela que o player mostra E que está de fato à vista sempre toca (2026-11-11: no Dispeak Desktop ela ficava fora de
  // audibleScreenIds — aAudible:false no log com o áudio chegando — e mudo/volume não tinham onde agir). Escondida
  // (sala de texto, RoomClient montado sem aparecer) não tem retângulo na página e segue muda.
  const syncAudibleScreens = useEffectEvent(() => {
    const ids = new Set(audibleScreenIds);
    const player = streamVideoRef.current;
    const selected = remoteBroadcastsRef.current.find((item) => item.id === selectedViewRef.current);
    if (selected?.kind === "screen" && player && player.srcObject === selected.stream && player.isConnected && player.getClientRects().length > 0) {
      if (!ids.has(selected.id)) console.warn("Concord: a tela à vista no player estava fora das telas com som; tocando o som dela", audibleScreensWhy());
      ids.add(selected.id);
    }
    audibleScreenIdsRef.current = ids;
    syncScreenAudios();
  });
  useEffect(() => { syncAudibleScreens(); }, [audibleScreensKey, remoteBroadcasts, streamVolumes, selectedBroadcastId, broadcastActive, callViewMinimized]);

  // Relatório automático de transmissão ruim (ADR 0006, room-client/quality-report.ts): sem UI, a cada 1 s lê o log de
  // estatísticas da minha tela (envio) e da tela remota que o player mostra (recepção), guarda os últimos 60 s e, com
  // problema sustentado, grava mais 2 min e manda ao backend. Desligado nas configurações: não coleta, não dispara, não responde.
  useEffect(() => { qualityReportsRef.current = qualityReportsOn; if (!qualityReportsOn) watchDiagRef.current = null; }, [qualityReportsOn]);
  const qualityTick = useEffectEvent(async (isActive: () => boolean) => {
    const sources = qualitySourcesRef.current;
    const wanted = new Map<string, { direction: "in" | "out"; track: MediaStreamTrack; broadcasterUserId: string; streamId: string; senderSessionId: string; stream: MediaStream }>();
    const screen = screenStreamRef.current, ownTrack = screen?.getVideoTracks()[0];
    if (screenSharingRef.current && screen && ownTrack?.readyState === "live") wanted.set(`out:${user.id}:${screen.id}`, { direction: "out", track: ownTrack, broadcasterUserId: user.id, streamId: screen.id, senderSessionId: "", stream: screen });
    const watched = remoteBroadcastsRef.current.find((item) => item.id === selectedViewRef.current && item.kind === "screen");
    const watchedTrack = watched?.stream.getVideoTracks()[0];
    if (watched && watchedTrack?.readyState === "live") {
      const streamId = watched.id.slice(watched.sessionId.length + 1);
      wanted.set(`in:${watched.userId}:${streamId}`, { direction: "in", track: watchedTrack, broadcasterUserId: watched.userId, streamId, senderSessionId: watched.sessionId, stream: watched.stream });
    }
    // fonte que acabou (parei de transmitir/assistir): a parte gravada sai com o que tiver
    for (const [key, source] of sources) if (!wanted.has(key)) { sendQualityPart(source); sources.delete(key); }
    for (const [key, item] of wanted) {
      let source = sources.get(key);
      if (!source) {
        source = { direction: item.direction, trackId: item.track.id, broadcasterUserId: item.broadcasterUserId, streamId: item.streamId, senderSessionId: item.senderSessionId, roomId: activeVoiceChannelId, reader: streamLogReaderIdle(), log: [], watch: qualityWatchIdle(), recording: null, meta: { codec: null, implementation: null, hardware: null } };
        sources.set(key, source);
      }
      // faixa trocada na mesma transmissão (volta ao SFU, republicação): recomeça a leitura, mantém o log
      if (source.trackId !== item.track.id) { source.trackId = item.track.id; source.reader = streamLogReaderIdle(); }
      const report = await getStreamTrackStats(item.track).catch(() => null);
      const audio = item.direction === "in" ? await readScreenAudioSnapshot().catch(() => null) : undefined;
      const sharedAudio = item.direction === "out" ? await readSharedAudioSnapshot().catch(() => null) : undefined;
      if (!isActive()) return;
      const counters = report ? readStreamLogCounters(report.values(), item.direction === "out" ? screenCeiling?.kbps ?? null : null) : null;
      const step = counters ? stepStreamLog(source.reader, counters, sfuSessionRef.current?.e2eeStats ?? null, audio, Date.now(), sharedAudio) : null;
      if (counters && step) {
        source.meta = { codec: counters.codec, implementation: counters.implementation, hardware: counters.hardware };
        source.reader = step.reader;
        if (step.entry) appendStreamLog(source.log, step.entry, source.recording ? QUALITY_LOG_LIMIT : QUALITY_RING_SECONDS);
      }
      if (source.recording) { if (Date.now() >= source.recording.endsAt) sendQualityPart(source); continue; }
      if (!step) continue;
      if (qualityReportedRef.current.has(qualityBroadcastKey(source))) continue;
      const player = streamVideoRef.current;
      const watching = item.direction === "out" || viewerSeesScreen({
        documentHidden: document.visibilityState === "hidden", callMinimized: callViewMinimized,
        playerShowsSource: Boolean(player && player.srcObject === item.stream), playerHasRect: Boolean(player?.isConnected && player.getClientRects().length > 0),
        pictureInPicture: streamPictureInPicture && Boolean(player) && document.pictureInPictureElement === player,
      });
      const watch = stepQualityWatch(source.watch, step.entry, { watching, requestedFps: item.direction === "out" ? screenTargetFpsRef.current : null });
      source.watch = watch.state;
      if (watch.finding) startQualityReport(source, qualitySummary(watch.finding, source.log), watch.finding.role);
    }
  });
  // Saí da chamada (ou a sala mudou): manda o que estava gravando. Desliguei o relatório: descarta, não envia nada.
  const flushQualitySources = useEffectEvent(() => { if (qualityReportsOn) for (const source of qualitySourcesRef.current.values()) sendQualityPart(source); qualitySourcesRef.current.clear(); });
  useEffect(() => {
    if (!qualityReportsOn) return;
    if (!activeVoiceChannelId) return;
    let active = true, busy = false;
    const interval = window.setInterval(() => {
      if (busy) return;
      busy = true;
      void qualityTick(() => active).catch((error: unknown) => console.warn("Concord: coletor do relatório de qualidade falhou neste segundo", error)).finally(() => { busy = false; });
    }, 1000);
    return () => { active = false; window.clearInterval(interval); flushQualitySources(); };
  }, [qualityReportsOn, activeVoiceChannelId]);
  // "Clicou em Assistir e nunca abriu" (ADR 0006, extensão de 2026-11-12, room-client/watch-report.ts): enquanto o pedido de
  // Assistir uma TELA de outra pessoa está em "Conectando…", uma linha de diagnóstico por segundo (só estados e números).
  // Terminou em erro que não é "a transmissão acabou": a parte de quem assiste vai ao backend e a de quem transmite é
  // pedida pelo datachannel. Desligado nas configurações: não coleta nem envia.
  const watchProbeTick = useEffectEvent(async (isActive: () => boolean) => {
    const state = liveWatchRef.current;
    if (!qualityReportsOn || state.phase !== "connecting" || state.request.kind !== "screen" || state.request.userId === user.id) return;
    let diag = watchDiagRef.current;
    // pedido novo (outra pessoa, ou primeira tentativa de um novo clique/"Tentar de novo"): log do zero
    if (!diag || diag.userId !== state.request.userId || (state.attempt === 1 && diag.startedAt !== state.startedAt)) diag = watchDiagRef.current = { userId: state.request.userId, startedAt: state.startedAt, log: [] };
    const entry = await probeLiveWatch(state.request.userId, diag.startedAt, state.attempt);
    if (isActive() && watchDiagRef.current === diag) appendWatchLog(diag.log, entry);
  });
  useEffect(() => {
    if (!qualityReportsOn || liveWatch.phase !== "connecting" || liveWatch.request.kind !== "screen") return;
    let active = true, busy = false;
    const interval = window.setInterval(() => {
      if (busy) return;
      busy = true;
      void watchProbeTick(() => active).catch((error: unknown) => console.warn("Concord: diagnóstico do Assistir falhou neste segundo", error)).finally(() => { busy = false; });
    }, 1000);
    return () => { active = false; window.clearInterval(interval); };
  }, [qualityReportsOn, liveWatch]);
  const reportWatchFailure = useEffectEvent(async (state: LiveWatchState) => {
    if (state.phase !== "failed") return;
    const announced = announcementsRef.current.ofUser(state.request.userId, "screen");
    const announcement = announced.find((item) => item.transport === "sfu") ?? announced[0];
    if (!watchPageKeyRef.current) watchPageKeyRef.current = crypto.randomUUID().slice(0, 8);
    const streamId = watchReportStreamId(announcement?.streamId, watchPageKeyRef.current);
    const key = qualityBroadcastKey({ broadcasterUserId: state.request.userId, streamId });
    const diag = watchDiagRef.current;
    watchDiagRef.current = null;
    if (!watchFailureReportable(state, { enabled: qualityReportsOn, localUserId: user.id, alreadyReported: qualityReportedRef.current.has(key) })) return;
    qualityReportedRef.current.add(key);
    const startedAt = diag && diag.userId === state.request.userId ? diag.startedAt : Date.now();
    const log = diag && diag.userId === state.request.userId ? diag.log : [];
    appendWatchLog(log, await probeLiveWatch(state.request.userId, startedAt, state.attempt));
    const reportId = crypto.randomUUID();
    console.warn("Concord: a transmissão não abriu; enviando o diagnóstico do Assistir no relatório de qualidade", state.request.userId, streamId);
    // A MINHA parte vai primeiro: antes ela saía depois dos envios pelo datachannel, e um canal de uma sessão antiga de quem
    // transmite ("open" com o transporte morto) lança no send, pulava o POST e o relatório chegava só com a outra parte.
    postQualityPart(activeVoiceChannelId || callRoomId, qualityReportBody({
      reportId, role: "viewer", broadcasterUserId: state.request.userId, streamId, kind: "watch_failed", summary: watchFailureSummary(log), entries: log,
      format: (lines) => formatStreamLog(lines, { userAgent: navigator.userAgent, codec: null, implementation: null, hardware: null, requestedFps: null }),
    }));
    // a parte de quem transmite: pelo datachannel de cada sessão dela; a resposta pode nunca vir (o backend espera 4 min e manda só esta)
    const message = JSON.stringify({ type: "quality_report_request", reportId, streamId, kind: "watch_failed" } satisfies WireMessage);
    sendToUserChannels(state.request.userId, message);
  });
  useEffect(() => {
    if (liveWatch.phase === "failed") void reportWatchFailure(liveWatch).catch((error: unknown) => console.warn("Concord: o diagnóstico do Assistir não foi enviado", error));
    else if (liveWatch.phase === "idle") watchDiagRef.current = null;
  }, [liveWatch]);
  // Janela separada cuja fonte acabou (ou deixou de ser assistida), ou saída da chamada: fecha.
  const closeStalePopouts = useEffectEvent(() => { for (const id of popoutsToClose(streamPopouts.map((item) => item.id), liveSourceIds, isConnectedToVoice)) closeStreamPopout(id); });
  useEffect(() => { closeStalePopouts(); }, [liveSourcesKey, isConnectedToVoice, streamPopouts]);
  // A fonte do miniplayer terminou: ele fecha (e com ele o que ficou aberto escondido).
  const closeVanishedMiniplayer = useEffectEvent(() => { if (callViewMinimized && miniplayerSourceId && !miniplayerAvailable) closeMiniplayer(); });
  useEffect(() => { closeVanishedMiniplayer(); }, [callViewMinimized, miniplayerSourceId, miniplayerAvailable]);
  // A dica "Continuando de T2:E5 · 23:41" some sozinha depois de 12 s.
  useEffect(() => {
    if (!catalogResumeHint) return;
    const timer = window.setTimeout(() => setCatalogResumeHint((current) => current === catalogResumeHint ? null : current), 12_000);
    return () => window.clearTimeout(timer);
  }, [catalogResumeHint]);
  useEffect(() => {
    const audios = screenAudiosRef.current;
    const popouts = popoutWindowsRef.current;
    // a página recarregando ou fechando leva as janelas separadas junto (elas só existem por portal daqui)
    const closePopouts = () => { for (const win of popouts.values()) if (!win.closed) win.close(); };
    window.addEventListener("pagehide", closePopouts);
    return () => {
      window.removeEventListener("pagehide", closePopouts);
      closePopouts();
      popouts.clear();
      for (const audio of audios.values()) { audio.pause(); audio.srcObject = null; }
      audios.clear();
    };
  }, []);

  // A tela no player ampliado toca o som pelo próprio <video> do player (screenSoundOnPlayer); o <audio> separado fica
  // para as telas fora dele (grade, Foco, outra janela, miniplayer). 2026-11-11: no Dispeak Desktop o <audio> separado
  // da tela ampliada não tocava nada — mudo e volume não faziam efeito — enquanto o <video> (no PiP) tocava. Um caminho
  // só por tela, sempre. O botão de som do PiP mexe no <video>: aqui ele vira mudo/desmudo da transmissão. As mudanças
  // que o próprio app faz também disparam o evento; como já batem com o volume da transmissão, não fazem nada.
  const onStreamPlayerVolumeChange = useEffectEvent(() => {
    const player = streamVideoRef.current;
    if (!player) return;
    const item = remoteBroadcastsRef.current.find((broadcast) => broadcast.id === selectedViewRef.current);
    if (!item || item.kind !== "screen" || !screenSoundOnPlayer(item)) { if (!player.muted) player.muted = true; return; }
    // mudo posto pelo bloqueio de autoplay (applyPlayerSound), não pela pessoa: não muta a transmissão
    if (playerAutoplayMuteRef.current) { playerAutoplayMuteRef.current = false; if (player.muted) return; }
    const volume = screenAudioVolume(item);
    if (player.muted === (volume === 0)) return;
    console.warn(`Concord: som da tela ${player.muted ? "mutado" : "ativado"} pelo controle do vídeo (PiP)`, { volume });
    toggleStreamMute(item);
    if (!player.muted && audioPlaybackBlocked) void playRemoteAudio();
  });
  useEffect(() => {
    const syncPlayer = videoRef.current;
    const streamPlayer = streamVideoRef.current;
    const onStreamVolume = () => onStreamPlayerVolumeChange();
    streamPlayer?.addEventListener("volumechange", onStreamVolume);
    setPictureInPictureSupported(Boolean(document.pictureInPictureEnabled && ((syncPlayer && typeof syncPlayer.requestPictureInPicture === "function") || (streamPlayer && typeof streamPlayer.requestPictureInPicture === "function"))));
    const fullscreenDocument = document as WebkitFullscreenDocument;
    // Só o player ampliado conta: um quadradinho da grade em tela cheia cuida da própria (MediaController).
    const updateFullscreen = () => { const element = document.fullscreenElement ?? fullscreenDocument.webkitFullscreenElement ?? null; setPlayerFullscreen(Boolean(element) && element === playerShellRef.current); };
    const enterVideoFullscreen = () => setPlayerFullscreen(true);
    const leaveVideoFullscreen = () => setPlayerFullscreen(false);
    const enterPictureInPicture = () => setPictureInPicture(true);
    const leavePictureInPicture = () => setPictureInPicture(false);
    const enterStreamPictureInPicture = () => { setPictureInPicture(true); setStreamPictureInPicture(true); };
    const leaveStreamPictureInPicture = () => { setPictureInPicture(false); setStreamPictureInPicture(false); };
    document.addEventListener("fullscreenchange", updateFullscreen);
    document.addEventListener("webkitfullscreenchange", updateFullscreen);
    syncPlayer?.addEventListener("enterpictureinpicture", enterPictureInPicture);
    syncPlayer?.addEventListener("leavepictureinpicture", leavePictureInPicture);
    streamPlayer?.addEventListener("enterpictureinpicture", enterStreamPictureInPicture);
    streamPlayer?.addEventListener("leavepictureinpicture", leaveStreamPictureInPicture);
    syncPlayer?.addEventListener("webkitbeginfullscreen", enterVideoFullscreen);
    syncPlayer?.addEventListener("webkitendfullscreen", leaveVideoFullscreen);
    streamPlayer?.addEventListener("webkitbeginfullscreen", enterVideoFullscreen);
    streamPlayer?.addEventListener("webkitendfullscreen", leaveVideoFullscreen);
    return () => {
      document.removeEventListener("fullscreenchange", updateFullscreen);
      document.removeEventListener("webkitfullscreenchange", updateFullscreen);
      syncPlayer?.removeEventListener("enterpictureinpicture", enterPictureInPicture);
      syncPlayer?.removeEventListener("leavepictureinpicture", leavePictureInPicture);
      streamPlayer?.removeEventListener("enterpictureinpicture", enterStreamPictureInPicture);
      streamPlayer?.removeEventListener("leavepictureinpicture", leaveStreamPictureInPicture);
      syncPlayer?.removeEventListener("webkitbeginfullscreen", enterVideoFullscreen);
      syncPlayer?.removeEventListener("webkitendfullscreen", leaveVideoFullscreen);
      streamPlayer?.removeEventListener("webkitbeginfullscreen", enterVideoFullscreen);
      streamPlayer?.removeEventListener("webkitendfullscreen", leaveVideoFullscreen);
      streamPlayer?.removeEventListener("volumechange", onStreamVolume);
    };
  }, []);
  useEffect(() => () => { if (stageIdleTimerRef.current !== null) window.clearTimeout(stageIdleTimerRef.current); }, []);

  // Robustez de dispositivo de áudio: o navegador dispara "devicechange" ao
  // plugar/desplugar qualquer dispositivo (não só o ativo), então reconfirma
  // se o microfone em uso ainda existe na lista antes de agir. O
  // AudioContext do supressor de voz também precisa ser retomado depois de
  // uma suspensão do sistema/aba em segundo plano — navegadores costumam
  // suspendê-lo sozinhos e não sempre o resumem ao voltar.
  useEffect(() => {
    const handleDeviceChange = async () => {
      const activeTrack = micStreamRef.current?.getAudioTracks()[0];
      if (!activeTrack || activeTrack.readyState !== "live") return;
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const activeDeviceId = activeTrack.getSettings().deviceId;
        const stillPresent = !activeDeviceId || devices.some((device) => device.kind === "audioinput" && device.deviceId === activeDeviceId);
        if (!stillPresent) {
          setNotice("O microfone selecionado não está mais disponível. Usando o dispositivo padrão…");
          await enableMic(undefined, voiceSettingsRef.current, true);
        }
      } catch { /* enumerateDevices pode falhar sem permissão prévia — nada a fazer aqui */ }
    };
    const resumeSuspendedAudio = () => {
      if (document.visibilityState !== "visible") return;
      const suppressorContext = voiceSuppressorRef.current?.context;
      if (suppressorContext?.state === "suspended") void suppressorContext.resume().catch(() => undefined);
      if (audioContextRef.current?.state === "suspended") void audioContextRef.current.resume().catch(() => undefined);
      if (speakingContextRef.current?.state === "suspended") void speakingContextRef.current.resume().catch(() => undefined);
    };
    navigator.mediaDevices.addEventListener("devicechange", handleDeviceChange);
    document.addEventListener("visibilitychange", resumeSuspendedAudio);
    window.addEventListener("pageshow", resumeSuspendedAudio);
    window.addEventListener("focus", resumeSuspendedAudio);
    return () => {
      navigator.mediaDevices.removeEventListener("devicechange", handleDeviceChange);
      document.removeEventListener("visibilitychange", resumeSuspendedAudio);
      window.removeEventListener("pageshow", resumeSuspendedAudio);
      window.removeEventListener("focus", resumeSuspendedAudio);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- enableMic só usa refs/setState estáveis; incluir como dependência recriaria os listeners a cada render sem nenhum ganho
  }, []);

  useEffect(() => {
    if (!activeVoiceChannelId) {
      signalingPhaseRef.current = "idle";
      updatePeerStatus();
      return;
    }
    offlineRetryingRef.current = false;
    everConfirmedRef.current = false;
    presenceConfirmedRef.current = false;
    forceFreshSessionRef.current = false;
    nextReconnectAtRef.current = null;
    sfuUnavailableRef.current = false;

    let active = true;
    let reconnectTimer: number | null = null;
    let turnRefreshTimer: number | null = null;
    let signalHeartbeatTimer: number | null = null;
    let reconnectAttempt = 0;

    // Serializa o processamento de mensagens recebidas: sem isso, várias
    // mensagens chegando em sequência rápida (comum logo após signal_ready,
    // quando um monte de ice_candidate chega quase junto) podiam disparar
    // handleSignalMessage concorrentemente, cada chamada mexendo no mesmo
    // RTCPeerConnection antes da anterior terminar — e uma rejeição
    // assíncrona (ex.: setRemoteDescription falhando) virava uma promise sem
    // tratamento, já que só o JSON.parse tinha try/catch antes. Cada item
    // carrega a ÉPOCA da tentativa que o recebeu (VoiceSignalConnection já
    // filtra por socket/época no recebimento — isto é uma segunda linha de
    // defesa contra uma mensagem processada tardiamente, depois de uma
    // tentativa mais nova já ter começado, confirmar algo que não devia).
    // Prazo por item (SIGNAL_QUEUE_ITEM_TIMEOUT_MS): um handler preso numa promise do WebRTC que nunca resolve (par
    // fechado no meio de createOffer/setRemoteDescription) não pode matar a fila — antes, o próximo signal_ready nunca
    // era processado e a chamada ficava em "Reconectando…" até o F5. Itens de uma época que já não vale são descartados.
    const createInboundSignalQueue = () => new AsyncSerialQueue<{ message: SignalMessage; epoch: number }>(
      ({ message, epoch }) => handleSignalMessage(message, epoch),
      {
        maxPending: 300,
        itemTimeoutMs: SIGNAL_QUEUE_ITEM_TIMEOUT_MS,
        isStale: (item) => !connection.isCurrentEpoch((item as { epoch: number }).epoch),
        onTimeout: (item) => {
          connectionDiagRef.current.queueTimeouts += 1;
          console.warn("Concord: mensagem de sinalização passou do prazo; a fila seguiu sem ela", (item as { message: SignalMessage }).message.type);
        },
        onDropped: () => { if (active) setNotice("A sinalização recebeu mensagens demais de uma vez; algumas foram descartadas."); },
        onError: (error, item) => console.warn("Concord: falha ao processar mensagem de sinalização", item, error),
      },
    );
    let inboundSignalQueue = createInboundSignalQueue();

    // Máquina de conexão (época monotônica + trava de tentativa única) — ver
    // app/room-client/voice-signal-connection.ts. `voiceSignalConnectionRef`
    // permite a `handleSignalMessage` (definida fora deste efeito) confirmar
    // um `signal_ready` só se a época dele ainda for a vigente. `let`: o vigia
    // de chamada presa (hardResetVoice) troca a conexão inteira por uma nova.
    let connection = new VoiceSignalConnection<{ ticket: string; sessionId: string } & TurnConfiguration>();
    voiceSignalConnectionRef.current = connection;
    connectionDiagRef.current = { attempt: 0, closeCode: null, closeReason: null, ticketStatus: null, resume: null, queueTimeouts: 0, hardReset: false };
    connectionEpisodeRef.current = null;

    const clearMeshTeardownTimer = () => {
      if (meshTeardownTimerRef.current === null) return;
      window.clearTimeout(meshTeardownTimerRef.current);
      meshTeardownTimerRef.current = null;
    };

    // Teardown definitivo: só roda quando a sinalização não volta dentro da
    // janela de tolerância (ou a sala foi removida/o usuário saiu). É o único
    // lugar (fora do desmonte do efeito) que ainda derruba peers/mídia local
    // por causa da sinalização — uma queda curta nunca chega aqui.
    // Não é desistência: a malha velha não serve mais (os outros já receberam
    // peer_left depois do linger de 75 s), mas a pessoa continua na chamada e a
    // reconexão segue sem limite (backoff 1–8 s). O dock mostra "Sem conexão —
    // tentando de novo" em vez de "Voz conectada" ou de tirar a pessoa da sala.
    const teardownAfterSignalingLoss = (reason: string) => {
      clearMeshTeardownTimer();
      signalingDisconnectedAtRef.current = null;
      signalingPhaseRef.current = "failed";
      offlineRetryingRef.current = true;
      presenceConfirmedRef.current = false;
      localSessionIdRef.current = "";
      closeVoiceMesh();
      const wasSharing = screenSharingRef.current;
      if (wasSharing) failScreen("A transmissão parou porque a chamada ficou sem conexão.", false);
      void stopCamera(false);
      setNotice({ kind: "warning", title: reason, description: wasSharing ? "Sua transmissão parou; a chamada continua tentando voltar sozinha." : "A chamada continua tentando voltar sozinha." });
      updatePeerStatus();
    };

    // Saída definitiva decidida pelo servidor (sala removida 4004, acesso perdido 403/404, login expirado 401): nunca
    // reconecta — fica igual a desligar, com o motivo no aviso.
    const leaveVoiceDefinitively = (message: string) => {
      signalingPhaseRef.current = "failed";
      localSessionIdRef.current = "";
      clearMeshTeardownTimer();
      signalingDisconnectedAtRef.current = null;
      connectionEpisodeRef.current = null; // sair não é "voltou": o episódio não vira relatório
      closeVoiceMesh();
      setNotice(message);
      onVoiceChannelUnavailable();
    };

    const armMeshTeardownTimer = () => {
      if (meshTeardownTimerRef.current !== null) return;
      meshTeardownTimerRef.current = window.setTimeout(() => {
        meshTeardownTimerRef.current = null;
        const disconnectedAt = signalingDisconnectedAtRef.current;
        if (disconnectedAt === null || !active) return;
        if (!shouldTeardownAfterSignalingLoss(disconnectedAt, Date.now(), SIGNALING_RECONNECT_GRACE_MS)) return;
        teardownAfterSignalingLoss("Sem conexão com a chamada há mais de um minuto.");
      }, SIGNALING_RECONNECT_GRACE_MS);
    };

    const installIceConfiguration = (configuration: TurnConfiguration) => {
      const turnServers = safeTurnServers(configuration.iceServers);
      // Uma falha momentânea ao renovar não deve apagar credenciais que ainda
      // estão válidas em pares já conectados. A próxima tentativa ocorre em 1 min.
      if (configuration.turnConfigured && turnServers.length === 0) return;
      const nextConfig: RTCConfiguration = {
        ...baseRtcConfig,
        iceServers: meshIceServers(safeStunServers(configuration.iceServers), turnServers),
      };
      rtcConfigRef.current = nextConfig;
      for (const [sessionId, peer] of voiceMeshPeersRef.current) {
        // Um par já forçado a "relay" (ver ICE_RELAY_FALLBACK_ATTEMPTS) não pode
        // voltar a "all" só porque as credenciais TURN foram renovadas — isso
        // desfaria o fallback bem na hora em que ele está tentando estabilizar.
        // Por par e com try/catch (como cloudflare-sfu.ts): um par que recusa a configuração (fechado, ou o navegador
        // não aceita trocar algo) não pode derrubar a tentativa de conexão inteira — isto roda dentro de onTicket.
        try {
          const forcedRelay = peer.getConfiguration().iceTransportPolicy === "relay";
          peer.setConfiguration(forcedRelay ? { ...nextConfig, iceTransportPolicy: "relay" } : nextConfig);
        } catch (error) { console.warn("Concord: o par recusou a configuração ICE renovada", sessionId, error); continue; }
        if (peer.iceConnectionState === "failed" || peer.iceConnectionState === "disconnected") void restartIcePeer(sessionId);
      }
      // O SFU usa o mesmo TURN (sfuIceServers): renova junto, senão a alocação dele expira com a credencial antiga.
      sfuSessionRef.current?.updateIceServers(sfuIceServers(nextConfig));
    };

    const scheduleTurnRefresh = (configuration: TurnConfiguration) => {
      if (turnRefreshTimer !== null) window.clearTimeout(turnRefreshTimer);
      turnRefreshTimer = null;
      if (!configuration.turnConfigured) return;
      const expiresAt = configuration.turnExpiresAt ? Date.parse(configuration.turnExpiresAt) : Number.NaN;
      const delay = Number.isFinite(expiresAt)
        ? Math.max(60_000, expiresAt - Date.now() - 5 * 60_000)
        : 60_000;
      turnRefreshTimer = window.setTimeout(() => void refreshTurnConfiguration(), delay);
    };

    const refreshTurnConfiguration = async () => {
      try {
        const configuration = await api<TurnConfiguration>(`/api/calls/${activeVoiceChannelId}/ice-servers`);
        if (!active) return;
        installIceConfiguration(configuration);
        scheduleTurnRefresh(configuration);
      } catch {
        if (!active) return;
        turnRefreshTimer = window.setTimeout(() => void refreshTurnConfiguration(), 60_000);
      }
    };

    const scheduleReconnect = (fastRetryMs?: number) => {
      if (!active || reconnectTimer !== null) return;
      // fastRetryMs (fechamento de drenagem do servidor): pula o backoff normal,
      // só um jitter curto para não bater todo mundo no mesmo instante contra a
      // réplica nova.
      // Sem teto de tentativas: a voz só para de tentar quando a pessoa sai.
      const delay = fastRetryMs ?? computeBackoffDelayMs(reconnectAttempt, VOICE_RECONNECT_BACKOFF);
      reconnectAttempt += 1;
      connectionDiagRef.current.attempt = reconnectAttempt;
      nextReconnectAtRef.current = Date.now() + delay;
      updatePeerStatus(); // aggregateCallStatus já preserva "recovering" sozinho quando é o caso
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null;
        nextReconnectAtRef.current = null;
        connection.connect(connectionDeps, connectionCallbacks);
      }, delay);
    };

    // Reage a sinais de que a rede pode ter voltado (troca de Wi-Fi, aba
    // voltou a ficar visível, laptop saiu da suspensão) tentando reconectar na
    // hora em vez de esperar o próximo passo do backoff exponencial.
    // `connection.connect` já é idempotente/single-flight — dez chamadores
    // simultâneos (estes três eventos + o timer de backoff) nunca produzem
    // mais de um pedido de ticket em voo (ver
    // tests/voice-signal-connection.test.mjs).
    const nudgeReconnect = () => {
      if (!active) return;
      if (reconnectTimer !== null) { window.clearTimeout(reconnectTimer); reconnectTimer = null; }
      nextReconnectAtRef.current = null;
      connection.connect(connectionDeps, connectionCallbacks);
    };
    // Também passa pelo vigia de chamada presa na hora: voltar da suspensão (Page Lifecycle "resume"), da aba escondida
    // ou da rede caída é justamente quando uma transição perdida aparece. Antes, com um socket preso fechando, estes
    // eventos eram engolidos (connect() virava no-op); agora o socket preso é abandonado por connect() mesmo.
    const handleOnline = () => { nudgeReconnect(); checkStuckVoice(); };
    const handleVisibilityOrResume = () => { if (document.visibilityState === "visible") { nudgeReconnect(); checkStuckVoice(); } };
    window.addEventListener("online", handleOnline);
    document.addEventListener("visibilitychange", handleVisibilityOrResume);
    window.addEventListener("pageshow", handleVisibilityOrResume);
    window.addEventListener("focus", handleVisibilityOrResume);
    document.addEventListener("resume", handleVisibilityOrResume);

    const startSignalHeartbeat = (socket: SignalSocketLike) => {
      if (signalHeartbeatTimer !== null) window.clearInterval(signalHeartbeatTimer);
      // Leva o retrato VERDADEIRO da mídia (tela viva, sessão sincronizada): o backend corrige o selo "Ao vivo" se
      // alguma transição se perdeu, com ou sem microfone. No mesmo tick, intenção de transmitir com a faixa já
      // encerrada = para a transmissão (o `ended` pode ter se perdido).
      const sendHeartbeat = () => {
        if (screenLivenessAction({ sharing: screenSharingRef.current, videoTrack: localScreenTrackState() }) === "parar") {
          console.warn("Concord: a faixa da tela acabou sem aviso; encerrando a transmissão");
          void stopSharing();
        }
        if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(buildSignalHeartbeat(localMediaPresence())));
      };
      // Não deixa uma janela ociosa entre o upgrade e o primeiro tick — foi
      // justamente nela que o edge encerrava a conexão com 1006.
      sendHeartbeat();
      signalHeartbeatTimer = window.setInterval(sendHeartbeat, SIGNAL_HEARTBEAT_MS);
    };
    const stopSignalHeartbeat = () => {
      if (signalHeartbeatTimer === null) return;
      window.clearInterval(signalHeartbeatTimer);
      signalHeartbeatTimer = null;
    };

    const connectionDeps: SignalConnectDeps<{ ticket: string; sessionId: string } & TurnConfiguration> = {
      // Numa recuperação, pede para retomar a MESMA sessão de antes: se o
      // backend ainda estiver segurando a vaga (VoiceSignalingRegistry —
      // janela de "linger"), os outros participantes nunca ficam sabendo que
      // a sinalização caiu, e o RTCPeerConnection deles com a gente não é
      // tocado — só o socket de sinalização é trocado por baixo. Lê sempre a
      // última sessão CONFIRMADA (localSessionIdRef só é gravada por
      // handleSignalMessage, nunca por aqui — ver decideSessionResumption).
      // Depois de um 4012 (lease perdido) a sessão antiga já saiu do roster:
      // a próxima entrada é uma sessão NOVA, sem resumeSessionId.
      getResumeSessionId: () => resumeSessionIdFor({ signalingPhase: signalingPhaseRef.current, forceFreshSession: forceFreshSessionRef.current, confirmedSessionId: localSessionIdRef.current }),
      fetchTicket: async (resumeSessionId, signal) => {
        const query = resumeSessionId ? `?resumeSessionId=${encodeURIComponent(resumeSessionId)}` : "";
        // Timeout próprio (independente do timeout de abertura do socket):
        // uma rede que "black-hola" pacotes em vez de recusar não pode travar
        // esta busca indefinidamente. Encadeia o abort do controller da
        // própria conexão (dispose()/nova tentativa) com o timeout local.
        const timeoutController = new AbortController();
        const forwardAbort = () => timeoutController.abort();
        signal.addEventListener("abort", forwardAbort);
        const ticketTimeout = window.setTimeout(forwardAbort, TICKET_FETCH_TIMEOUT_MS);
        try {
          // Exclusividade cross-plataforma (ver VoiceSignalingRegistry.EvictOtherPlatformSessionsAsync
          // no backend): conectar da mesma conta pelo app desktop expulsa uma
          // sessão de voz web antiga (e vice-versa) — nunca entre abas da
          // MESMA plataforma.
          return await api<{ ticket: string; sessionId: string } & TurnConfiguration>(`/api/calls/${activeVoiceChannelId}/signal-ticket${query}`, { method: "POST", signal: timeoutController.signal, body: JSON.stringify({ platform: isConcordDesktop() ? "desktop" : "web" }) });
        } finally {
          window.clearTimeout(ticketTimeout);
          signal.removeEventListener("abort", forwardAbort);
        }
      },
      getTicketSessionId: (ticket) => ticket.sessionId,
      createSocket: (ticket) => {
        const webSocketBase = apiUrl().replace(/^http:/, "ws:").replace(/^https:/, "wss:");
        // Cast único e localizado: WebSocket satisfaz SignalSocketLike em
        // runtime (readyState/send/close/onX), só a assinatura exata dos
        // handlers do DOM diverge do tipo estrutural mínimo do módulo.
        return new WebSocket(`${webSocketBase}/ws/calls/${activeVoiceChannelId}?ticket=${encodeURIComponent(ticket.ticket)}`) as unknown as SignalSocketLike;
      },
      setTimeout: (fn, ms) => window.setTimeout(fn, ms),
      clearTimeout: (handle) => window.clearTimeout(handle),
      setInterval: (fn, ms) => window.setInterval(fn, ms),
      clearInterval: (handle) => window.clearInterval(handle),
      socketOpenTimeoutMs: SOCKET_OPEN_TIMEOUT_MS,
      signalReadyTimeoutMs: SIGNAL_READY_TIMEOUT_MS,
      livenessStaleMs: SIGNAL_LIVENESS_STALE_MS,
      now: () => Date.now(),
    };

    const connectionCallbacks: SignalConnectCallbacks<{ ticket: string; sessionId: string } & TurnConfiguration> = {
      onPhaseChange: (phase, epoch) => {
        if (!active) return;
        if (phase === "ready") {
          // Único lugar que marca "connected" de verdade — ver
          // VoiceSignalConnection.confirmReady, chamado só por
          // handleSignalMessage depois de validar um signal_ready real.
          reconnectAttempt = 0;
          clearMeshTeardownTimer();
          signalingDisconnectedAtRef.current = null;
          signalingPhaseRef.current = "connected";
          signalReadySinceRef.current = Date.now();
          offlineRetryingRef.current = false;
          nextReconnectAtRef.current = null;
        } else {
          // Qualquer fase que não seja "ready" quebra a sequência estável
          // atual — uma nova tentativa (mesmo que rapidíssima) não herda a
          // estabilidade da anterior.
          signalReadySinceRef.current = null;
          // Numa recuperação (fase já "recovering") a fase não regride para
          // "connecting" só porque uma nova tentativa começou — é a MESMA
          // fonte de verdade (signalingPhaseRef) que decide o status visual
          // via updatePeerStatus/aggregateCallStatus.
          if (signalingPhaseRef.current !== "recovering") signalingPhaseRef.current = "connecting";
        }
        console.debug(`Concord: sinalização época=${epoch} fase=${phase}`);
        updatePeerStatus();
      },
      onTicket: (ticket, candidateSessionId, epoch) => {
        if (!active) return;
        installIceConfiguration(ticket);
        scheduleTurnRefresh(ticket);
        // NUNCA grava localSessionIdRef aqui — só handleSignalMessage
        // confirma uma sessão, depois de decidir resume-vs-nova (ver
        // decideSessionResumption em connection-recovery.ts).
        console.debug(`Concord: sinalização época=${epoch} ticket aceito, candidato=${candidateSessionId.slice(0, 8)}…`);
      },
      onTicketFailed: (error, epoch) => {
        if (!active) return;
        console.debug(`Concord: sinalização época=${epoch} falhou ao buscar ticket`, error);
        const status = error instanceof ApiError ? error.status : null;
        connectionDiagRef.current.ticketStatus = status ?? 0;
        // Nem toda falha é "tenta de novo": login expirado e sala inacessível deixavam a pessoa em "Reconectando…"
        // para sempre; o 409 da sessão anterior encerrando tem prazo próprio (classifyTicketFailure).
        const decision = classifyTicketFailure({
          status, retryAfterMs: error instanceof ApiError ? error.retryAfterMs : null,
          resuming: signalingPhaseRef.current === "recovering" && Boolean(localSessionIdRef.current) && !forceFreshSessionRef.current,
          sinceDropMs: signalingDisconnectedAtRef.current === null ? null : Date.now() - signalingDisconnectedAtRef.current,
        });
        if (decision.action === "login") { leaveVoiceDefinitively("Sua sessão expirou. Entre de novo para voltar à chamada."); return; }
        if (decision.action === "leave") { leaveVoiceDefinitively("Esta chamada não está mais disponível para você."); return; }
        if (decision.action === "fresh") {
          console.warn("Concord: a retomada da sessão não vai mais acontecer; entrando com sessão nova");
          forceFreshSessionRef.current = true;
        }
        // Fora da janela de 60 s o dock já diz "Sem conexão — tentando de novo": sem toast a cada tentativa.
        if (!localSessionIdRef.current) { if (!offlineRetryingRef.current) setNotice(error instanceof Error ? `${error.message} Tentando novamente…` : "Não foi possível abrir a sinalização. Tentando novamente…"); }
        else {
          if (signalingDisconnectedAtRef.current === null) signalingDisconnectedAtRef.current = Date.now();
          signalingPhaseRef.current = "recovering";
          updatePeerStatus();
          armMeshTeardownTimer();
        }
        scheduleReconnect(decision.delayMs);
      },
      onSocketOpen: (socket) => {
        if (!active) return;
        signalSocketRef.current = socket as unknown as WebSocket;
        socket.send(JSON.stringify(buildPresenceIntent()));
        startSignalHeartbeat(socket);
      },
      onMessage: (raw, epoch) => {
        let parsed: SignalMessage;
        try { parsed = JSON.parse(String(raw)) as SignalMessage; }
        catch { if (active) setNotice("A chamada recebeu uma mensagem de sinalização inválida."); return; }
        // fora da fila serializada: uma oferta sendo processada não pode inflar o ping ao servidor
        if (parsed.type === "pong") { signalPingsRef.current.get(parsed.id)?.(); return; }
        // signal_ready confirmado NA CHEGADA (FE-07 continua: "conectado" só depois de um signal_ready de verdade):
        // um item lento na frente da fila não pode fazer o prazo de 8 s vencer e derrubar uma tentativa já aceita. A
        // reconciliação da malha segue na fila, em ordem; lá o confirmReady repetido é no-op.
        if (parsed.type === "signal_ready") connection.confirmReady(epoch);
        inboundSignalQueue.push({ message: parsed, epoch });
      },
      onSocketError: () => { if (active) updatePeerStatus(); },
      onSignalReadyTimeout: (epoch) => {
        console.debug(`Concord: sinalização época=${epoch} não recebeu signal_ready a tempo — fechando só esta tentativa`);
      },
      onLivenessTimeout: (epoch) => {
        console.debug(`Concord: sinalização época=${epoch} sem atividade — socket meio-aberto, recuperando`);
      },
      onSocketClose: (info, epoch, everReadyThisAttempt) => {
        if (!active) return;
        console.debug(`Concord: sinalização época=${epoch} fechou código=${info.code} prontaNestaTentativa=${everReadyThisAttempt}`);
        stopSignalHeartbeat();
        signalSocketRef.current = null;
        presenceConfirmedRef.current = false;
        connectionDiagRef.current.closeCode = info.code;
        connectionDiagRef.current.closeReason = info.reason || null;

        if (info.code === 4004) {
          // Sala removida pelo backend: definitivo, nunca reconecta.
          leaveVoiceDefinitively("Esta sala de voz foi removida.");
          return;
        }

        if (info.code === EVICTED_BY_OTHER_PLATFORM_CLOSE_CODE) {
          // A sessão nova "roubou" o lugar de propósito (ver comentário da
          // constante) — nunca entra no fluxo normal de reconexão (seria um
          // cabo de guerra com a sessão que acabou de assumir). Sai da
          // chamada pelo mesmo caminho de um hangup normal.
          signalingPhaseRef.current = "failed";
          localSessionIdRef.current = "";
          clearMeshTeardownTimer();
          signalingDisconnectedAtRef.current = null;
          closeVoiceMesh();
          setNotice("Você entrou em uma chamada por outro dispositivo — esta sessão foi encerrada.");
          onVoiceChannelUnavailable();
          return;
        }

        // Reconexão imediata (com um pouco de jitter) quando é o próprio
        // servidor avisando que está saindo de propósito — não há motivo
        // para esperar o backoff normal contra uma queda conhecida.
        // 4012: jitter largo (1–6 s) para uma queda do Redis que derruba todos ao mesmo tempo não
        // virar avalanche; um segundo 4012 em menos de 5 min espera ~1 min (sessionLostRetry, M1).
        const sessionLost = info.code === SESSION_LOST_CLOSE_CODE ? sessionLostRetry(sessionLostAtRef.current, Date.now()) : null;
        if (sessionLost) {
          sessionLostAtRef.current = Date.now();
          if (sessionLost.repeated) sessionFlappingUntilRef.current = Date.now() + SESSION_LOST_REPEAT_WINDOW_MS;
        }
        const fastRetryMs = info.code === SERVER_DRAINING_CLOSE_CODE ? 300 + Math.round(Math.random() * 900) : sessionLost?.delayMs;
        // Lease perdido (4012) ou retomada expirada (4010): o servidor já tirou
        // esta sessão do roster. A próxima tentativa entra como sessão nova (sem
        // resumeSessionId); signal_ready com sessionId novo reconstrói a malha e
        // republica a tela. Antes o 4010 caía no caminho genérico e repetia a
        // mesma retomada expirada para sempre.
        if (closeCodeForcesFreshSession(info.code)) {
          forceFreshSessionRef.current = true;
          if (info.code === 4010) connectionDiagRef.current.resume = "expired";
        }

        // localSessionIdRef só é preenchida por um signal_ready CONFIRMADO
        // (handleSignalMessage) — vazia aqui significa que esta montagem
        // nunca chegou a confirmar sessão nenhuma, então não é uma
        // "recuperação" de nada, é só uma tentativa inicial falhando (sem
        // peers/mídia para preservar, porque nunca existiram).
        if (!localSessionIdRef.current) {
          if (!offlineRetryingRef.current) setNotice(info.code === SERVER_DRAINING_CLOSE_CODE ? "O servidor está sendo atualizado. Tentando novamente…" : "A sinalização caiu. Tentando reconectar a chamada…");
          scheduleReconnect(fastRetryMs);
          return;
        }

        const firstDropOfEpisode = signalingDisconnectedAtRef.current === null;
        if (firstDropOfEpisode) signalingDisconnectedAtRef.current = Date.now();
        signalingPhaseRef.current = "recovering";
        updatePeerStatus();
        armMeshTeardownTimer();
        // Só avisa uma vez por episódio de queda — tentativas de reconexão
        // que falham de novo não devem reempilhar a mesma notificação.
        if (sessionLost?.repeated) setNotice({ kind: "warning", title: "Sua conexão com a sala está caindo seguido.", description: "Vamos tentar de novo em cerca de um minuto, sem sair da chamada. Se o Dispeak estiver minimizado na bandeja, abra a janela.", action: { label: "Tentar agora", onClick: () => manualRetryRef.current?.() } });
        // Queda comum (rede oscilou, deploy do servidor): o áudio continua e a sinalização volta sozinha; o dock mostra
        // "Reconectando…" e nenhum aviso sobe. Só a sessão expirada avisa, porque aí a pessoa sai e entra de novo.
        else if (sessionLost) setNotice("Sua conexão com a sala expirou. Entrando de novo…");
        scheduleReconnect(fastRetryMs);
      },
    };

    // "Tentar novamente" do popover: antecipa a próxima tentativa (a reconexão
    // automática nunca desiste, então isto só pula a espera do backoff).
    manualRetryRef.current = () => {
      if (!active || signalingPhaseRef.current === "connected") return;
      reconnectAttempt = 0;
      nudgeReconnect();
    };

    // Vigia de chamada presa (shouldHardResetVoice): último recurso para nenhuma transição perdida deixar a pessoa em
    // "Reconectando…"/"Sem conexão" até o F5. Roda a cada 5 s e nos eventos de volta (online, aba visível, foco,
    // "resume"). Reinício "fresh" = sessão nova (só depois do linger de 75 s, para não competir com uma retomada
    // legítima); senão só troca a conexão e a fila, mantendo a retomada. O microfone continua; a tela, se ainda
    // capturada, é republicada pelo caminho de sessão nova do signal_ready (localSessionIdRef é mantida de propósito
    // como "a última confirmada": é ela que faz o signal_ready com sessionId novo reconstruir a malha e republicar).
    let notConnectedSince: number | null = null;
    let unconfirmedSince: number | null = null;
    let watchedAttemptPhase = connection.phase;
    let attemptPhaseSince: number | null = Date.now();
    let lastHardResetAt: number | null = null;
    const hardResetVoice = (decision: NonNullable<ReturnType<typeof shouldHardResetVoice>>) => {
      lastHardResetAt = Date.now();
      connectionDiagRef.current.hardReset = true;
      console.warn(`Concord: chamada presa (${decision.reason}); refazendo a conexão ${decision.fresh ? "do zero, com sessão nova" : "mantendo a retomada"}`);
      if (reconnectTimer !== null) { window.clearTimeout(reconnectTimer); reconnectTimer = null; }
      nextReconnectAtRef.current = null;
      stopSignalHeartbeat();
      signalSocketRef.current = null;
      presenceConfirmedRef.current = false;
      inboundSignalQueue.dispose();
      const previous = connection;
      // fresh: 1000 = saída definitiva no backend (os outros recebem peer_left na hora); senão 4905 = queda (linger).
      previous.dispose(decision.fresh ? 1000 : SIGNAL_LOCAL_CLOSE_CODES.watchdogReset, "reinício local");
      connection = new VoiceSignalConnection<{ ticket: string; sessionId: string } & TurnConfiguration>(previous.epoch + 1);
      voiceSignalConnectionRef.current = connection;
      inboundSignalQueue = createInboundSignalQueue();
      watchedAttemptPhase = connection.phase;
      attemptPhaseSince = Date.now();
      if (decision.fresh) {
        forceFreshSessionRef.current = true;
        closeVoiceMesh({ keepSignalIntents: true });
      }
      if (localSessionIdRef.current) {
        if (signalingDisconnectedAtRef.current === null) signalingDisconnectedAtRef.current = Date.now();
        signalingPhaseRef.current = "recovering";
      } else signalingPhaseRef.current = "connecting";
      updatePeerStatus();
      connection.connect(connectionDeps, connectionCallbacks);
    };
    const checkStuckVoice = () => {
      if (!active) return;
      const now = Date.now();
      const phase = signalingPhaseRef.current;
      notConnectedSince = phase === "connected" ? null : notConnectedSince ?? now;
      unconfirmedSince = phase === "connected" && !presenceConfirmedRef.current ? unconfirmedSince ?? now : null;
      if (connection.phase !== watchedAttemptPhase) { watchedAttemptPhase = connection.phase; attemptPhaseSince = now; }
      observeConnectionEpisode();
      const decision = shouldHardResetVoice({ now, inVoice: true, online: navigator.onLine, signalingPhase: phase, notConnectedSince, attemptPhase: connection.phase, attemptPhaseSince, unconfirmedSince, lastResetAt: lastHardResetAt });
      if (decision) hardResetVoice(decision);
    };
    const stuckVoiceTimer = window.setInterval(checkStuckVoice, STUCK_VOICE_CHECK_MS);

    connection.connect(connectionDeps, connectionCallbacks);

    return () => {
      manualRetryRef.current = null;
      window.clearInterval(stuckVoiceTimer);
      window.removeEventListener("focus", handleVisibilityOrResume);
      document.removeEventListener("resume", handleVisibilityOrResume);
      connectionEpisodeRef.current = null; // saída: o episódio em curso nunca vira relatório
      // Desmonte do efeito = saída manual desta sala de voz (usuário desligou,
      // trocou de canal, ou o componente inteiro desmontou) — o único outro
      // lugar que ainda faz teardown completo é teardownAfterSignalingLoss,
      // depois de esgotar a janela de tolerância. dispose() fecha com 1000
      // (normal) de propósito: o backend trata isso como saída definitiva,
      // não linga a vaga (ver VoiceSignalingRegistry.RunAsync) — e invalida a
      // época atual, então nenhum callback tardio desta tentativa roda depois.
      active = false;
      inboundSignalQueue.dispose();
      window.removeEventListener("online", handleOnline);
      document.removeEventListener("visibilitychange", handleVisibilityOrResume);
      window.removeEventListener("pageshow", handleVisibilityOrResume);
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (turnRefreshTimer !== null) window.clearTimeout(turnRefreshTimer);
      stopSignalHeartbeat();
      clearMeshTeardownTimer();
      signalingDisconnectedAtRef.current = null;
      signalingPhaseRef.current = "idle";
      connection.dispose();
      if (voiceSignalConnectionRef.current === connection) voiceSignalConnectionRef.current = null;
      signalSocketRef.current = null;
      localSessionIdRef.current = "";
      offlineRetryingRef.current = false;
      everConfirmedRef.current = false;
      presenceConfirmedRef.current = false;
      forceFreshSessionRef.current = false;
      nextReconnectAtRef.current = null;
      // A sessão sincronizada é desta chamada: este componente continua montado ao trocar de sala, e sem isto o filme
      // seguia junto e era anunciado na chamada seguinte. Só local: quem fica recebe o fim pelo backend (saída do condutor).
      stopSyncSession(false);
      closeSyncModal();
      setVote(null);
      closeVoiceMesh();
      stopCurrentScreen(false);
      void stopCamera(false);
      screenErrorRef.current = null;
      publishCallConnectionState();
    };
  }, [activeVoiceChannelId]);

  useEffect(() => () => {
    if (liveWatchTimerRef.current !== null) window.clearTimeout(liveWatchTimerRef.current);
    if (gateReportTimerRef.current !== null) window.clearTimeout(gateReportTimerRef.current);
    if (screenErrorTimerRef.current !== null) window.clearTimeout(screenErrorTimerRef.current);
    clearScreenPublishRetry();
    clearScreenBridgeRetire();
    stopScreenTuning();
    stopSyncHeartbeat();
    destroyYoutubePlayer();
    stopMicrophoneMeter();
    disposeVoiceSuppressor();
    micStreamRef.current?.getTracks().forEach((track) => track.stop());
    signalSocketRef.current?.close();
    closeVoiceMesh();
    stopCurrentScreen(false);
    void stopCamera(false);
    detachAllSpeakingProbes();
    const speakingContext = speakingContextRef.current;
    speakingContextRef.current = null;
    if (speakingContext) void speakingContext.close().catch(() => undefined);
  }, []);
  useEffect(() => { onSpeakingChangeRef.current = onSpeakingChange; }, [onSpeakingChange]);
  useEffect(() => { onCallConnectionStateChangeRef.current = onCallConnectionStateChange; onCallConnectionStateChange?.(callConnectionRef.current); }, [onCallConnectionStateChange]);

  useImperativeHandle(ref, () => ({
    prepareMicrophone: (deviceId) => enableMic(deviceId, voiceSettings),
    changeMicrophone: (deviceId) => enableMic(deviceId, voiceSettings, true),
    applyVoiceSettings: (settings, deviceId) => applyVoiceSettings(settings, deviceId),
    getVoiceGateLevel: readVoiceGateLevel,
    setMuted: setMicrophoneMuted,
    setOutputMuted: setPlaybackOutputMuted,
    updatePresence: (level, muted, outputMuted) => { broadcastVoiceActivity(level, muted, outputMuted); },
    toggleScreenShare: () => requestScreenShareToggle(),
    toggleCamera: () => requestCameraToggle(),
    toggleSyncSession: () => requestSyncSessionToggle(),
    watchLive: requestLiveWatch,
    cancelLiveWatch,
    getLivePreview,
    getSyncPreview,
    getConnectionStats,
    runConnectionTest,
    getDiagnosticsReport,
    getMicMonitorStream: () => voiceSuppressorRef.current?.monitorStream ?? micStreamRef.current ?? null,
    leaveVoice,
    retryVoiceConnection: () => manualRetryRef.current?.(),
    getCallConnectionState: () => callConnectionRef.current,
    getVoiceSessionId: () => localSessionIdRef.current || null,
    showCallGrid: () => setCallGrid(true),
    closeCallView: closeBroadcastPanel,
    minimizeCallView,
    restoreCallView,
    playSoundboardSound,
  }));

  function soundboardPlaybackContext() {
    const context = soundboardPlaybackRef.current ?? new AudioContext();
    soundboardPlaybackRef.current = context;
    if (!soundboardMasterGainRef.current) {
      soundboardMasterGainRef.current = context.createGain();
      // Saída escolhida (app/audio-output.ts): o soundboard toca no mesmo fone/alto-falante das vozes.
      soundboardOutputRef.current ??= routedOutput(context);
      soundboardMasterGainRef.current.connect(soundboardOutputRef.current.node);
      applySoundboardMasterGain();
    }
    if (context.state === "suspended") void context.resume().catch(() => undefined);
    return { context, output: soundboardMasterGainRef.current };
  }

  function applySoundboardMasterGain() {
    const master = soundboardMasterGainRef.current;
    if (!master) return;
    const { muted, volume } = soundboardMixRef.current;
    const target = muted || outputMutedRef.current ? 0 : Math.min(1, Math.max(0, volume));
    // rampa curta: mudar no meio do som não estala
    master.gain.setTargetAtTime(target, master.context.currentTime, 0.015);
  }

  // Som do soundboard é EVENTO na malha, não áudio misturado no microfone:
  // cada participante toca localmente, com o próprio volume e mudo de efeitos
  // (que valem também para os meus sons, só para mim). Ensurdecido (fone
  // mutado) não ouve nada, igual às vozes.
  async function playSoundboardSound(mp3Url: string): Promise<number> {
    if (!isConnectedToVoice || !isSoundboardSoundUrl(mp3Url)) return 0;
    try {
      const { context, output } = soundboardPlaybackContext();
      const buffer = await fetchAndDecodeSound(mp3Url, apiUrl(), context, soundboardCacheRef.current);
      const durationMs = Math.round(buffer.duration * 1000);
      broadcastWire({ type: "soundboard_play", mp3Url, durationMs });
      soundboardMixRef.current.onActivity?.(user.id, soundboardRingMs(durationMs));
      const mix = soundboardMixRef.current;
      if (!mix.muted && !outputMutedRef.current) playSoundboardBuffer(buffer, context, Math.min(1, mix.masterVolume), output);
      return Math.max(1, durationMs);
    } catch {
      return 0; // busca/decodificação pode falhar por rede transitória — não vira toast, só não toca
    }
  }

  async function playRemoteSoundboardSound(mp3Url: string, userId: string) {
    if (soundboardMixRef.current.muted || outputMutedRef.current) return;
    try {
      const { context, output } = soundboardPlaybackContext();
      const buffer = await fetchAndDecodeSound(mp3Url, apiUrl(), context, soundboardCacheRef.current);
      // relê as preferências depois do fetch: o mudo pode ter mudado no meio
      const mix = soundboardMixRef.current;
      if (mix.muted || outputMutedRef.current) return;
      playSoundboardBuffer(buffer, context, Math.min(1, Math.max(0, mix.masterVolume * (mix.memberVolumes[userId] ?? 1))), output);
    } catch { /* som indisponível para este participante: o anel azul já acendeu, só não toca aqui */ }
  }

  // Ping ao servidor do Concord: eco leve pela sinalização (o backend responde "pong" na hora, sem tocar o backplane).
  function measureSignalRtt(timeoutMs = 1500): Promise<number | null> {
    const socket = signalSocketRef.current;
    if (socket?.readyState !== WebSocket.OPEN) return Promise.resolve(null);
    const id = crypto.randomUUID();
    return new Promise((resolve) => {
      const startedAt = performance.now();
      const finish = (rtt: number | null) => { window.clearTimeout(timer); signalPingsRef.current.delete(id); resolve(rtt); };
      const timer = window.setTimeout(() => finish(null), timeoutMs);
      signalPingsRef.current.set(id, () => finish(Math.round(performance.now() - startedAt)));
      try { socket.send(JSON.stringify({ type: "ping", id })); } catch { finish(null); }
    });
  }

  // "Copiar diagnóstico" do popover: o getStats() de cada conexão resumido por buildDiagnosticsReport, sem IP, sem
  // nome, sem conteúdo. Só refs (o estado React aqui dentro pode estar velho). Nada sai daqui sozinho.
  async function getDiagnosticsReport(): Promise<DiagnosticsReport> {
    const peers = await Promise.all([...voiceMeshPeersRef.current.values()].map(async (peer) => {
      let stats: RTCStatsReport | null = null;
      try { stats = await peer.getStats(); } catch { /* indisponível enquanto o ICE renegocia: entra só com os estados */ }
      return { connectionState: peer.connectionState, iceConnectionState: peer.iceConnectionState, stats: stats ? [...stats.values()] : [] };
    }));
    const sfu = sfuSessionRef.current;
    const sfuReport = sfu ? await sfu.getConnectionReport() : null;
    const call = callConnectionRef.current;
    const screen = screenStreamRef.current ? (screenSfuPublicationRef.current ? "sfu" : "malha") : null;
    const camera = cameraStreamRef.current ? (cameraSfuPublicationRef.current ? "sfu" : "malha") : null;
    return buildDiagnosticsReport({
      generatedAt: new Date().toISOString(),
      userAgent: typeof navigator === "undefined" ? "" : navigator.userAgent,
      callStatus: `voz ${call.voice.phase} · tela ${call.screen.phase}${call.screen.error ? ` (${call.screen.error})` : ""} · sfu ${call.sfu}`,
      signaling: signalingPhaseRef.current,
      voiceSuppression: voiceSuppressorRef.current ? "cadeia Web Audio" : micStreamRef.current ? "nativo do navegador" : "sem microfone",
      local: { screen, camera },
      peers,
      sfu: sfu ? { phase: sfu.connectionPhase, e2ee: sfu.e2ee, e2eeStats: sfu.e2eeStats, publishing: sfu.activity.publishing, watching: sfu.activity.watching, stats: sfuReport ? [...sfuReport.values()] : null } : null,
      sfuUnavailable: sfuUnavailableRef.current,
      events: concordEvents(),
    });
  }

  async function getConnectionStats(): Promise<VoiceConnectionStats> {
    const peerEntries = [...voiceMeshPeersRef.current.entries()];
    const counters = voiceAudioCountersRef.current;
    for (const sessionId of [...counters.keys()]) if (!voiceMeshPeersRef.current.has(sessionId)) counters.delete(sessionId);
    let packetsReceived = 0, packetsLost = 0, directRoutes = 0, relayRoutes = 0;
    const jitters: number[] = [];
    const protocols = new Set<string>();
    const serverRtt = measureSignalRtt();
    // Estado por participante — nunca escondido atrás do agregado (ver aggregateCallStatus/perPeerStatus em
    // connection-recovery.ts) —, com o ping, a perda do intervalo, o jitter e a rota de cada um (network-diagnostics.ts).
    const perPeer = await Promise.all(peerEntries.map(async ([sessionId, peer]) => {
      const info = voicePeerInfoBySessionRef.current.get(sessionId);
      const row: VoiceConnectionStats["perPeer"][number] = { userId: info?.userId ?? sessionId, displayName: info?.displayName ?? "Participante", status: perPeerStatus({ connection: peer.connectionState, ice: peer.iceConnectionState }), rttMs: null, lossPercent: null, jitterMs: null, route: null };
      try {
        const stats = [...(await peer.getStats()).values()];
        const audio = readInboundAudio(stats);
        if (audio) {
          const previous = counters.get(sessionId), delta = audioCountersDelta(previous, audio);
          counters.set(sessionId, audio);
          packetsReceived += delta.received;
          packetsLost += delta.lost;
          row.lossPercent = lossPercentBetween(previous, audio);
          row.jitterMs = audio.jitterMs;
          if (audio.jitterMs !== null) jitters.push(audio.jitterMs);
        }
        const pair = readSelectedPair(stats);
        if (pair) {
          row.rttMs = pair.rttMs;
          row.route = pair.route;
          if (pair.route === "relay") relayRoutes += 1;
          else directRoutes += 1;
          if (pair.protocol) protocols.add(pair.protocol);
        }
      } catch { /* estatísticas podem ficar indisponíveis enquanto o ICE renegocia */ }
      return row;
    }));
    const latencies = perPeer.map((peer) => peer.rttMs).filter((value): value is number => value !== null);
    const sfu = sfuSessionRef.current, sfuActivity = sfu?.activity;
    const sfuInUse = Boolean(sfu && sfuActivity && (sfuActivity.publishing || sfuActivity.watching));
    const sfuReport = sfuInUse ? await sfu!.getConnectionReport() : null;
    const route = relayRoutes && directRoutes ? "mixed" : relayRoutes ? "relay" : directRoutes ? "direct" : "unknown";
    const packetTotal = packetsReceived + packetsLost;
    return {
      status: peerStatus,
      peers: peerEntries.length,
      latencyMs: latencies.length ? Math.round(latencies.reduce((sum, value) => sum + value, 0) / latencies.length) : null,
      jitterMs: jitters.length ? Math.round(jitters.reduce((sum, value) => sum + value, 0) / jitters.length) : null,
      packetLossPercent: packetTotal ? Math.round(packetsLost / packetTotal * 1000) / 10 : null,
      route,
      protocol: protocols.size ? [...protocols].join(" / ") : null,
      suppression: micMuted ? `${voiceSuppressionLabel} · microfone mudo` : voiceSuppressionLabel,
      perPeer,
      serverRttMs: await serverRtt,
      sfu: sfuInUse && sfuActivity ? { rttMs: sfuReport ? readSelectedPair(sfuReport.values())?.rttMs ?? null : null, ...sfuActivity } : null,
      transmission: screenSharingRef.current ? describeTransmission() : null,
    };
  }

  function describeTransmission(): NonNullable<VoiceConnectionStats["transmission"]> {
    const samples = screenHealthSamplesRef.current, last = samples.at(-1);
    const sendKbps = sentKbpsAllLayers(samples[0], last); // todas as camadas: aparece ao lado do upload estimado, que cobre o envio inteiro
    return {
      viaSfu: Boolean(screenSfuPublicationRef.current),
      sendKbps: sendKbps === null ? null : Math.round(sendKbps),
      limitation: last?.qualityLimitationReason ?? null,
      availableKbps: uploadCeilingRef.current.availableKbps,
      ceilingKbps: screenCeiling?.kbps ?? null,
      ceilingReason: screenCeiling?.reason ?? null,
      saturating: uploadSaturationSuspected(voicePriorityRef.current),
    };
  }

  async function medianSignalRtt(count: number) {
    const values: number[] = [];
    for (let index = 0; index < count; index++) { const rtt = await measureSignalRtt(1500); if (rtt !== null) values.push(rtt); }
    return median(values);
  }

  // Lê o par de candidatos de uma sessão SFU a cada 500 ms por `durationMs` (ping e upload estimado), pingando o
  // servidor de vez em quando no meio — com o upload cheio, os dois pings mostram quanto a fila do roteador cresce.
  async function sampleSfuPair(session: CloudflareSfuSession, durationMs: number) {
    const samples: { rttMs: number | null; availableKbps: number | null; sentKbps: number | null }[] = [];
    const serverRtts: number[] = [];
    const deadline = performance.now() + durationMs;
    let previousSent: { bytes: number; at: number } | null = null;
    while (performance.now() < deadline) {
      await new Promise((resolve) => window.setTimeout(resolve, 500));
      const [report, serverRtt] = await Promise.all([session.getConnectionReport(), samples.length % 2 ? measureSignalRtt(900) : Promise.resolve(null)]);
      const pair = report ? readSelectedPair(report.values()) : null;
      const sentBytes = report ? readOutboundVideoBytes(report.values()) : null, at = performance.now();
      const sentKbps = sentBytes !== null && previousSent && at > previousSent.at ? ((sentBytes - previousSent.bytes) * 8) / (at - previousSent.at) : null;
      if (sentBytes !== null) previousSent = { bytes: sentBytes, at };
      if (pair) samples.push({ rttMs: pair.rttMs, availableKbps: pair.availableOutgoingKbps, sentKbps });
      if (serverRtt !== null) serverRtts.push(serverRtt);
    }
    return { samples, serverLoadedRttMs: median(serverRtts) };
  }

  // Upload medido por WebRTC, nunca pelo backend (ele só cria a sessão SFU): um vídeo de ruído — que o encoder não
  // consegue comprimir — publicado numa sessão descartável do SFU da Cloudflare. Ninguém assina essa faixa; a
  // estimativa do controle de congestionamento (availableOutgoingBitrate) sobe até onde o upload deixa.
  async function measureSfuUpload() {
    if (!activeVoiceChannelId || sfuUnavailableRef.current) return null;
    const session = await CloudflareSfuSession.create(activeVoiceChannelId, sfuIceServers(rtcConfigRef.current)).catch(() => null);
    if (!session) return null;
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 360;
    const context = canvas.getContext("2d");
    const image = context?.createImageData(canvas.width, canvas.height);
    const pixels = image ? new Uint32Array(image.data.buffer) : null;
    let seed = 0x2545f491;
    const paint = () => {
      if (!context || !image || !pixels) return;
      for (let index = 0; index < pixels.length; index++) { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; pixels[index] = seed | 0xff000000; }
      context.putImageData(image, 0, 0);
    };
    paint();
    const stream = canvas.captureStream(30);
    const painter = window.setInterval(paint, 33);
    let publication: SfuPublication | null = null;
    try {
      publication = await session.publish(stream, { maxBitrate: CONNECTION_TEST_MAX_BPS, maxFramerate: 30 });
      const { samples, serverLoadedRttMs } = await sampleSfuPair(session, CONNECTION_TEST_LOAD_MS);
      return { ...summarizeUploadTest(samples, CONNECTION_TEST_MAX_BPS / 1000), serverLoadedRttMs };
    } catch { return null; /* SFU recusou a sessão de teste: o resultado sai sem upload */ }
    finally {
      window.clearInterval(painter);
      for (const track of stream.getTracks()) track.stop();
      if (publication) await Promise.race([session.unpublish(publication).catch(() => undefined), new Promise((resolve) => window.setTimeout(resolve, 2000))]);
      session.close();
    }
  }

  // "Testar conexão" do popover (~10 s, um de cada vez). Transmitindo, não envia nada a mais: pelo SFU lê a própria
  // transmissão (a estimativa fica limitada ao que está indo, então é um piso); na malha, não mede o upload.
  function runConnectionTest(): Promise<ConnectionTestResult> {
    connectionTestRef.current ??= performConnectionTest().finally(() => { connectionTestRef.current = null; });
    return connectionTestRef.current;
  }

  async function performConnectionTest(): Promise<ConnectionTestResult> {
    const serverRttMs = await medianSignalRtt(5);
    const route = worstRoute(await Promise.all([...voiceMeshPeersRef.current.values()].map(async (peer) => { try { return readSelectedPair((await peer.getStats()).values())?.route ?? null; } catch { return null; } })));
    const empty: ConnectionTestResult = { serverRttMs, route, sfuRttMs: null, bloatMs: null, uploadKbps: null, uploadAtLeast: false, uploadSource: null, uploadUnavailableReason: null };
    if (screenSharingRef.current) {
      const sfu = sfuSessionRef.current;
      if (!sfu || !screenSfuPublicationRef.current) return { ...empty, uploadUnavailableReason: "Pare a transmissão para medir o upload: ela está indo direto para as pessoas e o teste competiria com ela." };
      const reading = summarizeUploadTest((await sampleSfuPair(sfu, CONNECTION_TEST_LOAD_MS)).samples, CONNECTION_TEST_MAX_BPS / 1000);
      return { ...empty, sfuRttMs: reading.idleRttMs, uploadKbps: reading.uploadKbps, uploadAtLeast: reading.uploadKbps !== null, uploadSource: reading.uploadKbps === null ? null : "transmission" };
    }
    const upload = await measureSfuUpload();
    if (!upload || upload.uploadKbps === null) return { ...empty, sfuRttMs: upload?.idleRttMs ?? null, uploadUnavailableReason: "Não deu para medir o upload: o SFU da Cloudflare não respondeu ao envio de teste." };
    const bloats = [upload.loadedRttMs !== null && upload.idleRttMs !== null ? upload.loadedRttMs - upload.idleRttMs : null, upload.serverLoadedRttMs !== null && serverRttMs !== null ? upload.serverLoadedRttMs - serverRttMs : null].filter((value): value is number => value !== null);
    return { ...empty, sfuRttMs: upload.idleRttMs, bloatMs: bloats.length ? Math.max(0, ...bloats) : null, uploadKbps: upload.uploadKbps, uploadAtLeast: upload.atLeast, uploadSource: "sfu-test" };
  }

  // `intentKey`/`rebuild` só existem para anúncios de ESTADO (ver comentário
  // em pendingSignalIntentsRef) — offer/answer/ice_candidate nunca passam
  // esses parâmetros, então uma falha ali é só descartada, nunca enfileirada.
  function sendSignal(message: object, intentKey?: SignalIntentKey, rebuild?: () => object | null) {
    const socket = signalSocketRef.current;
    if (socket?.readyState !== WebSocket.OPEN) {
      if (intentKey && rebuild) pendingSignalIntentsRef.current.queue(intentKey, rebuild);
      return false;
    }
    socket.send(JSON.stringify(message));
    if (intentKey) pendingSignalIntentsRef.current.resolve(intentKey);
    return true;
  }

  // Chamado depois que a sinalização volta (signal_ready) — a fila mesma
  // (SignalIntentQueue) já garante que isso nunca é um replay cego: cada
  // intenção pendente é reconstruída a partir do estado ATUAL do app antes
  // de ser reenviada. Se a reconexão cair nesse meio-tempo, `sendSignal`
  // reenfileira sozinho.
  function flushPendingSignalIntents() {
    pendingSignalIntentsRef.current.flush((message, key, rebuild) => sendSignal(message, key, rebuild));
  }

  function clearPendingSignalIntents() {
    pendingSignalIntentsRef.current.clear();
  }

  function voiceMemberFromPeer(peer: PeerInfo): VoiceMember {
    const now = new Date().toISOString();
    return {
      channelId: activeVoiceChannelId,
      userId: peer.userId,
      sessionId: peer.sessionId,
      displayName: peer.displayName,
      level: peer.level ?? 0,
      muted: peer.muted ?? false,
      outputMuted: peer.outputMuted ?? false,
      avatarUrl: peer.avatarUrl ?? null,
      accentColor: peer.accentColor ?? "#68806e",
      joinedAt: peer.joinedAt ?? now,
      // Tempo DA CHAMADA (igual para todos) — é a única fonte dele na ligação
      // privada, que não passa pelo hub de workspace.
      callStartedAt: peer.callStartedAt ?? null,
      lastSeen: peer.lastSeen ?? now,
      screenSharing: typeof peer.screenSharing === "boolean" ? peer.screenSharing : undefined,
      // Antes descartados: o `??` de upsertRealtimePresence congelava o último valor e o selo da sessão sincronizada
      // não apagava. Só repassa quando o backend mandou booleano (payload antigo continua preservando o anterior).
      syncSession: typeof peer.syncSession === "boolean" ? peer.syncSession : undefined,
      syncSessionConductor: typeof peer.syncSessionConductor === "boolean" ? peer.syncSessionConductor : undefined,
    };
  }

  async function handleSignalMessage(data: SignalMessage, epoch: number) {
    if (data.type === "pong") return; // respondido antes da fila, em onMessage
    if (data.type === "signal_ready") {
      // Confirma esta tentativa como "pronta" primeiro — se a época já não
      // for a vigente (mensagem processada tardiamente pela fila serializada,
      // depois de uma tentativa mais nova já ter começado), aborta ANTES de
      // tocar em qualquer estado de sessão/malha. Único lugar do app que marca
      // a chamada como conectada (ver VoiceSignalConnection.confirmReady).
      if (!voiceSignalConnectionRef.current?.confirmReady(epoch)) return;
      // Compara sempre contra o último ID CONFIRMADO por um signal_ready
      // ANTERIOR — nunca contra o candidato do ticket desta própria tentativa
      // (ver decideSessionResumption). localSessionIdRef só é escrita aqui,
      // depois da decisão, nunca no momento em que o ticket é aceito.
      const previousConfirmedSessionId = localSessionIdRef.current;
      const isResume = decideSessionResumption(previousConfirmedSessionId, data.sessionId);
      connectionDiagRef.current.resume = isResume ? "resumed" : "new"; // relatório de conexão (um "expired" anterior já ficou nas linhas)
      forceFreshSessionRef.current = false;
      presenceConfirmedRef.current = true;
      everConfirmedRef.current = true;
      const freshRosterIds = new Set(data.peers.map((peer) => peer.sessionId));
      // Reconcilia com quem já tínhamos: uma retomada de sinalização (mesma
      // sessão, backend não avisou ninguém — ver VoiceSignalingRegistry) não
      // deve reofertar/renegociar pares que continuam com RTCPeerConnection
      // perfeitamente vivo. Só remove quem realmente não está mais no roster
      // (saiu de verdade enquanto estávamos desconectados) e só oferece a
      // quem ainda não tem um par por aqui.
      if (isResume) {
        for (const staleSessionId of [...voiceMeshPeersRef.current.keys()])
          if (!freshRosterIds.has(staleSessionId)) removeVoicePeer(staleSessionId);
      } else if (voiceMeshPeersRef.current.size > 0 || previousConfirmedSessionId) {
        // sessionId mudou (o backend não conseguiu segurar a vaga a tempo):
        // a malha antiga toda ficou órfã, ninguém no roster novo a reconhece
        // por essa identidade — os pares do outro lado já fecharam o
        // RTCPeerConnection que tinham conosco assim que receberam peer_left.
        // A publicação SFU antiga também morre com ela (estava anunciada sob a
        // identidade velha); as demais intenções pendentes (presença, sessão
        // sincronizada) continuam valendo e saem logo abaixo.
        closeVoiceMesh({ keepSignalIntents: true });
      }
      if (!isResume) {
        // O anúncio de tela pendente apontava para a publicação/identidade
        // antiga: nunca reenviá-lo com a sessionId nova.
        pendingSignalIntentsRef.current.resolve("screen_media");
        screenSignalStateRef.current = null;
      }
      // Só grava a sessão como CONFIRMADA depois de decidir isResume acima —
      // nunca antes (ver cabeçalho de decideSessionResumption).
      localSessionIdRef.current = data.sessionId;
      // Só DEPOIS da decisão de retomada: reconcilia as intenções de estado
      // (presença, tela, sessão sincronizada) que ficaram pendentes com o
      // socket fechado, sempre reconstruídas do estado ATUAL. Antes isto rodava
      // antes da decisão e podia reanunciar tracks SFU mortas com a sessionId nova.
      flushPendingSignalIntents();
      // Sem retomada, a tela que continua capturada é republicada de propósito
      // (nunca migra em silêncio para a malha). Disparado ANTES de ofertar aos
      // pares: publishScreenTransport marca screenTransportStartingRef na hora,
      // e createVoiceMeshPeer não pendura a tela na malha enquanto o SFU tenta.
      const screenToRepublish = !isResume && previousConfirmedSessionId && screenSharingRef.current ? screenStreamRef.current : null;
      if (screenToRepublish) void republishScreenForNewSession(screenToRepublish, data.sessionId);
      voicePeerInfoBySessionRef.current.clear();
      for (const peer of data.peers) {
        voicePeerInfoBySessionRef.current.set(peer.sessionId, peer);
        onVoicePresenceUpsert(voiceMemberFromPeer(peer));
        const existingPeer = voiceMeshPeersRef.current.get(peer.sessionId);
        if (!existingPeer) {
          // No roster, sem RTCPeerConnection local — par novo (ou a malha
          // antiga inteira foi descartada acima por mudança de sessionId).
          await offerToPeer(peer.sessionId);
          continue;
        }
        // Já tínhamos um par para essa sessão. Se o WebSocket e o ICE caíram
        // juntos, `restartIcePeer` pode ter desistido enquanto o socket
        // estava fechado (`signalSocketRef.current?.readyState !==
        // WebSocket.OPEN`) — sem re-tentar aqui, esse par ficava travado para
        // sempre em disconnected/failed, porque oniceconnectionstatechange só
        // dispara de novo numa MUDANÇA de estado, e ele já estava parado.
        // connected/completed: preserva sem tocar. Um estado intermediário
        // preso (connecting/new por tempo demais) já tem seu próprio watchdog
        // armado por quem criou a oferta original.
        const iceState = existingPeer.iceConnectionState;
        if (existingPeer.signalingState === "have-local-offer" && existingPeer.localDescription?.type === "offer") {
          sendSignal({ type: "offer", targetSessionId: peer.sessionId, description: existingPeer.localDescription });
          armOfferResend(peer.sessionId);
          armConnectivityWatchdog(peer.sessionId, PEER_CONNECTIVITY_WATCHDOG_MS);
        } else if (pendingRenegotiationRef.current.has(peer.sessionId) && existingPeer.signalingState === "stable") {
          pendingRenegotiationRef.current.delete(peer.sessionId);
          void renegotiatePeer(peer.sessionId);
        } else if (iceState === "disconnected" || iceState === "failed") void restartIcePeer(peer.sessionId);
      }
      // Snapshot autoritativo da sessão sincronizada (plano de controle
      // confiável pelo WebSocket) — quem entra agora ou está retomando não
      // precisa esperar a malha WebRTC/datachannel se formar para saber que
      // já existe um filme rolando. Só aplica se ainda não tivermos uma
      // sessão local (numa retomada rápida, o datachannel que nunca caiu já
      // conhece o estado certo — não sobrescreve com um snapshot possivelmente
      // mais velho).
      // Retomada de quem transmite: ao entrar em linger o backend avisou a sala (media_stop) e limpou o anúncio
      // guardado; reanuncia o que ainda está publicado no SFU.
      if (isResume) reannounceSfuMedia();
      // Anúncios de tela/webcam: o snapshot do backend é a fonte da verdade, com ou sem retomada (ARQ-08).
      applyMediaSnapshot(data.peers);
      if (data.syncState && !syncSessionRef.current) {
        handleWireMessage(JSON.stringify({
          type: "sync_start",
          id: data.syncState.id,
          mediaUrl: data.syncState.mediaUrl,
          mediaTitle: data.syncState.mediaTitle,
          positionSeconds: data.syncState.positionSeconds,
          paused: data.syncState.paused,
          kind: data.syncState.kind,
        } satisfies WireMessage), "");
      }
      updatePeerStatus();
      return;
    }
    if (data.type === "peer_joined") {
      voicePeerInfoBySessionRef.current.set(data.sessionId, data);
      onVoicePresenceUpsert(voiceMemberFromPeer(data));
      playUiSound("user-join");
      updatePeerStatus();
      for (const media of data.media ?? []) handleWireMessage(JSON.stringify(wireFromSnapshotMedia(media, data.displayName) satisfies WireMessage), data.sessionId);
      const publication = screenSfuPublicationRef.current;
      const stream = screenStreamRef.current;
      if (publication && stream) sendSfuMediaState(true, stream.id, publication);
      return;
    }
    if (data.type === "server_draining") {
      // O backend avisou que vai fechar o socket para um deploy — o cliente
      // ainda não fez nada: só se prepara mentalmente. O onclose do próprio
      // WebSocket (que virá logo em seguida com o código 4009) é quem decide
      // a reconexão rápida; aqui só evita mostrar uma mensagem de erro genérica
      // caso algo mais dispare setNotice antes disso.
      return;
    }
    if (data.type === "heartbeat_ack") {
      // Servidor antigo não manda rosterActive: não muda nada. false = o socket
      // vive, mas o roster global não confirmou a sessão (Redis oscilando) —
      // "Conexão instável" no dock até a próxima confirmação.
      if (typeof data.rosterActive === "boolean" && presenceConfirmedRef.current !== data.rosterActive) {
        presenceConfirmedRef.current = data.rosterActive;
        publishCallConnectionState();
      }
      return;
    }
    if (data.type === "sfu_republish_request") {
      if (voicePeerInfoBySessionRef.current.has(data.senderSessionId)) handleSfuRepublishRequest(data.streamId, data.sfuSessionId ?? null);
      return;
    }
    if (data.type === "presence_state") {
      voicePeerInfoBySessionRef.current.set(data.sessionId, data);
      onVoicePresenceUpsert(voiceMemberFromPeer(data));
      // Quem transmite liga screenSharingRef ANTES de publicar e desliga ANTES do media_stop: presença sem tela é a
      // palavra da própria sessão (RT-01: só ela). Chega a cada ~80 ms, então só age se houver algo a apagar.
      if (data.screenSharing === false && (announcementsRef.current.ofSession(data.sessionId, "screen").length || remoteBroadcastsRef.current.some((item) => item.sessionId === data.sessionId && item.kind === "screen"))) {
        removeRemoteBroadcastsByOwner(data.sessionId, "screen");
        endLiveWatchIfScreenGone(data.userId);
      }
      return;
    }
    if (data.type === "peer_left") {
      const departed = voicePeerInfoBySessionRef.current.get(data.sessionId);
      voicePeerInfoBySessionRef.current.delete(data.sessionId);
      const userId = departed?.userId ?? data.userId;
      const personLeft = Boolean(userId) && userId !== user.id && ![...voicePeerInfoBySessionRef.current.values()].some((peer) => peer.userId === userId);
      if (![...voicePeerInfoBySessionRef.current.values()].some((peer) => peer.userId === userId)) onVoicePresenceRemove(userId, data.sessionId);
      // Só toca "saiu" quando a PESSOA saiu de vez: uma sessão antiga (F5, aba velha, app reiniciado) encerrada pelo
      // servidor, ou outra sessão minha, não é ninguém saindo — antes tocava o som e confundia ("mas eu não saí").
      if (personLeft) playUiSound("user-leave");
      removeVoicePeer(data.sessionId);
      e2eeKeysRef.current?.dropSender(data.sessionId);
      rotateE2eeKey(`sessão ${data.sessionId}${personLeft ? "" : departed ? ", sessão antiga de quem continua na chamada" : ", desconhecida por esta página"}`);
      updatePeerStatus();
      return;
    }
    if (data.type === "media_stop") {
      const userId = voicePeerInfoBySessionRef.current.get(data.senderSessionId)?.userId;
      const item = announcementsRef.current.get(announcementId(data.senderSessionId, data.streamId));
      // O WebSocket de quem transmite caiu (linger): a capa sai na hora, mas o que eu já assisto continua — a mídia
      // segue pelo SFU, a retomada reanuncia e, se a sessão não voltar, o peer_left limpa.
      if (data.reason === "linger") { if (item) forgetAnnouncement(item); }
      else removeRemoteBroadcastsByOwner(data.senderSessionId, data.kind, data.streamId);
      if (userId && data.kind === "screen") endLiveWatchIfScreenGone(userId, data.reason !== "linger");
      return;
    }
    if (data.type === "sfu_media_state") {
      handleWireMessage(JSON.stringify(wireFromSfuMediaState(data) satisfies WireMessage), data.senderSessionId);
      return;
    }
    if (data.type === "sync_state") {
      // Início/fim autoritativo pelo WebSocket — reusa a mesma lógica de
      // sync_start/sync_stop do datachannel para não duplicar (e arriscar
      // divergir) o tratamento de troca de mídia/YouTube/URL direta. Mas o
      // condutor agora também reanuncia periodicamente pelo WebSocket (posição
      // e pause/play, não só início/fim — ver announceSyncNow/startSyncHeartbeat)
      // para o snapshot do backend nunca ficar parado: se a sessão já é a
      // mesma que já conhecemos localmente, isso é só uma atualização de
      // posição/pause, não um novo início — tratar como "sync_start" de novo
      // reabriria a lista de episódios, resetaria autoplay etc. a cada 10s.
      if (data.active && data.payload) {
        if (syncSessionRef.current?.id === data.payload.id) {
          handleWireMessage(JSON.stringify({ type: "sync_state", id: data.payload.id, positionSeconds: data.payload.positionSeconds, paused: data.payload.paused } satisfies WireMessage), data.senderSessionId);
        } else {
          handleWireMessage(JSON.stringify({
            type: "sync_start",
            id: data.payload.id,
            mediaUrl: data.payload.mediaUrl,
            mediaTitle: data.payload.mediaTitle,
            positionSeconds: data.payload.positionSeconds,
            paused: data.payload.paused,
            kind: data.payload.kind,
          } satisfies WireMessage), data.senderSessionId);
        }
      } else if (!data.active && syncSessionRef.current) {
        handleWireMessage(JSON.stringify({ type: "sync_stop", id: syncSessionRef.current.id } satisfies WireMessage), data.senderSessionId);
      }
      return;
    }

    // offer/answer/candidate atrasado de uma sessão que já saiu não pode
    // ressuscitar um RTCPeerConnection fantasma. O roster reconciliado por
    // signal_ready/peer_joined é a autoridade sobre quem ainda pertence à sala.
    if (!voicePeerInfoBySessionRef.current.has(data.senderSessionId)) return;
    let peer = createVoiceMeshPeer(data.senderSessionId);
    if (data.type === "ice_candidate") {
      // Candidato relacionado a uma oferta que decidimos ignorar de propósito
      // (colisão, lado "não educado") — o outro lado vai reenviar tudo de
      // novo quando enxergar a nossa oferta, então nem vale a pena tentar.
      if (ignoreOfferRef.current.get(data.senderSessionId)) return;
      if (peer.remoteDescription) {
        if (!iceCandidateMatchesRemoteDescription(data.candidate, peer.remoteDescription)) return;
        try { await peer.addIceCandidate(data.candidate); }
        catch (error) { console.warn("Concord: candidato ICE rejeitado", data.senderSessionId, error); }
      } else {
        const pending = pendingIceRef.current.get(data.senderSessionId) ?? [];
        // Uma negociação normal usa poucos candidatos. O teto impede um par
        // instável de acumular indefinidamente candidatos de gerações antigas.
        if (pending.length < 128) pending.push(data.candidate);
        pendingIceRef.current.set(data.senderSessionId, pending);
      }
      return;
    }

    if (data.type === "offer") {
      // Perfect negotiation completo: os dois lados podem ofertar ao mesmo
      // tempo (glare). O par "educado" (isPolitePeer) cede — descarta a
      // própria oferta em voo e aceita a recebida; o "não educado" ignora a
      // oferta recebida (e os candidatos ICE dela) e mantém a própria, que o
      // outro lado vai acabar aceitando quando enxergar a dele. A colisão é
      // detectada por QUALQUER estado fora de "stable" — não só
      // "have-local-offer" — porque `makingOffer` também cobre a janela entre
      // criar a oferta e `setLocalDescription` resolver, antes do
      // signalingState mudar.
      // O outro lado recriou a conexão dele do zero: a daqui ficou órfã. Recria na hora e responde pela nova, em vez
      // de falhar ao aplicar a oferta e esperar o watchdog (ver offerComesFromNewConnection).
      if (offerComesFromNewConnection(peer.remoteDescription?.sdp, data.description?.sdp)) {
        console.debug("Concord: o par recriou a conexão; recriando a daqui para responder", data.senderSessionId);
        removeVoicePeer(data.senderSessionId, { preserveIceRestartState: true });
        peer = createVoiceMeshPeer(data.senderSessionId);
        if (shouldForceRelay(iceRestartAttemptsRef.current.get(data.senderSessionId) ?? 0, ICE_RELAY_FALLBACK_ATTEMPTS)) forceRelayConfiguration(data.senderSessionId, peer);
      }
      const remoteRestartsIce = offerRestartsIce(peer.remoteDescription?.sdp, data.description?.sdp);
      const { ignoreOffer: ignoreThisOffer, shouldRollback } = decideOfferCollision({
        polite: isPolitePeer(localSessionIdRef.current, data.senderSessionId),
        makingOffer: makingOfferRef.current.get(data.senderSessionId) ?? false,
        isSettingRemoteAnswerPending: isSettingRemoteAnswerPendingRef.current.get(data.senderSessionId) ?? false,
        signalingState: peer.signalingState,
      });
      ignoreOfferRef.current.set(data.senderSessionId, ignoreThisOffer);
      if (ignoreThisOffer) return;
      try {
        if (shouldRollback) await peer.setLocalDescription({ type: "rollback" });
        await peer.setRemoteDescription(withoutColorSpace(data.description));
        await flushPendingIce(data.senderSessionId, peer);
        const answer = await peer.createAnswer();
        if (answer.sdp) answer.sdp = tuneOpusSdp(answer.sdp);
        await peer.setLocalDescription(answer);
        sendSignal({ type: "answer", targetSessionId: data.senderSessionId, description: peer.localDescription });
        // O outro lado já está refazendo a rota: o reinício daqui deixa de ser o próximo passo e vira a reserva.
        if (remoteRestartsIce) deferIceRestart(data.senderSessionId, peer);
        updatePeerStatus();
      } catch (error) {
        console.warn("Concord: falha ao responder oferta recebida", data.senderSessionId, error);
        armConnectivityWatchdog(data.senderSessionId, PEER_CONNECTIVITY_WATCHDOG_MS);
      }
      return;
    }

    if (data.type === "answer") {
      if (peer.signalingState !== "have-local-offer") return; // resposta atrasada/duplicada para uma negociação que já avançou
      try {
        isSettingRemoteAnswerPendingRef.current.set(data.senderSessionId, true);
        await peer.setRemoteDescription(withoutColorSpace(data.description));
        await flushPendingIce(data.senderSessionId, peer);
        updatePeerStatus();
      } catch (error) {
        console.warn("Concord: falha ao aplicar resposta remota", data.senderSessionId, error);
        armConnectivityWatchdog(data.senderSessionId, PEER_CONNECTIVITY_WATCHDOG_MS);
      } finally {
        isSettingRemoteAnswerPendingRef.current.set(data.senderSessionId, false);
      }
    }
  }

  // Força o relay num par. setConfiguration lança em par fechado (ou se o navegador recusar a troca): sem o try/catch, a
  // exceção escapava do handler da fila de sinalização ou do watchdog e deixava a negociação pela metade.
  function forceRelayConfiguration(sessionId: string, peer: RTCPeerConnection) {
    try { peer.setConfiguration({ ...rtcConfigRef.current, iceTransportPolicy: "relay" }); }
    catch (error) { console.warn("Concord: o par recusou a troca para relay", sessionId, error); }
  }

  async function flushPendingIce(sessionId: string, peer: RTCPeerConnection) {
    const candidates = pendingIceRef.current.get(sessionId) ?? [];
    pendingIceRef.current.delete(sessionId);
    for (const candidate of candidates) {
      if (!iceCandidateMatchesRemoteDescription(candidate, peer.remoteDescription)) continue;
      await peer.addIceCandidate(candidate).catch(() => undefined);
    }
  }

  async function offerToPeer(targetSessionId: string) {
    const peer = createVoiceMeshPeer(targetSessionId);
    ensureControlChannel(targetSessionId, peer);
    // Reentrância defensiva: um par novíssimo não deveria ter uma oferta em
    // voo ainda, mas se `signal_ready` chamar isso duas vezes para a mesma
    // sessão (roster reconciliado com uma corrida), a segunda chamada não
    // pode competir com `createOffer`/`setLocalDescription` da primeira.
    if (makingOfferRef.current.get(targetSessionId)) { pendingRenegotiationRef.current.add(targetSessionId); return; }
    makingOfferRef.current.set(targetSessionId, true);
    try {
      const offer = await peer.createOffer();
      if (offer.sdp) offer.sdp = tuneOpusSdp(offer.sdp);
      await peer.setLocalDescription(offer);
      const sent = sendSignal({ type: "offer", targetSessionId, description: peer.localDescription });
      if (!sent) pendingRenegotiationRef.current.add(targetSessionId);
      else { armOfferResend(targetSessionId); armConnectivityWatchdog(targetSessionId, PEER_CONNECTIVITY_WATCHDOG_MS); }
    } catch (error) {
      console.warn("Concord: falha ao criar/enviar oferta inicial", targetSessionId, error);
      pendingRenegotiationRef.current.add(targetSessionId); // tenta de novo quando o par estabilizar
    } finally {
      makingOfferRef.current.set(targetSessionId, false);
    }
  }

  async function renegotiatePeer(targetSessionId: string) {
    const peer = voiceMeshPeersRef.current.get(targetSessionId);
    if (!peer) { pendingRenegotiationRef.current.delete(targetSessionId); return; }
    if (signalSocketRef.current?.readyState !== WebSocket.OPEN) { pendingRenegotiationRef.current.add(targetSessionId); return; }
    // A checagem de signalingState sozinha não fecha a janela entre `createOffer`
    // e `setLocalDescription` resolver — o navegador só muda o signalingState
    // depois que `setLocalDescription` de fato aplica a oferta. `makingOfferRef`
    // cobre exatamente essa janela, impedindo duas ofertas locais concorrentes
    // no mesmo RTCPeerConnection.
    if (peer.signalingState !== "stable" || makingOfferRef.current.get(targetSessionId)) {
      // Não descarta: fica pendente e volta assim que
      // peer.onsignalingstatechange anunciar "stable" de novo (ver
      // createVoiceMeshPeer). Perder isso silenciosamente é o que fazia
      // câmera/tela somem de renegociações concorrentes.
      pendingRenegotiationRef.current.add(targetSessionId);
      return;
    }
    makingOfferRef.current.set(targetSessionId, true);
    try {
      const offer = await peer.createOffer();
      if (offer.sdp) offer.sdp = tuneOpusSdp(offer.sdp);
      await peer.setLocalDescription(offer);
      if (!sendSignal({ type: "offer", targetSessionId, description: peer.localDescription })) pendingRenegotiationRef.current.add(targetSessionId);
      else armOfferResend(targetSessionId);
    } catch (error) {
      console.warn("Concord: falha ao renegociar oferta local", targetSessionId, error);
      pendingRenegotiationRef.current.add(targetSessionId); // tenta de novo quando voltar a estabilizar
    } finally {
      makingOfferRef.current.set(targetSessionId, false);
    }
  }

  async function restartIcePeer(targetSessionId: string) {
    const peer = voiceMeshPeersRef.current.get(targetSessionId);
    const localSessionId = localSessionIdRef.current;
    if (!peer || !localSessionId) return;
    // Sem socket, o próximo signal_ready reinicia o ICE dos pares parados. Com outra negociação em voo, tenta de novo
    // logo: antes desistia aqui e, como o estado do ICE não muda mais sozinho, o par ficava mudo até o fim da chamada.
    if (signalSocketRef.current?.readyState !== WebSocket.OPEN) return;
    if (peer.signalingState !== "stable" || makingOfferRef.current.get(targetSessionId)) { retryIceRestartSoon(targetSessionId, peer); return; }

    const attempts = (iceRestartAttemptsRef.current.get(targetSessionId) ?? 0) + 1;
    iceRestartAttemptsRef.current.set(targetSessionId, attempts);
    const forcingRelay = shouldForceRelay(attempts, ICE_RELAY_FALLBACK_ATTEMPTS) && peer.getConfiguration().iceTransportPolicy !== "relay";
    if (forcingRelay) forceRelayConfiguration(targetSessionId, peer);

    // O canal de controle (chat/voto/sincronia) roda sobre o mesmo DTLS/SCTP do
    // ICE: quando o ICE cai de vez ("failed"), o navegador fecha o datachannel
    // junto, e ele não volta sozinho só porque o ICE reconectou. Sem recriar
    // aqui, votação/chat/sessão sincronizada ficam mudos mesmo com o áudio de
    // volta — foi essa lacuna que produzia sync_start atrasado (e o "pulo" de
    // segundos) quando finalmente chegava um canal novo.
    const controlChannel = voiceMeshChannelsRef.current.get(targetSessionId);
    if (!controlChannel || controlChannel.readyState === "closed" || controlChannel.readyState === "closing") {
      voiceMeshChannelsRef.current.delete(targetSessionId);
      bindControlChannel(targetSessionId, peer.createDataChannel("concord-control", { ordered: true }));
    }

    makingOfferRef.current.set(targetSessionId, true);
    try {
      peer.restartIce();
      const offer = await peer.createOffer({ iceRestart: true });
      if (offer.sdp) offer.sdp = tuneOpusSdp(offer.sdp);
      await peer.setLocalDescription(offer);
      if (!sendSignal({ type: "offer", targetSessionId, description: peer.localDescription })) {
        pendingRenegotiationRef.current.add(targetSessionId);
        return;
      }
      updatePeerStatus();
      // Sem aviso na tela: a rota se refaz sozinha e o dock já mostra "Conexão instável" enquanto isso.
      console.debug(forcingRelay ? "Concord: rota direta falhou várias vezes; reiniciando o ICE só pelo relay" : "Concord: rota P2P mudou; reiniciando o ICE", targetSessionId);
      armOfferResend(targetSessionId);
      armConnectivityWatchdog(targetSessionId, ICE_RESTART_CONNECTIVITY_WATCHDOG_MS);
    } catch (error) {
      console.warn("Concord: ICE restart falhou ao criar/enviar oferta", targetSessionId, error);
      updatePeerStatus();
      retryIceRestartSoon(targetSessionId, peer);
    } finally {
      makingOfferRef.current.set(targetSessionId, false);
    }
  }

  // Reinício de ICE que não pôde sair agora (outra negociação em voo, ou a oferta falhou): tenta de novo enquanto a
  // rota continuar parada. Usa o mesmo timer por par de handleIceConnectionState, então nunca há dois agendados.
  function retryIceRestartSoon(targetSessionId: string, peer: RTCPeerConnection, delayMs = 1_500) {
    const previous = iceRestartTimersRef.current.get(targetSessionId);
    if (previous !== undefined) window.clearTimeout(previous);
    iceRestartTimersRef.current.set(targetSessionId, window.setTimeout(() => {
      iceRestartTimersRef.current.delete(targetSessionId);
      if (voiceMeshPeersRef.current.get(targetSessionId) !== peer) return;
      if (peer.iceConnectionState === "disconnected" || peer.iceConnectionState === "failed") void restartIcePeer(targetSessionId);
    }, delayMs));
  }

  // O outro lado mandou uma oferta que já reinicia o ICE. Se este lado tinha o próprio reinício agendado, ele espera a
  // rota nova ter chance de fechar e só age se ela não fechar.
  function deferIceRestart(targetSessionId: string, peer: RTCPeerConnection) {
    if (!iceRestartTimersRef.current.has(targetSessionId)) return;
    retryIceRestartSoon(targetSessionId, peer, ICE_RESTART_CONNECTIVITY_WATCHDOG_MS);
  }

  // Toda oferta enviada ganha um vigia: sem resposta, é reenviada (a mesma descrição local) até a negociação fechar.
  // Ver offerResendDelayMs em connection-recovery.ts.
  function armOfferResend(targetSessionId: string, resends = 0) {
    clearOfferResend(targetSessionId);
    offerResendRef.current.set(targetSessionId, window.setTimeout(() => {
      offerResendRef.current.delete(targetSessionId);
      const peer = voiceMeshPeersRef.current.get(targetSessionId);
      if (!peer || peer.signalingState !== "have-local-offer" || peer.localDescription?.type !== "offer") return;
      // Sem socket, o signal_ready reenvia esta mesma oferta (e arma o vigia de novo).
      if (!sendSignal({ type: "offer", targetSessionId, description: peer.localDescription })) return;
      console.debug("Concord: oferta sem resposta; reenviada", targetSessionId, resends + 1);
      armOfferResend(targetSessionId, resends + 1);
    }, offerResendDelayMs(resends)));
  }

  function clearOfferResend(targetSessionId: string) {
    const timer = offerResendRef.current.get(targetSessionId);
    if (timer === undefined) return;
    window.clearTimeout(timer);
    offerResendRef.current.delete(targetSessionId);
  }

  // Se um par não voltar a "connected" dentro do prazo depois de uma oferta
  // inicial ou de um ICE restart, a negociação é tratada como irrecuperável:
  // recria o RTCPeerConnection inteiro do zero em vez de ficar preso
  // indefinidamente num estado "connecting"/"disconnected".
  function armConnectivityWatchdog(targetSessionId: string, timeoutMs: number) {
    const previous = connectivityWatchdogTimersRef.current.get(targetSessionId);
    if (previous !== undefined) window.clearTimeout(previous);
    const timer = window.setTimeout(() => {
      connectivityWatchdogTimersRef.current.delete(targetSessionId);
      const peer = voiceMeshPeersRef.current.get(targetSessionId);
      if (!peer || peer.connectionState === "connected") return;
      const stillWanted = voicePeerInfoBySessionRef.current.has(targetSessionId);
      // Se o backend/sinalização estiver fora, destruir o peer não ajuda:
      // não há como enviar a oferta do substituto e o RTP existente ainda
      // pode estar fluindo. Deixa uma renegociação pendente para signal_ready
      // e conserva áudio/vídeo em vez de entrar numa tempestade de recriações.
      //
      // A mesma lógica vale quando o socket ESTÁ aberto mas a sinalização
      // ainda não provou estar estável (menos de SIGNAL_STABILITY_WINDOW_MS
      // desde o último signal_ready): num blip do backend (ex.: reinício no
      // Railway), o socket abre, fica "ready" por poucos segundos e cai nos
      // 1006 antes do ICE ter qualquer chance de convergir — sem essa checagem
      // o watchdog recria o RTCPeerConnection repetidamente, sem nunca poder
      // ter sucesso, só gerando churn. Ver signalReadySinceRef/onPhaseChange.
      const signalingStable = iceRouteIsStable(signalReadySinceRef.current, Date.now(), SIGNAL_STABILITY_WINDOW_MS);
      if (stillWanted && (signalSocketRef.current?.readyState !== WebSocket.OPEN || !signalingStable)) {
        pendingRenegotiationRef.current.add(targetSessionId);
        updatePeerStatus();
        return;
      }
      console.warn("Concord: negociação com par não convergiu a tempo; recriando RTCPeerConnection", targetSessionId, peer.connectionState);
      // Conta como mais uma tentativa fracassada na mesma rota — mesmo
      // contador usado por handleIceConnectionState/restartIcePeer, para que
      // uma sequência de recriações (sem nunca passar por "failed" a tempo do
      // ICE restart normal contar) também escale para relay forçado.
      const attempts = (iceRestartAttemptsRef.current.get(targetSessionId) ?? 0) + 1;
      iceRestartAttemptsRef.current.set(targetSessionId, attempts);
      removeVoicePeer(targetSessionId, { preserveIceRestartState: true });
      if (stillWanted && signalSocketRef.current?.readyState === WebSocket.OPEN) {
        const nextPeer = createVoiceMeshPeer(targetSessionId);
        if (shouldForceRelay(attempts, ICE_RELAY_FALLBACK_ATTEMPTS)) forceRelayConfiguration(targetSessionId, nextPeer);
        void offerToPeer(targetSessionId);
      }
    }, timeoutMs);
    connectivityWatchdogTimersRef.current.set(targetSessionId, timer);
  }

  function clearConnectivityWatchdog(targetSessionId: string) {
    const timer = connectivityWatchdogTimersRef.current.get(targetSessionId);
    if (timer === undefined) return;
    window.clearTimeout(timer);
    connectivityWatchdogTimersRef.current.delete(targetSessionId);
  }

  function handleIceConnectionState(targetSessionId: string, peer: RTCPeerConnection) {
    const previousTimer = iceRestartTimersRef.current.get(targetSessionId);
    if (previousTimer !== undefined) {
      window.clearTimeout(previousTimer);
      iceRestartTimersRef.current.delete(targetSessionId);
    }

    if (peer.iceConnectionState === "connected" || peer.iceConnectionState === "completed") {
      // Não zera o contador na hora — só marca desde quando está estável.
      // Uma rota que oscila connected/disconnected a cada poucos segundos
      // nunca deve "resetar de graça": só ganha uma folha limpa depois de
      // ICE_STABILITY_WINDOW_MS realmente estável (ver iceRouteIsStable),
      // checado abaixo na próxima falha. Sem isso o fallback para relay
      // (shouldForceRelay) nunca era alcançado numa rota flapping.
      if (!iceStableSinceRef.current.has(targetSessionId)) iceStableSinceRef.current.set(targetSessionId, Date.now());
      clearConnectivityWatchdog(targetSessionId);
      return;
    }

    if (peer.iceConnectionState === "failed" || peer.iceConnectionState === "disconnected") {
      const stableSince = iceStableSinceRef.current.get(targetSessionId) ?? null;
      if (iceRouteIsStable(stableSince, Date.now(), ICE_STABILITY_WINDOW_MS)) iceRestartAttemptsRef.current.delete(targetSessionId);
      iceStableSinceRef.current.delete(targetSessionId);
      const isPrimaryRestarter = localSessionIdRef.current.localeCompare(targetSessionId) < 0;
      const baseDelay = peer.iceConnectionState === "failed" ? 0 : 4000;
      const delay = baseDelay + (isPrimaryRestarter ? 0 : 2500);
      const timer = window.setTimeout(() => {
        iceRestartTimersRef.current.delete(targetSessionId);
        if (peer.iceConnectionState === "disconnected" || peer.iceConnectionState === "failed") void restartIcePeer(targetSessionId);
      }, delay);
      iceRestartTimersRef.current.set(targetSessionId, timer);
    }
  }

  function createVoiceMeshPeer(targetSessionId: string) {
    const existing = voiceMeshPeersRef.current.get(targetSessionId);
    if (existing) return existing;

    const peer = new RTCPeerConnection(rtcConfigRef.current);
    voiceMeshPeersRef.current.set(targetSessionId, peer);

    const micTrack = micStreamRef.current?.getAudioTracks()[0];
    if (micTrack && micStreamRef.current) {
      const micSender = peer.addTrack(micTrack, micStreamRef.current);
      voiceMeshMicSendersRef.current.set(targetSessionId, micSender);
      preferOpusAudioCodec(peer.getTransceivers().find((transceiver) => transceiver.sender === micSender));
      void tuneMicEncoding(micSender);
    }

    const screen = screenStreamRef.current;
    if (screen && !screenSfuPublicationRef.current && !screenTransportStartingRef.current) {
      addScreenTracksToMeshPeer(targetSessionId, peer, screen);
      if (screenMeshBridgeRef.current) screenMeshBridgeSessionsRef.current.add(targetSessionId); // par novo durante a ponte: sender de ponte
    }
    const camera = cameraStreamRef.current;
    if (camera && !cameraSfuPublicationRef.current) addCameraTrackToMeshPeer(targetSessionId, peer, camera);

    peer.onicecandidate = (event) => {
      if (event.candidate) sendSignal({ type: "ice_candidate", targetSessionId, candidate: event.candidate.toJSON() });
    };
    peer.ondatachannel = (event) => bindControlChannel(targetSessionId, event.channel);
    peer.ontrack = (event) => attachRemoteTrack(targetSessionId, event);
    peer.onconnectionstatechange = () => {
      scheduleUpdatePeerStatus(targetSessionId, peer.connectionState === "disconnected" || peer.connectionState === "failed");
      if (peer.connectionState === "connected") {
        clearConnectivityWatchdog(targetSessionId);
        // Reaplica o teto/prioridade da voz já negociado: a chamada logo após addTrack roda antes da oferta, e há
        // navegador que recusa setParameters nesse momento — sem esta segunda vez a voz ficava no padrão (~32 kbps,
        // prioridade baixa) para sempre. Idempotente.
        const micSender = voiceMeshMicSendersRef.current.get(targetSessionId);
        if (micSender) void tuneMicEncoding(micSender);
        const cameraSender = cameraMeshSendersRef.current.get(targetSessionId);
        if (cameraSender) void tuneCameraEncoding(cameraSender);
      }
      // Mais um par significa mais uma cópia do vídeo saindo daqui. Redistribui o
      // orçamento assim que ele conecta, senão a transmissão fica estourando o
      // teto até o próximo ciclo do afinador.
      if (peer.connectionState === "connected" && screenSharingRef.current) void tuneScreenSenders();
    };
    peer.oniceconnectionstatechange = () => handleIceConnectionState(targetSessionId, peer);
    // renegotiatePeer() enfileira em pendingRenegotiationRef quando o par não
    // está "stable" (outra negociação em voo); assim que volta a "stable",
    // dispara de novo em vez de deixar a renegociação perdida para sempre.
    peer.onsignalingstatechange = () => {
      if (peer.signalingState !== "stable") return;
      // A colisão de ofertas (glare) já foi resolvida — um `ignoreOfferRef`
      // que ficasse `true` até a PRÓXIMA oferta recebida (em vez de até aqui)
      // fazia candidatos ICE legítimos da negociação seguinte (ex.: mais
      // candidatos trickle depois que a conexão já estabeleceu) serem
      // descartados silenciosamente por um booleano persistente, não pela
      // colisão em si.
      ignoreOfferRef.current.delete(targetSessionId);
      clearOfferResend(targetSessionId);
      if (pendingRenegotiationRef.current.delete(targetSessionId)) void renegotiatePeer(targetSessionId);
    };
    return peer;
  }

  // O anúncio da minha tela atual pela malha (canal abrindo, ou `media_state_request` de quem perdeu o anúncio).
  function currentScreenMediaState(): WireMessage | null {
    const screen = screenStreamRef.current;
    if (!screen) return null;
    const publication = screenSfuPublicationRef.current;
    return {
      type: "media_state",
      kind: "screen",
      active: true,
      streamId: screen.id,
      displayName: user.displayName,
      transport: publication ? "sfu" : "mesh",
      sfuSessionId: publication?.sessionId,
      sfuTracks: publication?.tracks,
      e2ee: publication?.e2ee === true,
    };
  }

  function ensureControlChannel(targetSessionId: string, peer: RTCPeerConnection) {
    if (voiceMeshChannelsRef.current.has(targetSessionId)) return;
    bindControlChannel(targetSessionId, peer.createDataChannel("concord-control", { ordered: true }));
  }

  function bindControlChannel(targetSessionId: string, dataChannel: RTCDataChannel) {
    voiceMeshChannelsRef.current.set(targetSessionId, dataChannel);
    dataChannel.onopen = () => {
      // Nunca escreve "connected" direto — um datachannel abrindo é só UM
      // sinal entre vários (ver aggregateCallStatus); outro par com problema
      // não pode ser mascarado por este canal em particular ter aberto bem.
      updatePeerStatus();
      sendE2eeKeys(dataChannel);
      // quem entra depois (ou o par recriado) fica sabendo na hora quais telas eu estou assistindo
      if (watchedScreensRef.current.length) dataChannel.send(JSON.stringify({ type: "watch_state", streams: watchedScreensRef.current } satisfies WireMessage));
      dataChannel.send(JSON.stringify({ type: "screen_state", active: screenSharingRef.current } satisfies WireMessage));
      if (screenSharingRef.current && nativeSourceMinimizedRef.current) dataChannel.send(JSON.stringify({ type: "screen_source_state", minimized: true } satisfies WireMessage));
      const screenState = currentScreenMediaState();
      if (screenState) dataChannel.send(JSON.stringify(screenState));
      if (cameraStreamRef.current) dataChannel.send(JSON.stringify(cameraMediaState(cameraStreamRef.current) satisfies WireMessage));
      // Quem entra no meio da transmissão oferece somente as faixas que já
      // conhece. Uma resposta WebRTC não pode inventar a seção de vídeo; assim
      // que o canal abre, o transmissor faz uma nova oferta com tela + áudio.
      if (screenSharingRef.current && !screenSfuPublicationRef.current) void renegotiatePeer(targetSessionId);
      const session = syncSessionRef.current;
      if (session?.conductor) {
        const player = videoRef.current;
        const youtubePlayer = session.kind === "youtube" ? youtubePlayerRef.current : null;
        dataChannel.send(JSON.stringify({
          type: "sync_start",
          id: session.id,
          mediaUrl: session.mediaUrl,
          mediaTitle: session.mediaTitle,
          positionSeconds: youtubePlayer?.getCurrentTime() ?? player?.currentTime ?? 0,
          paused: youtubePlayer ? youtubePlayer.getPlayerState() !== 1 : player?.paused ?? true,
          kind: session.kind,
        } satisfies WireMessage));
      }
    };
    dataChannel.onmessage = (event) => {
      const raw = String(event.data);
      if (!handleE2eeWire(raw, targetSessionId)) handleWireMessage(raw, targetSessionId);
    };
    dataChannel.onclose = () => {
      if (voiceMeshChannelsRef.current.get(targetSessionId) === dataChannel) voiceMeshChannelsRef.current.delete(targetSessionId);
      updatePeerStatus();
    };
  }

  // Volume é só local (ajusta o que EU escuto, nunca o que os outros ouvem
  // de mim) — por isso mexe direto no <audio> de cada peer em vez de pedir
  // pro remetente mudar o ganho do microfone dele.
  // O reforço automático de quem fala baixo (stepPlaybackBoost) multiplica o
  // volume por pessoa. O <audio> não passa de 100%: o reforço só aparece
  // quando o volume geral × o da pessoa está abaixo disso — tocar a voz pelo
  // Web Audio (que passaria de 100%) tiraria a voz recebida do cancelamento
  // de eco do Chrome (ver arquitetura.md, "Reforço de quem fala baixo").
  function effectiveVolume(userId: string) {
    const { masterVolume: master, memberVolumes: members } = playbackMixRef.current;
    return Math.min(1, Math.max(0, master * (members[userId] ?? 1)));
  }

  function voicePlaybackVolume(sessionId: string) {
    return Math.min(1, effectiveVolume(voicePeerInfoBySessionRef.current.get(sessionId)?.userId ?? "") * (playbackBoostRef.current.get(sessionId) ?? 1));
  }

  useEffect(() => {
    playbackMixRef.current = { masterVolume, memberVolumes };
    voiceMeshAudiosRef.current.forEach((audio, sessionId) => { audio.volume = voicePlaybackVolume(sessionId); });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- voicePlaybackVolume lê só refs
  }, [masterVolume, memberVolumes]);

  useEffect(() => {
    soundboardMixRef.current = { volume: soundboardVolume, muted: soundboardMuted, masterVolume, memberVolumes, onActivity: onSoundboardActivity };
    applySoundboardMasterGain();
  }, [soundboardVolume, soundboardMuted, masterVolume, memberVolumes, onSoundboardActivity]);

  // Saída de áudio escolhida no workspace (app/audio-output.ts): vale para as vozes (cada <audio> da malha
  // também recebe ao ser criado), o áudio da transmissão e o player da sessão. O YouTube toca dentro de um
  // iframe de outra origem — ali o navegador não deixa escolher a saída.
  useEffect(() => {
    const apply = (deviceId?: string) => {
      for (const audio of voiceMeshAudiosRef.current.values()) void applyOutputToElement(audio, deviceId);
      for (const element of [...screenAudiosRef.current.values(), videoRef.current, streamVideoRef.current]) void applyOutputToElement(element, deviceId);
    };
    apply();
    return onOutputDeviceChange(apply);
  }, []);

  useEffect(() => {
    const playback = soundboardPlaybackRef;
    return () => {
      const context = playback.current;
      playback.current = null;
      soundboardMasterGainRef.current = null;
      soundboardOutputRef.current?.dispose();
      soundboardOutputRef.current = null;
      if (context) void context.close().catch(() => undefined);
    };
  }, []);

  useEffect(() => {
    micGainRef.current = micGain;
    voiceSuppressorRef.current?.chain.setInputVolume(micGain);
  }, [micGain]);

  function attachRemoteTrack(targetSessionId: string, event: RTCTrackEvent) {
    const announcedStream = event.streams[0];
    const streamKey = `${targetSessionId}:${announcedStream?.id ?? event.track.id}`;
    const stream = remoteTrackStreamsRef.current.get(streamKey) ?? new MediaStream();
    remoteTrackStreamsRef.current.set(streamKey, stream);
    for (const track of announcedStream?.getTracks() ?? [event.track])
      if (!stream.getTracks().some((current) => current.id === track.id)) stream.addTrack(track);
    if (!stream.getTracks().some((current) => current.id === event.track.id)) stream.addTrack(event.track);
    const isScreenStream = event.track.kind === "video" || stream.getVideoTracks().length > 0 || remoteScreenStreamIdsRef.current.has(stream.id);

    if (isScreenStream) {
      const peerInfo = voicePeerInfoBySessionRef.current.get(targetSessionId);
      const announcement = announcementsRef.current.get(announcementId(targetSessionId, stream.id));
      const kind = announcement?.kind ?? "screen";
      const broadcastId = `${targetSessionId}:${stream.id}`;
      if (stoppedBroadcastsRef.current.has(broadcastId)) return;
      const current = remoteBroadcastsRef.current.find((item) => item.id === broadcastId);
      if (current && current.stream !== stream && keepSfuOverMesh({ subscribedOnSfu: sfuRemoteTracksRef.current.has(broadcastId), waitingToReturn: sfuReturnRef.current.has(broadcastId), sfuVideoReceiving: videoReceiving(current.stream.getVideoTracks()) })) {
        // Cópia P2P atrasada de uma transmissão que já toca pelo SFU: fica no SFU e pede para soltar o P2P.
        remoteScreenStreamIdsRef.current.add(stream.id);
        const pendingAudio = pendingRemoteAudioTimersRef.current.get(streamKey);
        if (pendingAudio !== undefined) window.clearTimeout(pendingAudio);
        pendingRemoteAudioTimersRef.current.delete(streamKey);
        releaseMeshFallback(targetSessionId, stream.id);
        return;
      }
      const receivedBroadcast = {
        id: broadcastId,
        sessionId: targetSessionId,
        // sem o peer na lista ainda, o anúncio do SFU diz quem é: o volume/mudo da tela é por pessoa e precisa da mesma chave nas duas rotas
        userId: peerInfo?.userId ?? [...sfuAnnouncedRef.current.values()].find((item) => item.senderSessionId === targetSessionId)?.senderUserId ?? targetSessionId,
        displayName: announcement?.displayName ?? peerInfo?.displayName ?? "Participante",
        kind,
        stream,
      } satisfies RemoteBroadcast;
      upsertRemoteBroadcast(receivedBroadcast);
      const pendingAudio = pendingRemoteAudioTimersRef.current.get(streamKey);
      if (pendingAudio !== undefined) window.clearTimeout(pendingAudio);
      pendingRemoteAudioTimersRef.current.delete(streamKey);
      remoteScreenStreamIdsRef.current.add(stream.id);
      const mistakenVoiceAudio = voiceMeshAudiosRef.current.get(targetSessionId);
      if (mistakenVoiceAudio?.srcObject === stream) {
        mistakenVoiceAudio.pause();
        mistakenVoiceAudio.srcObject = null;
        voiceMeshAudiosRef.current.delete(targetSessionId);
        detachSpeakingProbe(targetSessionId);
      }
      event.track.addEventListener("ended", () => {
        stream.removeTrack(event.track);
        // A ponte P2P da tela sendo desfeita depois que a transmissão voltou ao
        // SFU: as faixas novas já estão neste mesmo MediaStream — não é o fim.
        if (event.track.kind === "video") {
          if (!stream.getVideoTracks().some((track) => track.readyState === "live")) removeRemoteBroadcast(broadcastId);
        }
        else bindRemoteScreenAudio(stream);
        if (stream.getTracks().length === 0) remoteTrackStreamsRef.current.delete(streamKey);
      });
      return;
    }

    const previousTimer = pendingRemoteAudioTimersRef.current.get(streamKey);
    if (previousTimer !== undefined) window.clearTimeout(previousTimer);
    const timer = window.setTimeout(() => {
      pendingRemoteAudioTimersRef.current.delete(streamKey);
      if (stream.getVideoTracks().length > 0 || remoteScreenStreamIdsRef.current.has(stream.id)) {
        bindRemoteScreenAudio(stream);
        return;
      }
      const audio = voiceMeshAudiosRef.current.get(targetSessionId) ?? new Audio();
      voiceMeshAudiosRef.current.set(targetSessionId, audio);
      void applyOutputToElement(audio);
      audio.autoplay = true;
      audio.muted = outputMutedRef.current;
      audio.volume = voicePlaybackVolume(targetSessionId);
      audio.srcObject = stream;
      if (!audio.muted) void audio.play().then(() => setAudioPlaybackBlocked(false)).catch(() => setAudioPlaybackBlocked(true));
      // O anel desta pessoa sai do áudio que chega dela, não do nível que ela manda.
      attachSpeakingProbe(targetSessionId, stream);
    }, 180);
    pendingRemoteAudioTimersRef.current.set(streamKey, timer);
  }

  // As faixas de áudio de uma tela mudaram (chegou, acabou, ressubscrição no SFU): religa o <audio> dela se ela está
  // sendo ouvida. Chamado a cada mudança, assistida ou não; quem decide se toca é audibleScreenIdsRef.
  function bindRemoteScreenAudio(stream: MediaStream) {
    const item = remoteBroadcastsRef.current.find((broadcast) => broadcast.stream === stream || broadcast.stream.id === stream.id);
    if (!item) return;
    if (selectedViewRef.current === item.id) setScreenHasAudio(stream.getAudioTracks().some((track) => track.readyState === "live"));
    if (audibleScreenIdsRef.current.has(item.id)) attachScreenAudio(item);
  }

  function screenAudioVolume(item: Pick<RemoteBroadcast, "userId" | "kind">) { return streamVolumeOf(streamVolumesRef.current, streamVolumeKey(item), defaultStreamVolumeRef.current); }

  function attachScreenAudio(item: RemoteBroadcast) {
    // tela do player ampliado: som pelo <video> dele (um caminho só — o <audio> separado dela sai)
    if (screenSoundOnPlayer(item)) { detachScreenAudio(item.id); applyPlayerSound(item); return; }
    const tracks = item.stream.getAudioTracks().filter((track) => track.readyState === "live");
    let audio = screenAudiosRef.current.get(item.id);
    if (tracks.length === 0) { if (audio) { audio.pause(); audio.srcObject = null; } return; }
    if (!audio) {
      audio = new Audio();
      audio.autoplay = true;
      screenAudiosRef.current.set(item.id, audio);
      // Toca de novo depois de ir para a saída escolhida: o play() de antes do setSinkId pode ficar na saída errada (ou calado).
      const created = audio;
      void applyOutputToElement(created).then(() => {
        if (screenAudiosRef.current.get(item.id) === created && created.srcObject && !created.muted && created.paused) playScreenAudio(created);
      });
    }
    const currentTracks = (audio.srcObject as MediaStream | null)?.getAudioTracks() ?? [];
    if (currentTracks.length !== tracks.length || currentTracks.some((track, index) => track.id !== tracks[index]?.id))
      audio.srcObject = new MediaStream(tracks);
    const volume = screenAudioVolume(item);
    audio.volume = volume;
    audio.muted = volume === 0;
    if (!audio.muted && audio.paused) playScreenAudio(audio);
  }

  /** A tela é a do player ampliado e está sendo ouvida: o som sai pelo <video> do player, não por um <audio> separado. */
  function screenSoundOnPlayer(item: Pick<RemoteBroadcast, "id" | "stream">) {
    const player = streamVideoRef.current;
    return Boolean(player) && item.id === selectedViewRef.current && player?.srcObject === item.stream && audibleScreenIdsRef.current.has(item.id);
  }

  /** Volume e mudo da transmissão aplicados no <video> do player. Se o navegador recusar tocar com som (autoplay), o
   *  vídeo segue mudo e aparece "Ativar áudio"; esse mudo não é pedido da pessoa (playerAutoplayMuteRef). */
  function applyPlayerSound(item: Pick<RemoteBroadcast, "userId" | "kind">) {
    const player = streamVideoRef.current;
    if (!player) return;
    const volume = screenAudioVolume(item);
    player.volume = volume;
    const mute = volume === 0;
    if (player.muted !== mute) player.muted = mute;
    if (mute) return;
    void player.play().then(() => setAudioPlaybackBlocked(false)).catch((error: unknown) => {
      console.warn("Concord: o som da tela no player não começou a tocar", error instanceof Error ? `${error.name}: ${error.message}` : error);
      if (!playbackBlockedBy(error)) return;
      playerAutoplayMuteRef.current = true;
      player.muted = true;
      playStreamVideo(player);
      setAudioPlaybackBlocked(true);
    });
  }

  // Só bloqueio de autoplay de verdade acende o "Ativar áudio": a troca de srcObject (volta ao SFU, republicação, P2P)
  // aborta o play() anterior com AbortError, e isso não é bloqueio — o play() seguinte já está a caminho.
  function playScreenAudio(audio: HTMLAudioElement) {
    void audio.play().then(() => setAudioPlaybackBlocked(false)).catch((error: unknown) => {
      console.warn("Concord: o som da tela não começou a tocar", error instanceof Error ? `${error.name}: ${error.message}` : error);
      if (playbackBlockedBy(error)) setAudioPlaybackBlocked(true);
    });
  }

  /** As entradas de audibleScreenIdsFor agora, para o log (aWhy) e o aviso do console. */
  function audibleScreensWhy() {
    const player = streamVideoRef.current;
    return `min=${callViewMinimized ? 1 : 0} stage=${broadcastActive ? 1 : 0} sel=${selectedBroadcastId === selectedViewRef.current ? "ok" : `${selectedBroadcastId}|${selectedViewRef.current}`} mini=${miniplayerSourceId || "-"} grid=${callGridActive ? 1 : 0} pin=${pinnedTile ? 1 : 0} pip=${streamPictureInPicture ? 1 : 0} visivel=${player && player.getClientRects().length > 0 ? 1 : 0}`;
  }

  /** Foto do som da tela ampliada para o log da transmissão (campos a* — ver stream-log.ts). null = não é tela de outra pessoa. */
  /** Som da minha tela neste segundo, para o log; null = transmitindo sem som. */
  async function readSharedAudioSnapshot(): Promise<SharedAudioSnapshot | null> {
    const track = screenStreamRef.current?.getAudioTracks().find((current) => current.readyState === "live");
    if (!track) return null;
    const reports = [await sfuSessionRef.current?.getTrackStats(track) ?? null];
    for (const peer of voiceMeshPeersRef.current.values()) reports.push(await peer.getStats(track).catch(() => null));
    for (const report of reports) {
      const snapshot = report ? readSharedAudio(report.values(), track.muted, desktopAudioStats(track)) : null;
      if (snapshot) return snapshot;
    }
    return null;
  }

  async function readScreenAudioSnapshot(): Promise<ScreenAudioSnapshot | null> {
    const item = remoteBroadcastsRef.current.find((broadcast) => broadcast.id === selectedViewRef.current);
    if (!item || item.kind !== "screen") return null;
    const live = item.stream.getAudioTracks().filter((track) => track.readyState === "live");
    const audio = screenAudiosRef.current.get(item.id) ?? null;
    const source = (audio?.srcObject as MediaStream | null) ?? null;
    const elementTrackIds = new Set((source?.getAudioTracks() ?? []).filter((track) => track.readyState === "live").map((track) => track.id));
    let inbound = null;
    const track = live[0];
    if (track) {
      const reports = [await sfuSessionRef.current?.getTrackStats(track) ?? null];
      for (const peer of voiceMeshPeersRef.current.values()) reports.push(await peer.getStats(track).catch(() => null));
      for (const report of reports) { inbound = report ? readScreenAudioInbound(report.values()) : null; if (inbound) break; }
    }
    const player = screenSoundOnPlayer(item) ? streamVideoRef.current : null;
    if (player) return {
      tracks: live.length, tracksMuted: live.filter((current) => current.muted).length,
      element: player.paused ? "paused" : "player", elementMuted: player.muted, elementVolume: player.volume, stale: false,
      audible: true, streamVolume: screenAudioVolume(item), blocked: audioPlaybackBlocked, why: audibleScreensWhy(),
      sinkId: "sinkId" in player ? String((player as HTMLVideoElement & { sinkId: string }).sinkId) : null, inbound,
    };
    return {
      tracks: live.length, tracksMuted: live.filter((current) => current.muted).length,
      element: !audio ? "none" : !source ? "empty" : audio.paused ? "paused" : "playing",
      elementMuted: audio ? audio.muted : null, elementVolume: audio ? audio.volume : null,
      stale: live.length > 0 && Boolean(audio) && live.some((current) => !elementTrackIds.has(current.id)),
      audible: audibleScreenIdsRef.current.has(item.id), streamVolume: screenAudioVolume(item), blocked: audioPlaybackBlocked, why: audibleScreensWhy(),
      sinkId: audio && "sinkId" in audio ? String((audio as HTMLAudioElement & { sinkId: string }).sinkId) : null,
      inbound,
    };
  }

  // Relatório automático (ADR 0006): disparou aqui. Grava mais QUALITY_TAIL_MS e pede a parte do outro lado pelo datachannel
  // P2P que já existe (quem assiste pede a quem transmite; quem transmite pede a todos, e só quem assiste esta tela responde).
  function startQualityReport(source: QualitySource, summary: string, role: "viewer" | "sender") {
    const reportId = crypto.randomUUID();
    qualityReportedRef.current.add(qualityBroadcastKey(source));
    source.recording = { reportId, role, roomId: source.roomId, summary, endsAt: Date.now() + QUALITY_TAIL_MS, answer: false };
    console.warn("Concord: transmissão ruim detectada; gravando o log por mais 2 min para o relatório de qualidade", summary);
    const message = JSON.stringify({ type: "quality_report_request", reportId, streamId: source.streamId } satisfies WireMessage);
    const channels = source.direction === "in" ? [voiceMeshChannelsRef.current.get(source.senderSessionId)] : [...voiceMeshChannelsRef.current.values()];
    for (const channel of channels) if (channel?.readyState === "open") channel.send(message);
  }

  // O outro lado detectou: grava a minha parte da mesma janela com o mesmo reportId. Quem desligou não responde.
  function answerQualityReportRequest(senderSessionId: string, data: unknown) {
    const request = parseQualityReportRequest(data);
    if (!request || !qualityReportsRef.current) return;
    if (request.kind === "watch_failed") { answerWatchFailedRequest(request); return; }
    for (const source of qualitySourcesRef.current.values()) {
      const askedBySender = source.direction === "in" && source.senderSessionId === senderSessionId && source.streamId === request.streamId;
      const askedByViewer = source.direction === "out" && source.streamId === request.streamId;
      // já gravando para esta transmissão: a parte sai com o outro reportId e o backend junta pela transmissão
      if ((!askedBySender && !askedByViewer) || source.recording) continue;
      qualityReportedRef.current.add(qualityBroadcastKey(source));
      source.recording = { reportId: request.reportId, role: source.direction === "in" ? "viewer" : "sender", roomId: source.roomId, summary: "", endsAt: Date.now() + QUALITY_TAIL_MS, answer: true };
      console.debug("Concord: o outro lado pediu o log para o relatório de qualidade; gravando por mais 2 min", request.reportId);
    }
  }

  // Alguém clicou em Assistir a minha tela e ela não abriu (watch-report.ts): manda já (o problema já passou) o anel "out"
  // da tela que estou enviando, se houver, mais uma foto do meu lado — transmitindo, anúncio, publicação no SFU, e2ee.
  // Uma resposta por transmissão nesta página (vários espectadores pedindo não viram vários envios).
  function answerWatchFailedRequest(request: { reportId: string; streamId: string }) {
    const key = qualityBroadcastKey({ broadcasterUserId: user.id, streamId: request.streamId });
    if (qualityReportedRef.current.has(key)) return;
    qualityReportedRef.current.add(key);
    const publication = screenSfuPublicationRef.current, signal = screenSignalStateRef.current;
    const snapshot: SenderWatchSnapshot = {
      now: Date.now(), sharing: screenSharingRef.current && Boolean(screenStreamRef.current), announcing: signal?.active === true,
      announcedStreamMatches: signal?.active === true && signal.streamId === request.streamId, sfuPublished: Boolean(publication),
      sfuSession: sfuSessionRef.current?.connectionPhase ?? null, recovering: screenRecoveringRef.current, meshBridge: screenMeshBridgeRef.current,
      e2ee: publication?.e2ee === true, meshViewers: screenMeshSendersRef.current.size,
    };
    const out = [...qualitySourcesRef.current.values()].find((source) => source.direction === "out");
    const outbound = out ? [...out.log] : [];
    const requestedFps = screenTargetFpsRef.current;
    console.debug("Concord: quem assiste não conseguiu abrir a minha tela; mandando a minha parte do diagnóstico", request.reportId);
    postQualityPart(out?.roomId || activeVoiceChannelId, qualityReportBody({
      reportId: request.reportId, role: "sender", broadcasterUserId: user.id, streamId: request.streamId, kind: "watch_failed",
      summary: senderWatchSummary(snapshot, outbound.length), entries: [...outbound, senderWatchEntry(snapshot)],
      format: (lines) => formatStreamLog(lines, { userAgent: navigator.userAgent, ...(out?.meta ?? { codec: null, implementation: null, hardware: null }), requestedFps }),
    }));
  }

  // Foto de um segundo do "Conectando…" de quem assiste (watch-report.ts): presença, anúncio, malha com quem transmite,
  // assinatura no SFU. Só estados e números; do par de candidatos, só o tipo.
  async function probeLiveWatch(userId: string, startedAt: number, attempt: number) {
    const sessions = [...voicePeerInfoBySessionRef.current.values()].filter((peer) => peer.userId === userId);
    const announced = announcementsRef.current.ofUser(userId, "screen");
    const announcement = announced.find((item) => item.transport === "sfu") ?? announced[0];
    const sessionId = announcement?.sessionId ?? sessions[0]?.sessionId ?? "";
    const pc = voiceMeshPeersRef.current.get(sessionId);
    const stats = pc && pc.connectionState === "connected" ? await pc.getStats().catch(() => null) : null;
    const subscribe = announcement ? watchSubscribeRef.current.get(announcement.id) : undefined;
    const socket = signalSocketRef.current;
    const probe: WatchProbe = {
      now: Date.now(), startedAt, attempt, voiceJoined: Boolean(activeVoiceChannelId), signalReady: presenceConfirmedRef.current, wsOpen: socket?.readyState === WebSocket.OPEN,
      sessions: sessions.length, sessionsSharing: sessions.filter((peer) => peer.screenSharing === true).length,
      announced: Boolean(announcement), transport: announcement?.transport ?? null, e2ee: announcement ? announcement.requireEncrypted : null, sfuTracks: announcement?.tracks.length ?? 0,
      pc: pc?.connectionState ?? null, ice: pc?.iceConnectionState ?? null, dc: voiceMeshChannelsRef.current.get(sessionId)?.readyState ?? null, pair: stats ? selectedPairType(stats.values()) : null,
      sfuSession: sfuSessionRef.current?.connectionPhase ?? null, subscribe: subscribe?.phase ?? null, subscribeError: subscribe?.error ?? null, subscribeTries: subscribe?.tries ?? 0,
      meshFallback: announcement ? sfuReturnRef.current.has(announcement.id) : false, receiving: remoteBroadcastsRef.current.some((item) => item.userId === userId && item.kind === "screen"),
    };
    return watchLogEntry(probe);
  }

  // Estado da assinatura no SFU de cada transmissão de tela, só para o diagnóstico do Assistir (não decide nada).
  function markWatchSubscribe(broadcastId: string, kind: "screen" | "camera", phase: string, error?: unknown) {
    if (kind !== "screen") return;
    const map = watchSubscribeRef.current, previous = map.get(broadcastId);
    map.delete(broadcastId);
    map.set(broadcastId, { phase, error: error === undefined ? previous?.error ?? null : sanitizeDiagnosticError(error), tries: (previous?.tries ?? 0) + (phase === "subscribing" ? 1 : 0) });
    if (map.size > 32) map.delete(map.keys().next().value as string);
  }

  // Manda a parte gravada (POST /api/calls/{roomId}/quality-reports) e volta a guardar só o anel de 60 s. Falha não para nada.
  function sendQualityPart(source: QualitySource) {
    const recording = source.recording;
    source.recording = null;
    if (!recording || !source.log.length || !recording.roomId) return;
    const entries = [...source.log];
    source.log.splice(0, Math.max(0, source.log.length - QUALITY_RING_SECONDS));
    const requestedFps = source.direction === "out" ? screenTargetFpsRef.current : null;
    const body = qualityReportBody({
      reportId: recording.reportId, role: recording.role, broadcasterUserId: source.broadcasterUserId, streamId: source.streamId,
      summary: recording.summary || qualityAnswerSummary(recording.role, entries), entries,
      format: (lines) => formatStreamLog(lines, { userAgent: navigator.userAgent, ...source.meta, requestedFps }),
    });
    postQualityPart(recording.roomId, body);
  }

  // Manda pelo datachannel de cada sessão de uma pessoa. Um canal "open" de uma sessão antiga (transporte morto) lança
  // OperationError no send: um canal ruim não pode impedir os outros nem quem chamou de seguir. Devolve quantos saíram.
  function sendToUserChannels(userId: string, message: string) {
    let sent = 0;
    for (const peer of voicePeerInfoBySessionRef.current.values()) {
      const channel = peer.userId === userId ? voiceMeshChannelsRef.current.get(peer.sessionId) : undefined;
      if (channel?.readyState !== "open") continue;
      try { channel.send(message); sent += 1; }
      catch (error) { console.warn("Concord: canal de controle aberto, mas o envio falhou (sessão antiga?)", peer.sessionId, error instanceof Error ? error.name : error); }
    }
    return sent;
  }

  function postQualityPart(roomId: string, body: QualityReportBody, sentTitle = "Relatório de qualidade da transmissão enviado") {
    if (!roomId) return;
    void api<{ accepted: boolean }>(`/api/calls/${roomId}/quality-reports`, { method: "POST", body: JSON.stringify(body) })
      .then(() => setNotice({ kind: "info", title: sentTitle }))
      .catch((error: unknown) => console.warn("Concord: o relatório automático não foi enviado", error instanceof Error ? error.message : error));
  }

  // Relatório de conexão presa (connection-report.ts): um episódio começa quando a chamada deixa de estar conectada
  // com presença confirmada e termina quando volta. Chamado a cada mudança de estado (publishCallConnectionState) e
  // pelo vigia de 5 s. Só estados e números: nunca IP, candidato ICE, SDP, token ou URL. Sair da chamada descarta.
  function observeConnectionEpisode() {
    const connection = voiceSignalConnectionRef.current;
    if (!connection) { connectionEpisodeRef.current = null; return; }
    const now = Date.now();
    const healthy = signalingPhaseRef.current === "connected" && presenceConfirmedRef.current;
    let episode = connectionEpisodeRef.current;
    const diag = connectionDiagRef.current;
    if (!episode) {
      if (healthy || !activeVoiceChannelId) return;
      episode = startConnectionEpisode(now, crypto.randomUUID().replace(/-/g, "").slice(0, 16), activeVoiceChannelId);
      connectionEpisodeRef.current = episode;
      // O código do fechamento que abriu o episódio fica; o resto recomeça.
      Object.assign(diag, { ticketStatus: null, resume: null, queueTimeouts: 0, hardReset: false });
    }
    const peers: Record<string, number> = {};
    for (const peer of voiceMeshPeersRef.current.values()) peers[peer.connectionState] = (peers[peer.connectionState] ?? 0) + 1;
    appendConnectionLog(episode, connectionLogEntry(episode, {
      now, phase: connection.phase, signaling: signalingPhaseRef.current, attempt: diag.attempt, ws: connection.socket?.readyState ?? null,
      closeCode: diag.closeCode, closeReason: diag.closeReason, ticketStatus: diag.ticketStatus, resume: diag.resume, queueTimeouts: diag.queueTimeouts,
      hardReset: diag.hardReset, presenceConfirmed: presenceConfirmedRef.current, peers, visible: document.visibilityState === "visible", online: navigator.onLine,
    }), now);
    if (!healthy) return;
    connectionEpisodeRef.current = null;
    if (!connectionEpisodeReportable({ startedAt: episode.startedAt, endedAt: now, hardReset: episode.hardReset, enabled: qualityReportsRef.current, alreadyReported: false })) return;
    console.warn("Concord: a chamada ficou presa sem conexão e voltou; enviando o relatório de conexão", Math.round((now - episode.startedAt) / 1000), "s");
    postQualityPart(episode.roomId, qualityReportBody({
      reportId: crypto.randomUUID(), role: "sender", broadcasterUserId: user.id, streamId: connectionReportStreamId(episode.key), kind: "connection",
      summary: connectionEpisodeSummary(episode, now), entries: episode.log, format: (lines) => formatConnectionLog(lines, { userAgent: navigator.userAgent }),
    }), "Relatório de conexão enviado");
  }

  function detachScreenAudio(broadcastId: string) {
    const audio = screenAudiosRef.current.get(broadcastId);
    if (!audio) return;
    audio.pause();
    audio.srcObject = null;
    screenAudiosRef.current.delete(broadcastId);
  }

  function syncScreenAudios() {
    const audible = audibleScreenIdsRef.current;
    for (const id of [...screenAudiosRef.current.keys()]) if (!audible.has(id) || !remoteBroadcastsRef.current.some((item) => item.id === id)) detachScreenAudio(id);
    for (const item of remoteBroadcastsRef.current) if (item.kind === "screen" && audible.has(item.id)) attachScreenAudio(item);
    // a tela do player deixou de ser ouvida (palco fechado, minimizado sem ela): o <video> volta a mudo
    const player = streamVideoRef.current;
    const selected = remoteBroadcastsRef.current.find((item) => item.id === selectedViewRef.current);
    if (player && !player.muted && selectedViewRef.current !== "sync" && !(selected && screenSoundOnPlayer(selected))) player.muted = true;
  }

  function changeStreamVolume(source: Pick<RemoteBroadcast, "userId" | "kind">, value: number) {
    const key = streamVolumeKey(source);
    const next = clampVolume(value);
    if (next > 0) rememberedStreamVolumesRef.current.set(key, next);
    const volumes = withStreamVolume(streamVolumesRef.current, key, next);
    streamVolumesRef.current = volumes;
    setStreamVolumes(volumes);
    // o mudo vale para esta sessão; no armazenamento fica o volume de antes (ver stream-volume.ts)
    try { localStorage.setItem(STREAM_VOLUMES_STORAGE_KEY, serializeStreamVolumes(volumes, rememberedStreamVolumesRef.current)); } catch { /* armazenamento bloqueado: vale só nesta aba */ }
    for (const item of remoteBroadcastsRef.current) if (streamVolumeKey(item) === key && audibleScreenIdsRef.current.has(item.id)) attachScreenAudio(item);
  }

  function toggleStreamMute(source: Pick<RemoteBroadcast, "userId" | "kind">) {
    const key = streamVolumeKey(source);
    const current = screenAudioVolume(source);
    const { volume, remembered } = toggledStreamVolume(current, rememberedStreamVolumesRef.current.get(key) ?? (defaultStreamVolumeRef.current || 1));
    rememberedStreamVolumesRef.current.set(key, remembered);
    changeStreamVolume(source, volume);
  }

  /** Volume do controlador de uma fonte: só tela de outra pessoa (a webcam é muda; a própria prévia não toca). */
  function streamVolumeControl(source: Pick<CallGridSource, "userId" | "kind" | "local" | "displayName">): MediaVolume | null {
    if (source.kind !== "screen" || source.local) return null;
    return { value: streamVolumeOf(streamVolumes, streamVolumeKey(source), defaultStreamVolumeRef.current), label: `a tela de ${source.displayName}`, onChange: (value) => changeStreamVolume(source, value), onToggleMute: () => toggleStreamMute(source), onUnblock: audioPlaybackBlocked ? () => void playRemoteAudio() : null };
  }

  function clearRemoteScreen(stream?: MediaStream) {
    if (stream) remoteScreenStreamIdsRef.current.delete(stream.id);
    if (stream && remoteScreenStreamRef.current?.id !== stream.id) return;
    remoteScreenStreamRef.current = null;
    remoteScreenOwnerRef.current = null;
    // Tela compartilhada e URL sincronizada usam o mesmo <video>. Limpar o
    // srcObject enquanto existe uma sessão por URL reinicia alguns navegadores
    // no 00:00, mesmo que srcObject já seja null.
    if (streamVideoRef.current && !screenSharingRef.current) streamVideoRef.current.srcObject = null;
    setScreenHasAudio(false);
    setPlaybackPaused(false);
  }

  // Nunca reporta "conectado" quando só uma parte da malha está bem — ver
  // app/room-client/connection-recovery.ts. O status agregado governa a UI
  // geral; cada participante ainda expõe o problema individual via
  // perPeerStatus/getConnectionStats (indicador por linha, não escondido).
  function updatePeerStatus() {
    const peers = [...voiceMeshPeersRef.current.values()].map((peer) => ({ connection: peer.connectionState, ice: peer.iceConnectionState }));
    const status = aggregateCallStatus(peers, signalingPhaseRef.current);
    setPeerStatus(status);
    publishCallConnectionState(status);
  }

  // Estado em camadas (voz, presença confirmada, SFU, tela) derivado dos refs vivos — ver
  // room-client/call-connection-state.ts. Só avisa o workspace quando algo que a UI mostra mudou.
  function publishCallConnectionState(status = aggregateCallStatus([...voiceMeshPeersRef.current.values()].map((peer) => ({ connection: peer.connectionState, ice: peer.iceConnectionState })), signalingPhaseRef.current)) {
    const next = deriveCallConnectionState({
      inVoice: Boolean(voiceSignalConnectionRef.current),
      signaling: signalingPhaseRef.current,
      callStatus: status,
      offlineRetrying: offlineRetryingRef.current,
      everConfirmed: everConfirmedRef.current,
      nextRetryAt: nextReconnectAtRef.current,
      sessionFlapping: sessionFlappingUntilRef.current !== null && Date.now() < sessionFlappingUntilRef.current,
      presenceConfirmed: presenceConfirmedRef.current,
      sfu: { phase: sfuSessionRef.current ? sfuPhaseRef.current : null, recovering: sfuRecoveryControllerRef.current.isRecovering },
      screen: {
        sharing: screenSharingRef.current,
        sfuAvailable: !sfuUnavailableRef.current,
        peers: voiceMeshPeersRef.current.size,
        starting: screenTransportStartingRef.current,
        viaSfu: Boolean(screenSfuPublicationRef.current),
        viaMesh: [...screenMeshSendersRef.current.values()].some((senders) => Boolean(senders.video)),
        meshIsBridge: screenMeshBridgeRef.current,
        recovering: screenRecoveringRef.current,
        error: screenErrorRef.current,
      },
    });
    observeConnectionEpisode();
    if (sameCallConnectionState(callConnectionRef.current, next)) return;
    callConnectionRef.current = next;
    onCallConnectionStateChangeRef.current?.(next);
  }

  function clearPeerStatusSettleTimer(targetSessionId: string) {
    const timer = peerStatusSettleTimersRef.current.get(targetSessionId);
    if (timer === undefined) return;
    window.clearTimeout(timer);
    peerStatusSettleTimersRef.current.delete(targetSessionId);
  }

  // Só adia a atualização quando o par está PIORANDO (`troubled`) — uma
  // melhora (voltou a "connected") é refletida na hora, sem folga, para não
  // atrasar a boa notícia. Ver PEER_STATUS_SETTLE_MS.
  function scheduleUpdatePeerStatus(targetSessionId: string, troubled: boolean) {
    if (!troubled) { clearPeerStatusSettleTimer(targetSessionId); updatePeerStatus(); return; }
    if (peerStatusSettleTimersRef.current.has(targetSessionId)) return; // já tem uma folga em andamento — não reinicia a contagem
    const timer = window.setTimeout(() => {
      peerStatusSettleTimersRef.current.delete(targetSessionId);
      updatePeerStatus();
    }, PEER_STATUS_SETTLE_MS);
    peerStatusSettleTimersRef.current.set(targetSessionId, timer);
  }

  function removeVoicePeer(sessionId: string, options?: { preserveIceRestartState?: boolean }) {
    setMinimizedScreenSessions((current) => withSourceMinimized(current, sessionId, false));
    // saiu da contagem de quem assiste; sem som de "parou de assistir" (pode ser só o par sendo recriado)
    if (screenWatchersRef.current[sessionId]) {
      const mine = screenStreamRef.current?.id;
      if (mine && screenWatchersRef.current[sessionId].streams.includes(mine)) viewerDroppedAtRef.current.set(sessionId, Date.now());
      commitScreenWatchers(dropWatcherSession(screenWatchersRef.current, sessionId));
    }
    const restartTimer = iceRestartTimersRef.current.get(sessionId);
    if (restartTimer !== undefined) window.clearTimeout(restartTimer);
    iceRestartTimersRef.current.delete(sessionId);
    // preserveIceRestartState: quando quem está chamando é o próprio watchdog
    // de conectividade recriando o RTCPeerConnection do MESMO participante (não
    // uma saída de verdade), zerar o contador de tentativas aqui apagava o
    // histórico de tentativas de ICE restart — a escalada para relay forçado
    // (shouldForceRelay/ICE_RELAY_FALLBACK_ATTEMPTS) nunca era alcançada numa
    // rota ruim, porque o watchdog recriava o par antes do contador acumular
    // tentativas suficientes, resetando para zero a cada vez. Ver armConnectivityWatchdog.
    if (!options?.preserveIceRestartState) {
      iceRestartAttemptsRef.current.delete(sessionId);
      iceStableSinceRef.current.delete(sessionId);
    }
    makingOfferRef.current.delete(sessionId);
    ignoreOfferRef.current.delete(sessionId);
    isSettingRemoteAnswerPendingRef.current.delete(sessionId);
    pendingRenegotiationRef.current.delete(sessionId);
    clearConnectivityWatchdog(sessionId);
    clearOfferResend(sessionId);
    clearPeerStatusSettleTimer(sessionId);
    voiceMeshChannelsRef.current.get(sessionId)?.close();
    voiceMeshChannelsRef.current.delete(sessionId);
    voiceMeshPeersRef.current.get(sessionId)?.close();
    voiceMeshPeersRef.current.delete(sessionId);
    const audio = voiceMeshAudiosRef.current.get(sessionId);
    if (audio) { audio.pause(); audio.srcObject = null; }
    voiceMeshAudiosRef.current.delete(sessionId);
    detachSpeakingProbe(sessionId);
    for (const key of remoteTrackStreamsRef.current.keys()) {
      if (!key.startsWith(`${sessionId}:`)) continue;
      remoteTrackStreamsRef.current.delete(key);
      const timer = pendingRemoteAudioTimersRef.current.get(key);
      if (timer !== undefined) window.clearTimeout(timer);
      pendingRemoteAudioTimersRef.current.delete(key);
    }
    voiceMeshMicSendersRef.current.delete(sessionId);
    screenMeshSendersRef.current.delete(sessionId);
    screenMeshBridgeSessionsRef.current.delete(sessionId);
    cameraMeshSendersRef.current.delete(sessionId);
    const removedSelection = selectedViewRef.current.startsWith(`${sessionId}:`);
    // Um par que cai (ou fecha a aba) nunca manda media_state:false — sem isso
    // a faixa remota some da malha mas fica sem stop() explícito, e a matriz
    // pode reter o último quadro enquanto o navegador não libera a track.
    for (const item of remoteBroadcastsRef.current) if (item.sessionId === sessionId) discardRemoteBroadcastResources(item);
    if (announcementsRef.current.removeSession(sessionId).length) commitAnnouncedScreens();
    const remainingBroadcasts = remoteBroadcastsRef.current.filter((item) => item.sessionId !== sessionId);
    commitRemoteBroadcasts(remainingBroadcasts);
    pendingIceRef.current.delete(sessionId);
    setSyncReady((current) => { if (!(sessionId in current)) return current; const next = { ...current }; delete next[sessionId]; return next; });
    if (removedSelection) selectFallbackSource();
    else if (remoteScreenOwnerRef.current === sessionId) clearRemoteScreen();
  }

  // Cancela uma recuperação de SFU em andamento E libera qualquer chamador
  // que estivesse esperando `sfuSessionPromiseRef` por ela — sem isso, a
  // promise criada em beginSfuRecovery ficava travada para sempre (nunca
  // resolvia, porque cancelar no meio nunca chama onRecovered/onExhausted).
  function cancelSfuRecovery() {
    sfuRecoveryControllerRef.current.cancel();
    sfuRecoverySettleRef.current?.(null);
    sfuRecoverySettleRef.current = null;
  }

  function closeVoiceMesh(options?: { keepSignalIntents?: boolean }) {
    // Cancela qualquer autorrecuperação de SFU em andamento antes de mexer em
    // sfuSessionRef — sem isso, uma tentativa que estava no meio de criar uma
    // sessão nova poderia terminar depois e reatribuir sfuSessionRef mesmo
    // já tendo saído da sala de voz.
    cancelSfuRecovery();
    clearScreenPublishRetry();
    // Isolamento por sessão/epoch de conexão: uma intenção enfileirada para a
    // sala/sessão anterior nunca pode vazar e ser reenviada depois que a
    // malha foi derrubada (troca de sala, saída). Numa troca de sessionId
    // DENTRO da mesma sala (signal_ready sem retomada) quem chama mantém a fila
    // e descarta só o anúncio de tela, que apontava para a publicação morta.
    if (!options?.keepSignalIntents) clearPendingSignalIntents();
    // A publicação SFU anunciada morre junto com a sessão SFU fechada abaixo.
    screenSignalStateRef.current = null;
    screenMeshBridgeRef.current = false;
    screenMeshBridgeSessionsRef.current.clear();
    clearScreenBridgeRetire();
    clearSfuReturns();
    sfuAnnouncedRef.current.clear();
    // A sessão SFU fecha abaixo: qualquer publicação da tela em voo ficou obsoleta.
    bumpScreenPublishEpoch();
    screenTransportStartingRef.current = false;
    screenRecoveringRef.current = false;
    screenRecoveryStartedAtRef.current = null;
    outboundStallRef.current = null;
    republishRequestedAtRef.current.clear();
    for (const sessionId of [...voiceMeshPeersRef.current.keys()]) removeVoicePeer(sessionId);
    iceRestartTimersRef.current.forEach((timer) => window.clearTimeout(timer));
    iceRestartTimersRef.current.clear();
    iceRestartAttemptsRef.current.clear();
    voiceMeshPeersRef.current.clear();
    voiceMeshChannelsRef.current.clear();
    voicePeerInfoBySessionRef.current.clear();
    announcementsRef.current.clear();
    endedStreamAnsweredAtRef.current.clear();
    commitAnnouncedScreens();
    stoppedBroadcastsRef.current.clear();
    // A sessão SFU fecha abaixo: a webcam que ia por ela volta para a malha (createVoiceMeshPeer a adiciona aos pares novos).
    cameraSfuPublicationRef.current = null;
    if (e2eeRotationTimerRef.current !== null) { window.clearTimeout(e2eeRotationTimerRef.current); e2eeRotationTimerRef.current = null; }
    e2eeKeysRef.current?.reset();
    sfuBroadcastE2eeRef.current.clear();
    const sfu = sfuSessionRef.current;
    const publication = screenSfuPublicationRef.current;
    sfuSessionRef.current = null;
    sfuSessionPromiseRef.current = null;
    screenSfuPublicationRef.current = null;
    sfuPhaseRef.current = null;
    if (sfu) {
      if (publication) void sfu.unpublish(publication).finally(() => sfu.close());
      else sfu.close();
    }
    sfuRemoteTracksRef.current.clear();
    sfuPendingBroadcastsRef.current.clear();
    remoteBroadcastsRef.current = [];
    setRemoteBroadcasts([]);
    setReceivingScreen(false);
    selectedViewRef.current = "";
    setSelectedBroadcastId("");
    clearRemoteScreen();
    // updatePeerStatus() (aggregateCallStatus) já trata peers=[] + signaling
    // "failed" como "failed" (preserva o botão "Tentar novamente") e
    // peers=[] + "idle" como "offline" — uma única fonte de verdade, nunca um
    // set direto aqui.
    updatePeerStatus();
  }

  function commitScreenWatchers(next: ScreenWatchers) {
    if (next === screenWatchersRef.current) return;
    screenWatchersRef.current = next;
    setScreenWatchers(next);
  }

  // `watch_state` de um par: atualiza a plateia e, se for a MINHA tela, toca entrou/saiu (ui-sounds.ts).
  function applyRemoteWatchState(sessionId: string, userId: string, streams: string[]) {
    const before = screenWatchersRef.current;
    const after = applyWatchState(before, sessionId, userId, streams);
    if (after === before) return;
    const mine = screenSharingRef.current ? screenStreamRef.current?.id : undefined;
    if (mine) {
      const { joined, left } = viewerChanges(before, after, mine);
      const now = Date.now();
      if (joined.some((joinedSession) => shouldAnnounceViewer(viewerDroppedAtRef.current.get(joinedSession), now))) playUiSound("viewer-join");
      else if (left.length) playUiSound("viewer-leave");
      for (const joinedSession of joined) viewerDroppedAtRef.current.delete(joinedSession);
    }
    commitScreenWatchers(after);
  }

  function broadcastWire(message: WireMessage) {
    const raw = JSON.stringify(message);
    let sent = 0;
    voiceMeshChannelsRef.current.forEach((dataChannel) => {
      if (dataChannel.readyState === "open") { dataChannel.send(raw); sent += 1; }
    });
    return sent;
  }

  // Recalcula a presença atual a partir dos refs ao vivo — usada tanto para
  // enviar quanto para reconstruir a intenção "presence" na fila (ver
  // pendingSignalIntentsRef). O nível de fala em si é só um indicador rápido
  // e perecível: reenviar 0 num reenvio tardio é inofensivo (o próximo tick
  // do medidor de nível corrige em menos de 100ms).
  function buildPresenceIntent(): object {
    return { type: "presence_update", level: 0, muted: micMutedRef.current, outputMuted: outputMutedRef.current, ...localMediaPresence() };
  }

  // A malha P2P entrega o nível de fala quase instantaneamente e não depende
  // do WebSocket de sinalização; manter o envio pelo WebSocket também cobre
  // pares cujo canal de dados ainda não abriu (handshake em andamento).
  function broadcastVoiceActivity(level: number, muted: boolean, outputMuted: boolean) {
    broadcastWire({ type: "voice_activity", level, muted, outputMuted });
    // screenSharing/syncSession vão só pro backend (signal-ready/presence), nunca pela
    // malha P2P: servem só pra quem NÃO está na chamada ver o indicador na sidebar.
    sendSignal({ type: "presence_update", level, muted, outputMuted, ...localMediaPresence() }, "presence", buildPresenceIntent);
  }

  // Reconstrói o anúncio de tela via SFU a partir do estado ao vivo — usado
  // tanto pelo envio normal quanto pelo reenvio depois de reconectar. Se não
  // estamos mais compartilhando (ou a tela é só malha, sem SFU), não há nada
  // para reconciliar pelo WebSocket: devolve null e a fila simplesmente
  // descarta a intenção em vez de reabrir um "active:true" que já não é verdade.
  function buildScreenMediaIntent(): object | null {
    const state = screenSignalStateRef.current;
    if (!state) return null;
    if (!state.active) return { type: "media_stop", kind: "screen", streamId: state.streamId };
    return { type: "sfu_media_state", kind: "screen", active: true, streamId: state.streamId, sfuSessionId: state.publication.sessionId, sfuTracks: state.publication.tracks, e2ee: state.publication.e2ee === true };
  }

  // A presença com a mídia (tela, sessão sincronizada) sai na hora da mudança, sem depender do medidor do microfone (sem
  // microfone ele nem roda): quem assiste, a sidebar e o backend usam esses bits para o selo "Ao vivo".
  function sendMediaPresence() { if (localSessionIdRef.current) sendSignal(buildPresenceIntent(), "presence", buildPresenceIntent); }

  function localScreenTrackState(): ScreenTrackState {
    const state = screenStreamRef.current?.getVideoTracks()[0]?.readyState;
    return state === "live" || state === "ended" ? state : null;
  }

  // Verdade local única (media-presence.ts): transmitindo = intenção ligada E faixa de vídeo viva.
  function localMediaPresence() {
    return mediaPresence({ sharing: screenSharingRef.current, videoTrack: localScreenTrackState(), syncSession: syncSessionRef.current });
  }

  // `ended` da faixa da tela: ligado logo ao guardar o stream, antes de qualquer await da publicação.
  function watchScreenTrackEnd(stream: MediaStream) {
    stream.getVideoTracks()[0]?.addEventListener("ended", () => { if (screenSharingRef.current && screenStreamRef.current === stream) void stopSharing(); });
  }

  // Depois do await da publicação: a captura já foi parada (por `ended`, botão ou vigia) ou a faixa morreu sem o evento.
  function screenTrackEndedDuringPublish(stream: MediaStream) {
    if (screenStreamRef.current !== stream) return true;
    if (screenLivenessAction({ sharing: screenSharingRef.current, videoTrack: localScreenTrackState() }) !== "parar") return false;
    console.warn("Concord: a faixa da tela acabou durante a publicação; encerrando a transmissão");
    void stopSharing();
    return true;
  }

  function sendSfuMediaState(active: boolean, streamId: string, publication?: SfuPublication) {
    if (active && publication) screenSignalStateRef.current = { active: true, streamId, publication };
    else if (!active) screenSignalStateRef.current = { active: false, streamId };
    const message = buildScreenMediaIntent();
    return message ? sendSignal(message, "screen_media", buildScreenMediaIntent) : false;
  }

  function buildCameraMediaIntent(): object | null {
    const state = cameraSignalStateRef.current;
    return state ? { type: "media_stop", kind: "camera", streamId: state.streamId } : null;
  }

  // Plano de controle confiável pelo WebSocket para início/fim da sessão
  // sincronizada — complementa o datachannel (que continua sendo o caminho
  // rápido para a posição a cada heartbeat). O backend cacheia isto por sala
  // e replica em signal_ready, então quem entra depois ou está retomando a
  // sinalização não precisa esperar a malha WebRTC terminar de se formar
  // para saber que já existe um filme rolando.
  function announceSyncStateOverSignaling(active: boolean, session?: SyncSession, positionSeconds = 0, paused = true) {
    if (!session) return; // nunca deveria acontecer — todo chamador passa a sessão sendo (des)ativada
    if (syncEpochRef.current !== session.id) { syncEpochRef.current = session.id; syncRevisionRef.current = 0; }
    syncRevisionRef.current += 1;
    const revision = syncRevisionRef.current;
    const epoch = session.id;
    // Recalcula posição/pause relendo o player na hora de mandar — nunca um
    // valor congelado do instante da chamada, sobretudo importante num
    // reenvio depois de reconectar (ver pendingSignalIntentsRef).
    const rebuild = (): object | null => {
      if (!active) return { type: "sync_state", active: false, epoch, revision };
      if (syncSessionRef.current?.id !== epoch) return null; // a sessão já trocou de novo — o anúncio mais recente (epoch novo) prevalece
      if (session.kind === "youtube") {
        const player = youtubePlayerRef.current;
        return { type: "sync_state", active: true, epoch, revision, id: session.id, mediaUrl: session.mediaUrl, mediaTitle: session.mediaTitle, kind: session.kind, positionSeconds: player?.getCurrentTime() ?? positionSeconds, paused: player ? player.getPlayerState() !== 1 : paused };
      }
      const player = videoRef.current;
      return { type: "sync_state", active: true, epoch, revision, id: session.id, mediaUrl: session.mediaUrl, mediaTitle: session.mediaTitle, kind: session.kind, positionSeconds: player?.currentTime ?? positionSeconds, paused: player?.paused ?? paused };
    };
    const message = rebuild();
    if (message) sendSignal(message, "sync_state", rebuild);
  }

  function e2eeKeys() {
    const store = e2eeKeysRef.current ??= new E2eeKeyStore();
    store.onMissingKey = requestE2eeKey;
    return store;
  }

  // Toda sessão do SFU desta chamada nasce com o TURN da malha e com as chaves de E2EE (ADR 0003/0004).
  function createSfuSession(roomId: string) {
    return CloudflareSfuSession.create(roomId, sfuIceServers(rtcConfigRef.current), e2eeKeys());
  }

  // As minhas chaves para um participante, pelo datachannel (DTLS entre navegadores: nem o backend nem a
  // Cloudflare leem). Vai a cada canal que abre, mesmo sem transmissão: quando ela começar, já está lá.
  function sendE2eeKeys(dataChannel: RTCDataChannel) {
    if (dataChannel.readyState !== "open") return;
    for (const key of e2eeKeys().localKeys()) dataChannel.send(JSON.stringify(encodeKeyMessage(key) satisfies WireMessage));
  }

  function requestE2eeKey(senderSessionId: string) {
    const dataChannel = voiceMeshChannelsRef.current.get(senderSessionId);
    console.warn("Concord: faltou a chave de cifragem de", senderSessionId, dataChannel?.readyState === "open" ? "pedindo" : "canal fechado");
    if (dataChannel?.readyState === "open") dataChannel.send(JSON.stringify({ type: "e2ee_key_request" } satisfies WireMessage));
  }

  // Chave só vale pelo datachannel (o WebSocket nunca entrega e2ee_key: o backend não conhece o tipo).
  // Devolve true quando a mensagem era de E2EE.
  function handleE2eeWire(raw: string, senderSessionId: string): boolean {
    if (!raw.includes('"e2ee_key')) return false;
    let data: unknown;
    try { data = JSON.parse(raw); } catch { return false; }
    const type = (data as { type?: unknown } | null)?.type;
    if (type === "e2ee_key_request") {
      const dataChannel = voiceMeshChannelsRef.current.get(senderSessionId);
      if (dataChannel) sendE2eeKeys(dataChannel);
      return true;
    }
    if (type !== "e2ee_key") return false;
    const key = parseKeyMessage(data);
    if (key) { e2eeKeys().setRemote(senderSessionId, key); console.debug("Concord: chave de cifragem recebida de", senderSessionId, `id ${key.keyId}`); }
    else console.warn("Concord: chave de criptografia inválida recebida de", senderSessionId);
    return true;
  }

  // Alguém saiu da chamada: chave nova para quem ficou, e só passa a cifrar com ela depois de
  // E2EE_ROTATION_DELAY_MS (tempo de chegar a todos). Quem saiu não decifra o que vem depois.
  function rotateE2eeKey(whoLeft: string) {
    const next = e2eeKeys().beginRotation();
    console.warn(`Concord: trocando a chave de cifragem (saiu: ${whoLeft})`, `id ${next.keyId}`);
    const message = JSON.stringify(encodeKeyMessage(next) satisfies WireMessage);
    voiceMeshChannelsRef.current.forEach((dataChannel) => { if (dataChannel.readyState === "open") dataChannel.send(message); });
    if (e2eeRotationTimerRef.current !== null) window.clearTimeout(e2eeRotationTimerRef.current);
    e2eeRotationTimerRef.current = window.setTimeout(() => {
      e2eeRotationTimerRef.current = null;
      e2eeKeysRef.current?.commitRotation(next.keyId);
    }, E2EE_ROTATION_DELAY_MS);
  }

  async function ensureSfuSession() {
    if (sfuSessionRef.current) return sfuSessionRef.current;
    if (sfuSessionPromiseRef.current) return sfuSessionPromiseRef.current;
    if (sfuUnavailableRef.current || !activeVoiceChannelId) return null;
    const pending = createSfuSession(activeVoiceChannelId)
      .then((session) => {
        if (!session) sfuUnavailableRef.current = true;
        else {
          sfuSessionRef.current = session;
          sfuPhaseRef.current = session.connectionPhase;
          wireSfuRecovery(session);
        }
        return session;
      })
      .catch(() => null)
      .finally(() => { if (sfuSessionPromiseRef.current === pending) sfuSessionPromiseRef.current = null; });
    sfuSessionPromiseRef.current = pending;
    return pending;
  }

  // Autorrecuperação do transporte SFU (voz/webcam continuam na malha e não
  // são afetadas por nada aqui — isso é só a tela via Cloudflare Realtime).
  // Uma única recuperação por vez, controlada por época (epoch) em vez de
  // comparar identidade de sessão a cada tentativa — ver
  // app/room-client/sfu-recovery-controller.ts e o comentário lá sobre o bug
  // corrigido (tentativas 2/3 nunca rodavam e uma sessão parcial ficava
  // aberta). A captura local (tela) nunca é interrompida durante a recuperação.
  function wireSfuRecovery(session: CloudflareSfuSession) {
    session.onStateChange((phase) => {
      if (sfuSessionRef.current !== session) return;
      sfuPhaseRef.current = phase;
      publishCallConnectionState();
      if (phase === "failed") beginSfuRecovery(session, "transporte do SFU falhou");
    });
    session.onFreeze((event) => {
      if (sfuSessionRef.current !== session) return;
      console.warn("Concord: track de vídeo do SFU parece congelada", event);
      beginSfuRecovery(session, "imagem recebida congelou");
    });
  }

  // A MINHA tela quer o SFU: está ligada, a captura é esta, e o SFU existe neste deploy.
  function screenWantsSfu(stream: MediaStream | null): stream is MediaStream {
    return Boolean(stream) && screenSharingRef.current && screenStreamRef.current === stream && !sfuUnavailableRef.current;
  }

  // Uma ponte P2P só conta como "entregando" se ao menos um par conectado recebe o vídeo da tela.
  function screenMeshDelivering() {
    return [...screenMeshSendersRef.current.entries()].some(([sessionId, senders]) => Boolean(senders.video) && voiceMeshPeersRef.current.get(sessionId)?.connectionState === "connected");
  }

  function clearScreenPublishRetry() {
    if (screenPublishRetryTimerRef.current !== null) window.clearTimeout(screenPublishRetryTimerRef.current);
    screenPublishRetryTimerRef.current = null;
  }

  function clearScreenBridgeRetire() {
    if (screenBridgeRetireTimerRef.current !== null) window.clearTimeout(screenBridgeRetireTimerRef.current);
    screenBridgeRetireTimerRef.current = null;
  }

  // Época das tentativas de publicar a MINHA tela (A3/M4): toda tentativa nova — publicação
  // inicial, nova tentativa, recuperação de sessão, republicação depois de sessão nova — e
  // toda parada invalidam as anteriores. Quem ficou obsoleto no meio de um await desiste e
  // desfaz o que publicou, em vez de produzir uma segunda publicação concorrente.
  function bumpScreenPublishEpoch() {
    screenPublishEpochRef.current += 1;
    return screenPublishEpochRef.current;
  }

  function screenPublishCurrent(epoch: number, stream: MediaStream, sfu: CloudflareSfuSession, ownedByRecovery = false) {
    return screenPublishStillCurrent({
      attemptEpoch: epoch,
      currentEpoch: screenPublishEpochRef.current,
      sameStream: screenSharingRef.current && screenStreamRef.current === stream,
      sessionStillCurrent: sfuSessionRef.current === sfu,
      sessionRecovering: sfuRecoveryControllerRef.current.isRecovering,
      ownedByRecovery,
    });
  }

  function screenPublishOptions() {
    const encoding = screenEncodingFor(1, 0, screenProfileRef.current, screenTargetFpsRef.current);
    return { maxBitrate: encoding.maxBitrate, maxFramerate: encoding.maxFramerate, degradationPreference: screenDegradationPreference(screenProfileRef.current, desktopGameCaptureActiveRef.current), simulcastLow: simulcastLowLayer(encoding.maxBitrate, encoding.maxFramerate, screenIsMotion()) ?? undefined };
  }

  // Jogo e captura nativa são movimento (reserva do simulcast em metade da resolução); Nitidez é texto (reserva
  // na resolução cheia, com poucos fps) — o mesmo critério de screenDegradationPreference.
  function screenIsMotion() {
    return screenDegradationPreference(screenProfileRef.current, desktopGameCaptureActiveRef.current) === "maintain-framerate";
  }

  // Desistência final explícita: para a tela de verdade e avisa. Nunca deixa a UI dizendo
  // "ao vivo" com ninguém recebendo nada. O selo "Falhou" fica no dock por SCREEN_ERROR_BADGE_MS.
  function failScreen(reason: string, notify = true) {
    screenErrorRef.current = reason;
    if (screenErrorTimerRef.current !== null) window.clearTimeout(screenErrorTimerRef.current);
    screenErrorTimerRef.current = window.setTimeout(() => { screenErrorTimerRef.current = null; screenErrorRef.current = null; publishCallConnectionState(); }, SCREEN_ERROR_BADGE_MS);
    void stopCurrentScreen(true).catch(() => undefined).finally(() => publishCallConnectionState());
    if (notify) setNotice({ kind: "error", title: "Sua transmissão caiu e não voltou.", description: `${reason} Transmita de novo quando a conexão melhorar.` });
  }

  // Sem SFU respondendo e sem ponte P2P entregando por SCREEN_RECOVERY_GIVE_UP_MS: desiste.
  function screenRecoveryExpired() {
    const startedAt = screenRecoveryStartedAtRef.current;
    return startedAt !== null && Date.now() - startedAt >= SCREEN_RECOVERY_GIVE_UP_MS && !screenMeshDelivering();
  }

  // A tela chegou de volta ao SFU (publicação inicial, nova tentativa ou recuperação de sessão).
  function onScreenSfuPublished(stream: MediaStream, publication: SfuPublication) {
    screenSfuPublicationRef.current = publication;
    outboundStallRef.current = null;
    // Mesmo streamId (é o mesmo MediaStream de antes — captura local nunca
    // parou): quem assiste troca de sfuSessionId/sfuTracks sem duplicar nem
    // reabrir o seletor de tela. sfu_media_state (WebSocket) garante que isso
    // chega mesmo que o datachannel P2P também esteja se recompondo.
    sendSfuMediaState(true, stream.id, publication);
    broadcastWire({ type: "media_state", kind: "screen", active: true, streamId: stream.id, displayName: user.displayName, transport: "sfu", sfuSessionId: publication.sessionId, sfuTracks: publication.tracks, e2ee: publication.e2ee === true });
    const wasRecovering = screenRecoveringRef.current;
    screenRecoveringRef.current = false;
    screenRecoveryStartedAtRef.current = null;
    clearScreenPublishRetry();
    retireScreenMeshBridge(stream);
    if (screenTuneTimerRef.current === null) startScreenTuning();
    if (wasRecovering) setNotice("Transmissão de tela recuperada.");
    publishCallConnectionState();
  }

  // Sem SFU neste deploy: a malha deixa de ser ponte e vira o transporte da tela.
  function settleScreenOnMesh(stream: MediaStream) {
    clearScreenPublishRetry();
    clearScreenBridgeRetire();
    screenRecoveringRef.current = false;
    screenRecoveryStartedAtRef.current = null;
    screenMeshBridgeRef.current = false;
    screenMeshBridgeSessionsRef.current.clear(); // os senders da ponte passam a ser o transporte normal
    if (screenSharingRef.current && screenStreamRef.current === stream) void publishScreenToMesh(stream).catch(() => undefined).finally(() => publishCallConnectionState());
  }

  // Ponte P2P: enquanto o SFU não volta, a tela vai direto para cada par da malha. Não
  // é o destino — a republicação continua no SFU e retireScreenMeshBridge desfaz a ponte.
  // Só os senders criados AQUI são marcados como ponte: o fallback por espectador
  // (request_mesh_fallback) e os de uma transmissão nova não são desfeitos na retirada.
  function startScreenMeshBridge(stream: MediaStream) {
    if (!screenWantsSfu(stream) || voiceMeshPeersRef.current.size === 0) return;
    clearScreenBridgeRetire(); // a ponte voltou antes da retirada: cancela a retirada pendente
    const opening = !screenMeshBridgeRef.current;
    screenMeshBridgeRef.current = true;
    screenMeshBridgeStreamIdRef.current = stream.id;
    if (opening) { console.warn("Concord: abrindo a ponte P2P da tela (o SFU não está entregando a minha publicação)"); }
    void publishScreenToMesh(stream, { bridge: true }).catch((error) => console.warn("Concord: falha ao abrir a ponte P2P da tela", error)).finally(() => publishCallConnectionState());
  }

  // De volta ao SFU: mantém a ponte por SCREEN_BRIDGE_HANDOFF_MS (quem assiste troca para as
  // faixas novas sem ficar sem imagem) e só então tira a tela dos pares da ponte — amarrado ao
  // MESMO stream e só aos senders marcados como ponte. O timer vive em ref (FE-03) e é limpo
  // por stopCurrentScreen/closeVoiceMesh.
  function retireScreenMeshBridge(stream: MediaStream) {
    if (!screenMeshBridgeRef.current) return;
    screenMeshBridgeRef.current = false;
    clearScreenBridgeRetire();
    const streamId = stream.id;
    screenBridgeRetireTimerRef.current = window.setTimeout(() => {
      screenBridgeRetireTimerRef.current = null;
      if (!screenSfuPublicationRef.current || screenMeshBridgeRef.current || screenStreamRef.current?.id !== streamId || screenMeshBridgeStreamIdRef.current !== streamId) return;
      const bridged = [...screenMeshBridgeSessionsRef.current];
      screenMeshBridgeSessionsRef.current.clear();
      for (const sessionId of bridged) {
        const senders = screenMeshSendersRef.current.get(sessionId);
        const peer = voiceMeshPeersRef.current.get(sessionId);
        if (senders && peer) {
          if (senders.video) peer.removeTrack(senders.video);
          if (senders.audio) peer.removeTrack(senders.audio);
        }
        screenMeshSendersRef.current.delete(sessionId);
      }
      void Promise.all(bridged.map((sessionId) => renegotiatePeer(sessionId)));
      publishCallConnectionState();
    }, SCREEN_BRIDGE_HANDOFF_MS);
  }

  // Republicação contínua da MINHA tela (A2): tentativas espaçadas (1 s → 30 s, com jitter)
  // sobre uma sessão já resolvida, enquanto a tela estiver ligada, com a ponte P2P aberta.
  // Nunca segura sfuSessionPromiseRef: assinar a transmissão de outra pessoa continua
  // funcionando no meio disso. Sessão realmente morta vira beginSfuRecovery (teto curto).
  function scheduleScreenPublishRetry(stream: MediaStream, attempt: number) {
    clearScreenPublishRetry();
    if (!screenWantsSfu(stream)) return;
    screenRecoveringRef.current = true;
    screenRecoveryStartedAtRef.current ??= Date.now();
    publishCallConnectionState();
    const delay = computeBackoffDelayMs(attempt, SCREEN_RECOVERY_BACKOFF);
    screenPublishRetryTimerRef.current = window.setTimeout(async () => {
      screenPublishRetryTimerRef.current = null;
      const step = screenRepublishStep({ wantsSfu: screenWantsSfu(stream), published: Boolean(screenSfuPublicationRef.current), sessionRecovering: sfuRecoveryControllerRef.current.isRecovering, expired: screenRecoveryExpired() });
      if (step === "stop") return;
      if (step === "fail") { failScreen("O servidor de transmissão não respondeu por minutos."); return; }
      if (step === "wait") { scheduleScreenPublishRetry(stream, attempt); return; }
      startScreenMeshBridge(stream);
      const epoch = bumpScreenPublishEpoch();
      screenTransportStartingRef.current = false;
      const retryLater = () => { if (epoch === screenPublishEpochRef.current && screenWantsSfu(stream) && !screenSfuPublicationRef.current && !sfuRecoveryControllerRef.current.isRecovering) scheduleScreenPublishRetry(stream, attempt + 1); };
      const sfu = await ensureSfuSession();
      if (!sfu) {
        if (epoch !== screenPublishEpochRef.current) return;
        if (sfuUnavailableRef.current) settleScreenOnMesh(stream);
        else retryLater();
        return;
      }
      if (!screenPublishCurrent(epoch, stream, sfu) || screenSfuPublicationRef.current) { retryLater(); return; }
      try {
        const publication = await sfu.publish(stream, screenPublishOptions());
        if (!screenPublishCurrent(epoch, stream, sfu) || screenSfuPublicationRef.current) { void sfu.unpublish(publication).catch(() => undefined); retryLater(); return; }
        onScreenSfuPublished(stream, publication);
      } catch (error) {
        if (epoch !== screenPublishEpochRef.current) return;
        console.warn("Concord: nova tentativa de publicar a tela no SFU falhou", attempt + 1, error);
        if ((sfuProxyFailureOf(error) === "session-invalid" || sfu.connectionPhase === "failed") && sfuSessionRef.current === sfu) beginSfuRecovery(sfu, "sessão SFU inválida");
        else retryLater();
      }
    }, delay);
  }

  // Quem assiste avisou que a minha publicação SFU sumiu do proxy (restart do backend sem
  // Redis, TTL). Se o pedido for sobre outra publicação (a pessoa ainda tinha as faixas
  // antigas), só reanuncia a atual; se for sobre a vigente, recria a sessão e republica.
  function handleSfuRepublishRequest(streamId: string, sfuSessionId: string | null) {
    const stream = screenStreamRef.current;
    const answer = streamRequestAnswer({ streamId, screenStreamId: stream?.id ?? null, screenSharing: screenSharingRef.current, cameraStreamId: cameraStreamRef.current?.id ?? null });
    if (answer === "ended") { answerEndedStream(streamId); return; }
    if (answer !== "screen" || !stream) return;
    const publication = screenSfuPublicationRef.current;
    if (publication && sfuSessionId && publication.sessionId !== sfuSessionId) { sendSfuMediaState(true, stream.id, publication); return; }
    const now = Date.now();
    if (now - republishHandledAtRef.current < SFU_REPUBLISH_REQUEST_COOLDOWN_MS) return;
    republishHandledAtRef.current = now;
    const sfu = sfuSessionRef.current;
    if (sfu) beginSfuRecovery(sfu, "quem assiste não encontrou a transmissão no SFU");
    else if (!sfuRecoveryControllerRef.current.isRecovering && !screenPublishRetryTimerRef.current) scheduleScreenPublishRetry(stream, 0);
  }

  // Quem assiste: "Track remota indisponível" = a publicação de quem transmite sumiu do
  // proxy. Pede a republicação a ele (sfu_republish_request, 1:1 pelo WebSocket), no máximo
  // uma vez por SFU_REPUBLISH_REQUEST_COOLDOWN_MS por transmissão.
  function requestSfuRepublish(senderSessionId: string, streamId: string, sfuSessionId: string | null) {
    const key = `${senderSessionId}:${streamId}`;
    const now = Date.now();
    if (now - (republishRequestedAtRef.current.get(key) ?? -Infinity) < SFU_REPUBLISH_REQUEST_COOLDOWN_MS) return;
    republishRequestedAtRef.current.set(key, now);
    sendSignal({ type: "sfu_republish_request", targetSessionId: senderSessionId, streamId, sfuSessionId });
  }

  // signal_ready sem retomada (sessionId nova): a sessão SFU antiga foi fechada junto com a
  // malha. A tela que continua capturada é republicada de propósito, nunca migra em silêncio.
  // M4: amarrada à sessão de voz que a disparou — um segundo signal_ready sem retomada logo
  // depois deixa esta obsoleta (a época de publicação também invalida a publicação dela).
  async function republishScreenForNewSession(stream: MediaStream, voiceSessionId: string) {
    if (!screenSharingRef.current || screenStreamRef.current !== stream) return;
    try {
      const transport = await publishScreenTransport(stream);
      if (localSessionIdRef.current !== voiceSessionId) return;
      if (transport === "sfu") console.debug("Concord: sessão de voz nova; a tela foi republicada");
    } catch (error) {
      if (localSessionIdRef.current !== voiceSessionId) return;
      console.warn("Concord: falha ao republicar a tela depois de uma sessão nova", error);
      if (screenSharingRef.current && screenStreamRef.current === stream) failScreen("Não foi possível republicar a transmissão depois da reconexão.");
    }
  }

  // Recuperação da SESSÃO SFU — teto curto (3 tentativas do SfuRecoveryController), porque
  // enquanto ela corre sfuSessionPromiseRef segura quem precisa de uma sessão (assinar a
  // transmissão de outra pessoa). Para quem TRANSMITE, cada tentativa republica a tela; se
  // as 3 falharem, abre a ponte P2P e passa a vez para a republicação contínua
  // (scheduleScreenPublishRetry), que tenta por minutos sem segurar a sessão de ninguém.
  // Republicar é a unidade da tentativa; reassinar as transmissões dos outros vem DEPOIS,
  // uma a uma, e a falha de uma assinatura alheia nunca desfaz a republicação.
  function beginSfuRecovery(failedSession: CloudflareSfuSession | null, reason: string) {
    const controller = sfuRecoveryControllerRef.current;
    if (controller.isRecovering || (failedSession && sfuSessionRef.current !== failedSession)) return;
    console.warn("Concord: recuperando a sessão SFU", reason);
    clearScreenPublishRetry();
    // Invalida qualquer tentativa de publicação em voo (A3): daqui em diante só esta recuperação publica.
    const epoch = bumpScreenPublishEpoch();
    screenTransportStartingRef.current = false;

    // Snapshot capturado uma única vez para o episódio inteiro — cada
    // tentativa dentro de `restore` reusa os mesmos valores, nunca relê refs
    // que a tentativa anterior já teria zerado.
    const streamToRepublish = screenSharingRef.current ? screenStreamRef.current : null;
    const publishing = screenWantsSfu(streamToRepublish);
    // Quem e o quê estava sendo assistido, guardado ANTES de fechar a sessão morta: no Firefox fechar a conexão
    // encerra as faixas recebidas (evento "ended"), o que tira a transmissão da grade antes da reassinatura, e ela
    // não voltava nunca — a sessão nova ficava "conectando" sem assinatura nenhuma (log de 2026-11-13).
    const broadcastsToResubscribe = [...sfuRemoteTracksRef.current.entries()].map(([broadcastId, tracks]) => {
      const watched = remoteBroadcastsRef.current.find((item) => item.id === broadcastId);
      return { broadcastId, tracks, watched: watched ? { userId: watched.userId, kind: watched.kind, displayName: watched.displayName } : null };
    });
    // A webcam não espera a recuperação: volta para a malha na hora (quem assiste troca pelo anúncio novo).
    const cameraToMove = cameraSfuPublicationRef.current ? cameraStreamRef.current : null;
    if (cameraToMove) void publishCameraToMesh(cameraToMove).catch((error) => console.warn("Concord: falha ao levar a webcam para a malha", error));
    if (failedSession) {
      sfuSessionRef.current = null;
      sfuPhaseRef.current = null;
    }
    screenSfuPublicationRef.current = null;
    outboundStallRef.current = null;
    if (publishing) {
      screenRecoveringRef.current = true;
      screenRecoveryStartedAtRef.current ??= Date.now();
    }
    // Sem aviso: o selo da transmissão ("Recuperando") e a capa de quem assiste já contam o que está acontecendo.
    publishCallConnectionState();

    // Coordena com ensureSfuSession(): enquanto a recuperação está em
    // andamento, QUALQUER chamador concorrente (ex.: subscribeSfuBroadcast
    // reagindo a um peer_joined que chegou bem no meio da queda) precisa
    // convergir para a MESMA sessão sendo criada aqui, nunca abrir uma
    // segunda. Como a recuperação tem teto curto, essa espera é limitada.
    let resolveRecoveryPromise: (session: CloudflareSfuSession | null) => void = () => undefined;
    const recoveryPromise = new Promise<CloudflareSfuSession | null>((resolve) => { resolveRecoveryPromise = resolve; });
    sfuSessionPromiseRef.current = recoveryPromise;
    const settleRecoveryPromise = (session: CloudflareSfuSession | null) => {
      if (sfuSessionPromiseRef.current === recoveryPromise) sfuSessionPromiseRef.current = null;
      if (sfuRecoverySettleRef.current === settleRecoveryPromise) sfuRecoverySettleRef.current = null;
      resolveRecoveryPromise(session);
    };
    sfuRecoverySettleRef.current = settleRecoveryPromise;
    const stillPublishing = () => publishing && screenWantsSfu(streamToRepublish) && screenPublishEpochRef.current === epoch;

    void controller.begin(
      failedSession,
      {
        closeSession: (session) => { session.close(); if (sfuSessionRef.current === session) { sfuSessionRef.current = null; sfuPhaseRef.current = null; } },
        createSession: async () => {
          if (sfuUnavailableRef.current || !activeVoiceChannelId) return null;
          try {
            const fresh = await createSfuSession(activeVoiceChannelId);
            // Vira a sessão ativa PROVISÓRIA assim que existe — antes de
            // republicar — porque ensureSfuSession() checa
            // `sfuSessionRef.current` primeiro.
            if (fresh) { sfuSessionRef.current = fresh; sfuPhaseRef.current = fresh.connectionPhase; }
            else sfuUnavailableRef.current = true; // o deploy não tem SFU configurado: não adianta insistir
            return fresh;
          } catch { return null; }
        },
        restore: async (session) => {
          if (!stillPublishing() || !streamToRepublish) return;
          const republished = await session.publish(streamToRepublish, screenPublishOptions());
          // Obsoleta no meio do await (parou, outra tentativa assumiu): desfaz em vez de duplicar.
          if (!stillPublishing()) { void session.unpublish(republished).catch(() => undefined); return; }
          screenSfuPublicationRef.current = republished;
        },
      },
      {
        onAttemptFailed: (attempt, error) => {
          console.warn(`Concord: tentativa ${attempt} de recuperação do SFU falhou`, error);
          if (!stillPublishing() || !streamToRepublish) return;
          if (sfuUnavailableRef.current) {
            controller.cancel();
            settleRecoveryPromise(null);
            settleScreenOnMesh(streamToRepublish);
            return;
          }
          if (attempt >= SCREEN_MESH_BRIDGE_AFTER_ATTEMPTS) startScreenMeshBridge(streamToRepublish);
          publishCallConnectionState();
        },
        onRecovered: (session) => {
          sfuSessionRef.current = session;
          sfuPhaseRef.current = session.connectionPhase;
          wireSfuRecovery(session);
          settleRecoveryPromise(session);
          // Sessão SFU nova: quem está na reserva P2P esperando voltar tenta já, sem esperar o próximo intervalo
          // (a reassinatura abaixo só cobre o que já estava assinado no SFU).
          for (const waitingId of [...sfuReturnRef.current.keys()]) attemptSfuReturn(waitingId);
          const republished = screenSfuPublicationRef.current;
          if (stillPublishing() && streamToRepublish && republished) onScreenSfuPublished(streamToRepublish, republished);
          else if (!publishing) setNotice("Transmissão de tela recuperada.");
          // Reassinatura das transmissões alheias, uma a uma e fora da unidade da
          // recuperação: uma falha aqui é tratada por subscribeSfuBroadcast (pedido
          // de republicação, fallback P2P), nunca desfaz a minha republicação.
          for (const { broadcastId, tracks, watched } of broadcastsToResubscribe) {
            const separatorIndex = broadcastId.indexOf(":");
            const senderSessionId = broadcastId.slice(0, separatorIndex);
            const streamId = broadcastId.slice(separatorIndex + 1);
            const peerInfo = voicePeerInfoBySessionRef.current.get(senderSessionId);
            // A transmissão pode ter saído da grade só porque a sessão morta encerrou as faixas (Firefox): vale o que
            // era assistido no começo da queda, desde que a pessoa não tenha parado de assistir nem a pessoa saído.
            const inGrid = remoteBroadcastsRef.current.find((item) => item.id === broadcastId);
            const existing = inGrid ?? (peerInfo ? watched : null);
            if (!existing || stoppedBroadcastsRef.current.has(broadcastId)) continue;
            sfuRemoteTracksRef.current.delete(broadcastId); // força a assinatura nova (as faixas antigas morreram com a sessão)
            void subscribeSfuBroadcast(senderSessionId, existing.userId, streamId, existing.kind, peerInfo?.displayName ?? existing.displayName, tracks);
          }
          publishCallConnectionState();
        },
        onExhausted: () => {
          // As 3 tentativas da SESSÃO acabaram: libera quem esperava uma sessão (a próxima
          // assinatura cria outra) e remove cards de espectador que nunca foram reassinados
          // (a tela anunciada volta para a capa "Assistir transmissão").
          settleRecoveryPromise(null);
          for (const { broadcastId } of broadcastsToResubscribe) {
            if (isWatchableScreen(announcementsRef.current.get(broadcastId))) stopWatchingBroadcast(broadcastId);
            else if (remoteBroadcastsRef.current.some((item) => item.id === broadcastId)) removeRemoteBroadcast(broadcastId);
          }
          if (stillPublishing() && streamToRepublish) {
            // A MINHA tela não desiste aqui: ponte P2P + republicação contínua, sem segurar a sessão de ninguém.
            startScreenMeshBridge(streamToRepublish);
            scheduleScreenPublishRetry(streamToRepublish, 0);
          } else setNotice("A conexão com a transmissão caiu. Clique em Assistir transmissão para tentar de novo.");
          publishCallConnectionState();
        },
      },
    );
  }

  function sameSfuTracks(left: SfuTrackDescriptor[] | undefined, right: SfuTrackDescriptor[]): boolean {
    if (!left || left.length !== right.length) return false;
    const rightKeys = new Set(right.map((track) => `${track.sessionId}:${track.trackName}`));
    return left.every((track) => rightKeys.has(`${track.sessionId}:${track.trackName}`));
  }

  async function subscribeSfuBroadcast(
    senderSessionId: string,
    senderUserId: string,
    streamId: string,
    kind: "screen" | "camera",
    displayName: string,
    tracks: SfuTrackDescriptor[],
    e2ee?: boolean,
    options: { returningFromMesh?: boolean } = {},
  ) {
    const broadcastId = `${senderSessionId}:${streamId}`;
    if (e2ee !== undefined) sfuBroadcastE2eeRef.current.set(broadcastId, e2ee);
    sfuAnnouncedRef.current.set(broadcastId, { senderSessionId, senderUserId, streamId, kind, displayName, tracks, e2ee: sfuBroadcastE2eeRef.current.get(broadcastId) === true });
    const returning = options.returningFromMesh === true;
    if (stoppedBroadcastsRef.current.has(broadcastId)) return;
    // Outra assinatura desta transmissão em andamento: ela decide. Uma volta ao SFU que cai aqui não pode morrer em
    // silêncio (a outra pode falhar) — tenta de novo depois.
    if (sfuPendingBroadcastsRef.current.has(broadcastId)) { if (returning) scheduleSfuReturn(broadcastId); return; }
    // O transmissor pode recuperar a própria sessão SFU sem trocar de
    // streamId (mesmo MediaStream, nova publicação — ver handleSfuRecovery).
    // Isso chega aqui como o MESMO broadcastId de antes: sem essa checagem, o
    // guard de "já existe" abaixo travaria a resscrição para sempre nas
    // tracks antigas, agora mortas.
    const existingBroadcast = remoteBroadcastsRef.current.find((item) => item.id === broadcastId);
    const alreadySubscribedToTheseTracks = existingBroadcast && sameSfuTracks(sfuRemoteTracksRef.current.get(broadcastId), tracks);
    if (alreadySubscribedToTheseTracks) { if (returning) cancelSfuReturn(broadcastId); return; }
    sfuPendingBroadcastsRef.current.add(broadcastId);
    markWatchSubscribe(broadcastId, kind, "opening-session");
    const sfu = await ensureSfuSession();
    if (!sfu) {
      markWatchSubscribe(broadcastId, kind, "no-session");
      sfuPendingBroadcastsRef.current.delete(broadcastId);
      if (returning) { scheduleSfuReturn(broadcastId); return; }
      requestScreenMeshFallback(senderSessionId, streamId);
      console.warn("Concord: sem sessão SFU para assistir; pedindo a tela direto por P2P", broadcastId);
      return;
    }
    try {
      // Já no P2P (volta ao SFU): uma falha aqui não pede P2P de novo, só agenda a próxima tentativa.
      markWatchSubscribe(broadcastId, kind, "subscribing");
      const stream = await subscribeSfuTracksWithRetry(sfu, tracks, () => { if (!returning) requestScreenMeshFallback(senderSessionId, streamId); }, {
        senderSessionId,
        // A webcam é conversa: sem o buffer de 1 s da tela, que é live.
        jitterBufferMs: kind === "camera" ? null : undefined,
        // ADR 0004: sem um "e2ee: false" explícito, exige quadro cifrado (nunca assistir pelo SFU em claro)
        requireEncrypted: requiresEncryption(sfuBroadcastE2eeRef.current.get(broadcastId)),
      });
      markWatchSubscribe(broadcastId, kind, "subscribed");
      if (stoppedBroadcastsRef.current.has(broadcastId)) {
        sfu.forgetSubscription(tracks);
        return;
      }
      const previousTracks = sfuRemoteTracksRef.current.get(broadcastId);
      sfuRemoteTracksRef.current.set(broadcastId, tracks);
      for (const track of stream.getTracks()) track.addEventListener("ended", () => {
        // Parar de assistir solta a faixa de propósito: isso não é o fim da transmissão.
        if (!remoteBroadcastsRef.current.some((item) => item.id === broadcastId && item.stream.getTracks().includes(track))) return;
        if (track.kind === "video") removeRemoteBroadcast(broadcastId);
        else bindRemoteScreenAudio(stream);
      }, { once: true });
      if (existingBroadcast) {
        // Resscrição: substitui as tracks no MESMO objeto MediaStream para o
        // <video>/<audio> já vinculado continuar tocando sem religar
        // srcObject — troca suave, sem "transmissão fantasma" nova na matriz.
        for (const track of [...existingBroadcast.stream.getTracks()]) existingBroadcast.stream.removeTrack(track);
        for (const track of stream.getTracks()) existingBroadcast.stream.addTrack(track);
        if (previousTracks) sfu.forgetSubscription(previousTracks.filter((track) => !sameSfuTracks([track], tracks)));
        bindRemoteScreenAudio(existingBroadcast.stream);
      } else {
        upsertRemoteBroadcast({ id: broadcastId, sessionId: senderSessionId, userId: senderUserId, displayName, kind, stream } satisfies RemoteBroadcast);
      }
      // Estava na reserva P2P (ou o pedido saiu na primeira falha desta mesma assinatura): voltou ao SFU, solta o P2P.
      if (sfuReturnRef.current.has(broadcastId)) {
        cancelSfuReturn(broadcastId);
        console.warn("Concord: a transmissão voltou para o SFU; pedindo para soltar a cópia P2P", broadcastId);
        releaseMeshFallback(senderSessionId, streamId);
      }
    } catch (error) {
      // Uma assinatura que falha (mesmo depois de repetir, ver
      // subscribeSfuTracksWithRetry) não significa que a SESSÃO SFU inteira
      // morreu — fechá-la sempre aqui derrubava TODAS as outras transmissões
      // que este cliente já estava assistindo por ela, mesmo com a mídia
      // delas passando bem, e nunca tentava de novo sozinho (mandava o
      // usuário sair e voltar). Só aciona a autorrecuperação de sessão (a
      // mesma usada por onStateChange/onFreeze — fecha, recria com
      // backoff/até 3 tentativas e restaura publicação + as demais
      // assinaturas) se o transporte já foi declarado "failed" por
      // handleConnectionStateChange (que já dá sua própria janela de graça a
      // um "disconnected" transitório — ver DISCONNECT_GRACE_MS). Reagir aqui
      // a "connecting"/"recovering" seria antecipar essa decisão e recriar a
      // sessão cedo demais. Com o transporte saudável, o problema é desta
      // track/transmissão específica (ex.: o remetente parou antes da
      // assinatura completar) — recriar a sessão inteira não ia resolver.
      console.warn("Concord: falha ao assinar transmissão pelo SFU", broadcastId, error);
      markWatchSubscribe(broadcastId, kind, "failed", error);
      // O fallback por P2P já foi pedido logo na primeira falha (ver
      // onFirstFailure em subscribeSfuTracksWithRetry) — não espera as
      // tentativas restantes esgotarem para o espectador ter imagem.
      // Registro do proxy perdido (restart sem Redis): "track remota
      // indisponível" é a publicação de QUEM TRANSMITE que sumiu — pede a ele
      // para republicar; "sessão inválida" é a MINHA sessão — recria e reassina.
      const failure = sfuProxyFailureOf(error);
      // Assinatura que falhou no meio pode deixar a sessão SFU com a negociação pendurada na Cloudflare (as tentativas
      // seguintes só recebiam "Não foi possível concluir a operação."). Sessão que não serve mais nada é descartada: a
      // próxima tentativa abre uma limpa.
      if (sfuSessionRef.current === sfu && !sfu.activity.watching && !sfu.activity.publishing && failure !== "session-invalid" && sfu.connectionPhase !== "failed") {
        console.warn("Concord: descartando a sessão SFU vazia depois da falha; a próxima tentativa abre outra");
        sfu.close();
        sfuSessionRef.current = null;
        sfuPhaseRef.current = null;
      }
      if (returning) scheduleSfuReturn(broadcastId);
      if (failure === "remote-track-unavailable") {
        requestSfuRepublish(senderSessionId, streamId, tracks[0]?.sessionId ?? null);
        console.warn("Concord: a transmissão sumiu do SFU; pedindo a republicação", broadcastId);
      } else if (sfuSessionRef.current === sfu && (failure === "session-invalid" || sfu.connectionPhase === "failed")) beginSfuRecovery(sfu, failure === "session-invalid" ? "sessão SFU inválida" : "transporte do SFU falhou");
      else if (!returning) console.warn("Concord: o SFU falhou ao assinar a transmissão; pedindo direto por P2P", broadcastId);
    } finally {
      sfuPendingBroadcastsRef.current.delete(broadcastId);
    }
  }

  // Dispara pelo canal de dados que já existe com o transmissor (mesma
  // ligação de voz em malha) — nunca pelo WebSocket da sala, que não
  // identifica o streamId do jeito que o transmissor precisa aqui.
  function requestScreenMeshFallback(senderSessionId: string, streamId: string) {
    const dataChannel = voiceMeshChannelsRef.current.get(senderSessionId);
    console.warn("Concord: pedindo a tela por P2P (sem o SFU)", senderSessionId, dataChannel?.readyState === "open" ? "pedido enviado" : "canal fechado");
    if (dataChannel?.readyState === "open") dataChannel.send(JSON.stringify({ type: "request_mesh_fallback", streamId } satisfies WireMessage));
    scheduleSfuReturn(`${senderSessionId}:${streamId}`);
  }

  // Já assisto pelo SFU: quem transmite pode parar de me mandar a cópia P2P (só solta se a publicação SFU dele está de pé).
  function releaseMeshFallback(senderSessionId: string, streamId: string) {
    const dataChannel = voiceMeshChannelsRef.current.get(senderSessionId);
    if (dataChannel?.readyState === "open") dataChannel.send(JSON.stringify({ type: "release_mesh_fallback", streamId } satisfies WireMessage));
  }

  // Volta ao SFU (sfu-return.ts): enquanto eu assistir esta transmissão pelo P2P, tenta de novo pelo SFU com espera
  // crescente. Desiste sozinha quando a transmissão acaba, deixa de ser anunciada no SFU ou eu paro de assistir.
  function scheduleSfuReturn(broadcastId: string) {
    const current = sfuReturnRef.current.get(broadcastId);
    if (current && current.timer !== null) return;
    const attempt = current?.attempt ?? 0;
    const timer = window.setTimeout(() => attemptSfuReturn(broadcastId), sfuReturnDelayMs(attempt));
    sfuReturnRef.current.set(broadcastId, { attempt, timer });
  }

  function attemptSfuReturn(broadcastId: string) {
    const entry = sfuReturnRef.current.get(broadcastId);
    if (!entry) return;
    if (entry.timer !== null) window.clearTimeout(entry.timer);
    entry.timer = null;
    entry.attempt += 1;
    const announced = sfuAnnouncedRef.current.get(broadcastId);
    const watching = remoteBroadcastsRef.current.some((item) => item.id === broadcastId) || selectedViewRef.current === broadcastId || (announced ? liveWatchWaitsFor(announced.senderUserId) : false);
    if (!announced || !sfuReturnStillWanted({ announced: true, stopped: stoppedBroadcastsRef.current.has(broadcastId), watching, attempt: entry.attempt })) {
      console.warn("Concord: desistindo de voltar a transmissão para o SFU (acabou ou ninguém assiste)", broadcastId);
      sfuReturnRef.current.delete(broadcastId);
      return;
    }
    console.warn("Concord: tentando voltar a transmissão para o SFU", broadcastId, `tentativa ${entry.attempt}`);
    void subscribeSfuBroadcast(announced.senderSessionId, announced.senderUserId, announced.streamId, announced.kind, announced.displayName, announced.tracks, announced.e2ee, { returningFromMesh: true });
  }

  function cancelSfuReturn(broadcastId: string) {
    const entry = sfuReturnRef.current.get(broadcastId);
    if (entry && entry.timer !== null) window.clearTimeout(entry.timer);
    sfuReturnRef.current.delete(broadcastId);
  }

  function clearSfuReturns() { for (const id of [...sfuReturnRef.current.keys()]) cancelSfuReturn(id); }

  // Várias tentativas com backoff antes de tratar a assinatura como
  // definitivamente falha — ver SFU_SUBSCRIBE_MAX_ATTEMPTS. `onFirstFailure`
  // dispara depois da PRIMEIRA tentativa (nunca espera o backoff inteiro
  // esgotar): o espectador não pode ficar ~8s sem imagem só porque ainda
  // restam tentativas no SFU — o pedido de fallback por P2P já sai de
  // imediato, em paralelo, enquanto o SFU continua tentando se recuperar.
  async function subscribeSfuTracksWithRetry(sfu: CloudflareSfuSession, tracks: SfuTrackDescriptor[], onFirstFailure: () => void, options: SfuSubscribeOptions = {}): Promise<MediaStream> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await sfu.subscribe(tracks, options);
      } catch (error) {
        if (attempt === 0) onFirstFailure();
        if (attempt >= SFU_SUBSCRIBE_MAX_ATTEMPTS - 1) throw error;
        // Registro do proxy perdido não melhora repetindo a mesma assinatura: decide já (ver subscribeSfuBroadcast).
        if (sfuProxyFailureOf(error)) throw error;
        console.warn("Concord: tentativa de assinar tracks do SFU falhou, tentando de novo", attempt + 1, error);
        const delay = computeBackoffDelayMs(attempt, { baseMs: SFU_SUBSCRIBE_RETRY_BASE_MS, capMs: SFU_SUBSCRIBE_RETRY_CAP_MS });
        await new Promise<void>((resolve) => window.setTimeout(resolve, delay));
      }
    }
  }

  function handleWireMessage(raw: string, senderSessionId: string) {
    try {
      const data = JSON.parse(raw) as WireMessage;
      if (data.type === "voice_activity") {
        const peer = voicePeerInfoBySessionRef.current.get(senderSessionId);
        if (!peer) return;
        const updated: PeerInfo = { ...peer, level: data.level, muted: data.muted, outputMuted: data.outputMuted, lastSeen: new Date().toISOString() };
        voicePeerInfoBySessionRef.current.set(senderSessionId, updated);
        onVoicePresenceUpsert(voiceMemberFromPeer(updated));
        return;
      }
      if (data.type === "quality_report_request") {
        answerQualityReportRequest(senderSessionId, data);
        return;
      }
      if (data.type === "media_state_request") {
        const screenState = screenSharingRef.current ? currentScreenMediaState() : null;
        const channel = voiceMeshChannelsRef.current.get(senderSessionId);
        if (screenState && channel?.readyState === "open") {
          try { channel.send(JSON.stringify(screenState)); } catch { /* canal morreu entre o pedido e a resposta: quem pediu tenta de novo */ }
        }
        return;
      }
      if (data.type === "watch_state") {
        const streams = normalizeWatchState(data.streams);
        const peer = voicePeerInfoBySessionRef.current.get(senderSessionId);
        if (streams && peer) applyRemoteWatchState(senderSessionId, peer.userId, streams);
        return;
      }
      if (data.type === "screen_source_state") {
        setMinimizedScreenSessions((current) => withSourceMinimized(current, senderSessionId, data.minimized === true));
        return;
      }
      if (data.type === "screen_state") {
        if (!data.active) {
          setMinimizedScreenSessions((current) => withSourceMinimized(current, senderSessionId, false));
          // Fallback legado para clientes que ainda não enviam media_state: só
          // remove telas desse remetente, nunca a sessão ou telas de terceiros.
          removeRemoteBroadcastsByOwner(senderSessionId, "screen");
        }
        else {
          playUiSound("stream-start");
        }
        return;
      }
      if (data.type === "request_mesh_fallback") {
        // Este espectador específico não conseguiu assinar a tela pelo SFU
        // (ver subscribeSfuBroadcast) — a ligação de voz com ele já é P2P
        // (todo participante tem um RTCPeerConnection na malha), então dá
        // pra carregar a tela direto por esse mesmo par, sem depender do SFU
        // de volta. Outros espectadores continuam no SFU normalmente.
        const screen = screenStreamRef.current;
        const peer = voiceMeshPeersRef.current.get(senderSessionId);
        if (screen?.id === data.streamId && peer) {
          console.warn("Concord: um espectador pediu a minha tela por P2P (não conseguiu pelo SFU)", senderSessionId);
          addScreenTracksToMeshPeer(senderSessionId, peer, screen);
          // Pedido explícito deste espectador: não é ponte, a retirada da ponte não o desfaz.
          screenMeshBridgeSessionsRef.current.delete(senderSessionId);
          void renegotiatePeer(senderSessionId);
          startScreenTuning();
        }
        const camera = cameraStreamRef.current;
        if (camera?.id === data.streamId && peer && !cameraMeshSendersRef.current.has(senderSessionId)) {
          addCameraTrackToMeshPeer(senderSessionId, peer, camera);
          void renegotiatePeer(senderSessionId);
        }
        // Pedido de algo que já acabou: avisa (media_stop) em vez de deixar o espectador esperando 24 s.
        if (streamRequestAnswer({ streamId: data.streamId, screenStreamId: screen?.id ?? null, screenSharing: screenSharingRef.current, cameraStreamId: camera?.id ?? null }) === "ended") answerEndedStream(data.streamId);
        return;
      }
      if (data.type === "release_mesh_fallback") {
        // Este espectador voltou a assistir pelo SFU (sfu-return.ts): solta a cópia P2P que ele tinha pedido. Só com a
        // minha publicação SFU de pé e sem ponte aberta; na dúvida, mantém (P2P a mais é desperdício, a menos é tela preta).
        const peer = voiceMeshPeersRef.current.get(senderSessionId);
        if (!peer) return;
        let released = false;
        const screenSenders = screenMeshSendersRef.current.get(senderSessionId);
        if (screenStreamRef.current?.id === data.streamId && screenSenders && screenSfuPublicationRef.current && !screenMeshBridgeRef.current) {
          if (screenSenders.video) peer.removeTrack(screenSenders.video);
          if (screenSenders.audio) peer.removeTrack(screenSenders.audio);
          screenMeshSendersRef.current.delete(senderSessionId);
          screenMeshBridgeSessionsRef.current.delete(senderSessionId);
          released = true;
        }
        const cameraSender = cameraMeshSendersRef.current.get(senderSessionId);
        if (cameraStreamRef.current?.id === data.streamId && cameraSender && cameraSfuPublicationRef.current) {
          peer.removeTrack(cameraSender);
          cameraMeshSendersRef.current.delete(senderSessionId);
          released = true;
        }
        if (released) {
          console.warn("Concord: um espectador voltou ao SFU; soltando a cópia P2P dele", senderSessionId);
          void renegotiatePeer(senderSessionId);
          publishCallConnectionState();
        }
        return;
      }
      if (data.type === "soundboard_play") {
        const peer = voicePeerInfoBySessionRef.current.get(senderSessionId);
        if (!peer || !isSoundboardSoundUrl(data.mp3Url)) return;
        // um par não consegue metralhar sons: no máximo um a cada 750 ms por pessoa
        const now = Date.now();
        if (now - (soundboardLastPlayRef.current.get(peer.userId) ?? 0) < 750) return;
        soundboardLastPlayRef.current.set(peer.userId, now);
        soundboardMixRef.current.onActivity?.(peer.userId, soundboardRingMs(data.durationMs));
        void playRemoteSoundboardSound(data.mp3Url, peer.userId);
        return;
      }
      if (data.type === "playback_state") { void applyPlaybackState(data.paused, false); return; }
      if (data.type === "sync_start") {
        const kind: SyncKind = data.kind === "youtube" ? "youtube" : "video";
        filmesJrQueueRef.current = null;
        setFilmesJrEpisodesOpen(false);
        syncAutoplayRef.current = false;
        const reloadMedia = shouldReloadSyncMedia(syncSessionRef.current?.id, syncMediaRef.current?.url, data.id, data.mediaUrl);
        const nextSession: SyncSession = { id: data.id, conductor: false, mediaUrl: data.mediaUrl, mediaTitle: data.mediaTitle, kind };
        syncSessionRef.current = nextSession;
        setSyncSession(nextSession);
        sendMediaPresence(); // selo "Ao vivo" da sessão sincronizada: sai na hora, sem depender do medidor do microfone
        setSyncPlayerPaused(data.paused);
        setSyncUrl(data.mediaUrl);
        const shouldSelectSync = selectedViewRef.current === "sync";
        if (reloadMedia) {
          setSyncReady({});
          lastSyncRef.current = null;
          if (kind === "youtube") {
            const videoId = extractYouTubeVideoId(data.mediaUrl);
            const previousPlayer = videoRef.current;
            if (previousPlayer) { previousPlayer.pause(); previousPlayer.removeAttribute("src"); previousPlayer.playbackRate = 1; previousPlayer.load(); }
            syncMediaRef.current = { title: data.mediaTitle, url: data.mediaUrl };
            setSyncMedia(syncMediaRef.current);
            setSyncDuration(0);
            if (videoId) void createYoutubePlayer(videoId, false);
          } else {
            loadSyncMedia(data.mediaUrl);
          }
          setNotice(`Sessão sincronizada aberta com "${data.mediaTitle}".`);
        }
        if (shouldSelectSync) selectSyncView();
        fulfillPendingLiveWatch();
        receiveSyncState(data.positionSeconds, data.paused);
        return;
      }
      if (data.type === "media_state") {
        const key = announcementId(senderSessionId, data.streamId);
        if (data.active) {
          stoppedBroadcastsRef.current.delete(key);
          const senderUserId = voicePeerInfoBySessionRef.current.get(senderSessionId)?.userId ?? senderSessionId;
          let replacesSelected = false;
          const sfu = data.transport === "sfu";
          const safeTracks = sfu ? safeSfuTracks(data.sfuSessionId, data.sfuTracks) : [];
          const replaced = announcementsRef.current.announce({ id: key, sessionId: senderSessionId, userId: senderUserId, streamId: data.streamId, kind: data.kind, displayName: data.displayName, transport: sfu && safeTracks.length ? "sfu" : "mesh", tracks: safeTracks, requireEncrypted: requiresEncryption(data.e2ee) });
          for (const previous of replaced) {
            if (selectedViewRef.current === previous.id) replacesSelected = true;
            stoppedBroadcastsRef.current.add(previous.id);
          }
          if (replaced.length || data.kind === "screen") commitAnnouncedScreens();
          const superseded = remoteBroadcastsRef.current.filter((item) => item.id !== key && item.userId === senderUserId && item.kind === data.kind);
          if (superseded.some((item) => item.id === selectedViewRef.current)) replacesSelected = true;
          for (const item of superseded) discardRemoteBroadcastResources(item);
          const remaining = remoteBroadcastsRef.current.filter((item) => !superseded.some((old) => old.id === item.id));
          commitRemoteBroadcasts(remaining);
          if (replacesSelected) { selectedViewRef.current = key; setSelectedBroadcastId(key); }
          if (sfu && data.sfuSessionId && data.sfuTracks?.length) {
            if (!safeTracks.length) return;
            if (data.kind === "screen") {
              // Assina sozinho só quem já assistia essa pessoa (republicação ou nova tela dela) ou pediu para assistir.
              const keepsWatching = superseded.length > 0 || replacesSelected || remoteBroadcastsRef.current.some((item) => item.id === key);
              if (!keepsWatching && !liveWatchWaitsFor(senderUserId)) return;
            }
            void subscribeSfuBroadcast(senderSessionId, senderUserId, data.streamId, data.kind, data.displayName, safeTracks, requiresEncryption(data.e2ee));
            return;
          }
          // A webcam de quem transmitia pelo SFU voltou para a malha (queda da sessão dele): solta a assinatura velha;
          // a faixa nova chega por ontrack no mesmo broadcastId.
          const staleCameraTracks = data.kind === "camera" ? sfuRemoteTracksRef.current.get(key) : undefined;
          if (staleCameraTracks) {
            sfuRemoteTracksRef.current.delete(key);
            void sfuSessionRef.current?.unsubscribe(staleCameraTracks).catch(() => undefined);
          }
          const received = remoteBroadcastsRef.current.find((item) => item.id === key);
          if (received) upsertRemoteBroadcast({ ...received, userId: senderUserId, kind: data.kind, displayName: data.displayName });
          if (data.kind === "screen") playUiSound("stream-start");
        } else {
          removeRemoteBroadcastsByOwner(senderSessionId, data.kind, data.streamId);
        }
        return;
      }
      if (data.type === "sync_state") {
        if (syncSessionRef.current?.id !== data.id) return;
        receiveSyncState(data.positionSeconds, data.paused);
        return;
      }
      if (data.type === "sync_ready") {
        if (syncSessionRef.current?.id !== data.id) return;
        setSyncReady((current) => ({ ...current, [senderSessionId]: data.mediaUrl }));
        return;
      }
      if (data.type === "sync_stop") {
        if (syncSessionRef.current?.id !== data.id) return;
        stopSyncSession(false);
        setNotice("O condutor encerrou a sessão sincronizada.");
        return;
      }
      if (data.type === "vote_request") {
        if (!syncSessionRef.current) return;
        setVote({ id: data.id, yes: 1, no: 0, choice: null, total: Math.max(1, data.total) });
        return;
      }
      if (data.type === "vote_result") {
        resolvedVotesRef.current.add(data.id);
        if (data.approved) void pauseSyncPlaybackFromVote();
        else setNotice("Votação encerrada: a pausa não foi aprovada.");
        setVote((current) => current?.id === data.id ? null : current);
        return;
      }
      if (data.type === "vote") {
        setVote((current) => {
          if (!current || current.id !== data.id || resolvedVotesRef.current.has(data.id)) return current;
          const next = { ...current, [data.choice]: current[data.choice] + 1 };
          const required = Math.floor(next.total / 2) + 1;
          if (next.yes >= required) void finishVote(next.id, true);
          else if (next.no > next.total - required) void finishVote(next.id, false);
          return next;
        });
      }
    } catch { /* ignora controle P2P inválido */ }
  }

  async function finishVote(id: string, approved: boolean) {
    if (resolvedVotesRef.current.has(id)) return;
    resolvedVotesRef.current.add(id);
    broadcastWire({ type: "vote_result", id, approved });
    if (approved) await pauseSyncPlaybackFromVote();
    else setNotice("Votação encerrada: a pausa não foi aprovada.");
    setVote((current) => current?.id === id ? null : current);
  }

  function setPlaybackOutputMuted(muted: boolean) {
    outputMutedRef.current = muted;
    setOutputMutedState(muted);
    applySoundboardMasterGain();
    voiceMeshAudiosRef.current.forEach((audio) => {
      audio.muted = muted;
      if (!muted) void audio.play().catch(() => setAudioPlaybackBlocked(true));
    });
    broadcastVoiceActivity(micMutedRef.current ? 0 : micLevelRef.current, micMutedRef.current, muted);
  }

  function changeScreenVolume(value: number) {
    const next = Math.min(1, Math.max(0, value));
    screenVolumeRef.current = next;
    if (next > 0) previousScreenVolumeRef.current = next;
    setScreenVolume(next);
    localStorage.setItem("dispeak-screen-volume", String(next));
    if (syncSessionRef.current && videoRef.current) {
      videoRef.current.volume = next;
      videoRef.current.muted = next === 0 || selectedViewRef.current !== "sync";
      if (next > 0 && !videoRef.current.muted && syncPlaybackExpected() && videoRef.current.paused)
        void videoRef.current.play().then(() => setAudioPlaybackBlocked(false)).catch(() => setAudioPlaybackBlocked(true));
    }
  }

  function toggleMediaAudio() {
    changeScreenVolume(screenVolumeRef.current > 0 ? 0 : Math.max(0.1, previousScreenVolumeRef.current));
  }

  function requestScreenShareToggle() { if (!isConnectedToVoice) { setNotice("Entre em uma sala de voz antes de transmitir."); return; } if (screenSharingRef.current) void stopSharing(); else { setShareCaptureError(""); setShareModal(true); } }
  function requestCameraToggle() { if (!isConnectedToVoice) { setNotice("Entre em uma sala de voz antes de ligar a webcam."); return; } if (!cameraStarting) void toggleCamera(); }
  function requestSyncSessionToggle() { if (!isCurrentVoiceChannel) { setNotice("Entre nesta sala de voz antes de abrir um filme."); return; } if (syncSessionRef.current) stopSyncSession(); else setSyncModal(true); }
  /* Os modais de transmitir tela e de sessão sincronizada vivem fora do .player-shell
     (o de sessão é portal para o body): em tela cheia ficariam invisíveis por baixo
     dela, então a barra de chamada sai da tela cheia antes de abrir um deles. */
  async function runOutsidePlayerFullscreen(action: () => void) { const fullscreenDocument = document as WebkitFullscreenDocument; if (document.fullscreenElement ?? fullscreenDocument.webkitFullscreenElement) await togglePlayerFullscreen(); action(); }

  /* Palco da chamada: mexer o mouse ou focar mostra cabeçalho e barra; 3 s parado ou o mouse saindo do palco
     esconde (com ou sem transmissão), nunca com foco de teclado dentro dele ou um menu aberto (barra ou "Mais opções"). */
  function callStagePinned() {
    const stage = stageRef.current;
    return playerControlsPinned(stage, stage?.querySelector<HTMLElement>(".call-bar-popover-host") ?? null) || Boolean(stage?.querySelector('.call-stage-header [aria-expanded="true"], .call-more-menu'));
  }
  function revealCallStage() {
    if (stageIdleTimerRef.current !== null) window.clearTimeout(stageIdleTimerRef.current);
    stageIdleTimerRef.current = null;
    setStageIdle(false);
    stageIdleTimerRef.current = window.setTimeout(() => {
      stageIdleTimerRef.current = null;
      if (!callStagePinned()) setStageIdle(true);
    }, CALL_STAGE_IDLE_MS);
  }
  // só mouse: no toque o pointerleave vem logo depois de cada toque e esconderia a barra que acabou de aparecer
  function hideCallStageOnLeave(event: ReactPointerEvent) {
    if (event.pointerType !== "mouse") return;
    if (stageIdleTimerRef.current !== null) window.clearTimeout(stageIdleTimerRef.current);
    stageIdleTimerRef.current = null;
    if (!callStagePinned()) setStageIdle(true);
  }

  /* Tela cheia é sempre de um player só (o ampliado, um quadradinho ou a janela separada) — o palco inteiro com
     cabeçalho, fileira e barra não entra mais em tela cheia. */
  function notifyFullscreenFailure() { setNotice({ kind: "error", title: "O navegador não permitiu abrir o player em tela cheia." }); }

  // "Abrir em outra janela": precisa do clique (window.open), então abre aqui e só depois o portal desenha nela.
  function openStreamPopout(sourceId: string) {
    const existing = popoutWindowsRef.current.get(sourceId);
    if (existing && !existing.closed) { existing.focus(); return; }
    const openIds = openPopoutIds();
    const slot = nextPopoutSlot([...popoutSlotsRef.current].filter(([id]) => openIds.has(id)).map(([, used]) => used));
    let win: Window | null = null;
    try { win = window.open("", popoutWindowName(sourceId), popoutFeatures(window.screen as Screen & PopoutScreen, slot)); } catch { win = null; }
    if (!win) { popoutFallback(sourceId); return; }
    popoutWindowsRef.current.set(sourceId, win);
    popoutSlotsRef.current.set(sourceId, slot);
    setStreamPopouts((current) => [...current.filter((item) => item.id !== sourceId), { id: sourceId, win }]);
  }

  /* A janela não abriu. No app desktop não há pop-up para liberar: o motivo fica no popout-trace.log do app e a
     transmissão vai para o Picture-in-Picture (janela flutuante do próprio vídeo). No navegador, o bloqueador de pop-ups. */
  function popoutFallback(sourceId: string) {
    if (!isConcordDesktop()) { setNotice({ kind: "error", title: "Não foi possível abrir a transmissão em outra janela.", description: "O navegador bloqueou a janela. Permita pop-ups para este site e tente de novo." }); return; }
    console.warn("Concord: a janela separada da transmissão não abriu no app; tentando Picture-in-Picture.");
    const stream = callSources.find((item) => item.id === sourceId)?.stream ?? null;
    const player = popoutPictureInPictureTarget(document.querySelectorAll("video"), stream);
    const failed = () => setNotice({ kind: "error", title: "Não foi possível abrir a transmissão em outra janela.", description: "O app não conseguiu criar a janela. Use a tela cheia do player enquanto isso." });
    if (!player || !document.pictureInPictureEnabled) { failed(); return; }
    player.requestPictureInPicture().catch(failed);
  }

  // Janelas separadas abertas agora (o ref é síncrono; o estado streamPopouts só chega no próximo render).
  function openPopoutIds() { return new Set([...popoutWindowsRef.current].filter(([, win]) => !win.closed).map(([id]) => id)); }

  function closeStreamPopout(sourceId: string, closeWindow = true) {
    const win = popoutWindowsRef.current.get(sourceId);
    popoutWindowsRef.current.delete(sourceId);
    setStreamPopouts((current) => current.some((item) => item.id === sourceId) ? current.filter((item) => item.id !== sourceId) : current);
    if (closeWindow && win && !win.closed) win.close();
  }

  // Miniplayer: a fonte ampliada (ou, na grade, a primeira tela assistida) segue num canto fora da sala de voz.
  function minimizeCallView() {
    if (callViewMinimized) return;
    const sourceId = miniplayerSourceFor({ selected: selectedViewRef.current, syncAvailable: Boolean(syncSessionRef.current), liveSourceIds, gridOpen: callGridOpenRef.current, remoteScreenIds: remoteBroadcastsRef.current.filter((item) => item.kind === "screen").map((item) => item.id), poppedOutIds: openPopoutIds() });
    if (!sourceId || !isConnectedToVoice) { closeBroadcastPanel(); return; }
    setMiniplayerSourceId(sourceId);
    setCallViewMinimized(true);
  }

  function restoreCallView() { setCallViewMinimized(false); setMiniplayerSourceId(""); }

  // Fechar o miniplayer para de assistir (como fechar o palco); a chamada continua.
  function closeMiniplayer() { closeBroadcastPanel(); setCallViewMinimized(false); setMiniplayerSourceId(""); }

  /** Controlador compacto de uma transmissão na grade ou no destaque. */
  function tileController(tile: CallGridTile): TileStreamController | null {
    if (tile.kind !== "stream" || !tile.source.stream) return null;
    const sourceId = tile.source.id;
    return { volume: streamVolumeControl(tile.source), onPopOut: () => openStreamPopout(sourceId), poppedOut: poppedOutIds.has(sourceId), onReturnPopout: () => closeStreamPopout(sourceId), onFullscreenError: notifyFullscreenFailure };
  }

  function changeShareProfile(profile: ScreenQualityProfile) {
    screenProfileRef.current = profile;
    setShareProfile(profile);
    localStorage.setItem("dispeak-screen-profile", profile);
  }

  async function togglePlayerFullscreen() {
    const fullscreenDocument = document as WebkitFullscreenDocument;
    try {
      if (document.fullscreenElement ?? fullscreenDocument.webkitFullscreenElement) {
        if (typeof document.exitFullscreen === "function") await document.exitFullscreen();
        else if (typeof fullscreenDocument.webkitExitFullscreen === "function") await fullscreenDocument.webkitExitFullscreen();
        return;
      }

      const playerShell = playerShellRef.current as WebkitFullscreenElement | null;
      if (!playerShell) {
        setNotice("O player ainda não está pronto para abrir em tela cheia.");
        return;
      }
      if (typeof playerShell.requestFullscreen === "function") {
        await playerShell.requestFullscreen();
        return;
      }
      if (typeof playerShell.webkitRequestFullscreen === "function") {
        await playerShell.webkitRequestFullscreen();
        return;
      }

      const activeVideo = activePlayerElement() as WebkitFullscreenVideo | null;
      if (typeof activeVideo?.webkitEnterFullscreen === "function") {
        activeVideo.webkitEnterFullscreen();
        return;
      }
      setNotice("Este navegador não oferece tela cheia para este player.");
    } catch {
      setNotice("O navegador não permitiu abrir o player em tela cheia.");
    }
  }

  async function togglePictureInPicture() {
    const player = activePlayerElement();
    if (!player || !("pictureInPictureEnabled" in document) || !document.pictureInPictureEnabled || typeof player.requestPictureInPicture !== "function") {
      setNotice("Este navegador não oferece Picture-in-Picture pelo botão do site.");
      return;
    }
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else await player.requestPictureInPicture();
    } catch {
      setNotice("O navegador não permitiu abrir o vídeo em Picture-in-Picture.");
    }
  }

  async function playRemoteAudio() {
    try {
      const plays = [...voiceMeshAudiosRef.current.values()].filter((audio) => audio.srcObject).map((audio) => audio.play());
      for (const audio of screenAudiosRef.current.values()) if (audio.srcObject && !audio.muted) plays.push(audio.play());
      // tela do player tocando pelo <video> dele: o clique em "Ativar áudio" é o gesto que libera o som
      const selectedScreen = remoteBroadcastsRef.current.find((item) => item.id === selectedViewRef.current);
      const streamPlayer = streamVideoRef.current;
      if (streamPlayer && selectedScreen?.kind === "screen" && screenSoundOnPlayer(selectedScreen) && screenAudioVolume(selectedScreen) > 0) {
        streamPlayer.volume = screenAudioVolume(selectedScreen);
        streamPlayer.muted = false;
        plays.push(streamPlayer.play());
      }
      const syncPlayer = syncSessionRef.current ? videoRef.current : null;
      if (syncPlayer) {
        syncPlayer.volume = screenVolumeRef.current;
        syncPlayer.muted = screenVolumeRef.current === 0 || selectedViewRef.current !== "sync";
        if (!syncPlayer.muted && syncPlaybackExpected() && syncPlayer.paused) plays.push(syncPlayer.play());
      }
      await Promise.all(plays);
      setAudioPlaybackBlocked(false);
    } catch {
      setAudioPlaybackBlocked(true);
      setNotice("O navegador bloqueou a voz. Clique novamente em Ativar voz.");
    }
  }

  async function enableMic(deviceId?: string, settings: VoiceSettings = voiceSettings, force = false): Promise<boolean> {
    if (micStreamRef.current?.active && !deviceId && !force) return true;
    let capturedStream: MediaStream | null = null;
    let nextSuppressor: VoiceSuppressorHandle | null = null;
    try {
      const previousStream = micStreamRef.current;
      const previousSuppressor = voiceSuppressorRef.current;
      const processing = micProcessing(settings);
      setVoiceSuppressionMode("loading");
      capturedStream = await navigator.mediaDevices.getUserMedia({
        audio: microphoneConstraints(deviceId, settings),
        video: false,
      });

      let outgoingStream = capturedStream;
      try {
        nextSuppressor = await createVoiceSuppressor(capturedStream, settings);
        outgoingStream = nextSuppressor.outputStream;
        setVoiceSuppressionMode(settings.processingMode === "studio" ? "studio" : nextSuppressor.chain.activeSuppressor());
      } catch {
        // Sem AudioWorklet (ou o gate não montou): a faixa crua, com o filtro do navegador no lugar do worklet escolhido.
        capturedStream.getTracks().forEach((track) => track.stop());
        capturedStream = await navigator.mediaDevices.getUserMedia({
          audio: microphoneConstraints(deviceId, settings, true),
          video: false,
        });
        outgoingStream = capturedStream;
        setVoiceSuppressionMode(micProcessing(settings, true).noiseSuppression ? "browser" : processing.suppressor);
      }

      const newTrack = outgoingStream.getAudioTracks()[0];
      if (!newTrack) throw new Error("O microfone não criou uma faixa de áudio.");
      // Voz = "speech"; Estúdio = "music" (o encoder não trata como fala).
      newTrack.contentHint = processing.contentHint;
      // Disparado pelo navegador quando o dispositivo físico some de verdade
      // (desconectar o headset, driver caindo) — nunca por um stop() nosso
      // (replaceTrack/dispose não disparam "ended"). Sem isso a chamada ficava
      // muda silenciosamente até alguém notar e trocar de microfone na mão.
      newTrack.addEventListener("ended", () => {
        if (micStreamRef.current?.getAudioTracks()[0] !== newTrack) return; // já foi trocado por outro caminho
        setNotice("O microfone foi desconectado. Tentando usar o dispositivo padrão…");
        void enableMic(undefined, voiceSettingsRef.current, true);
      }, { once: true });
      await Promise.all([...voiceMeshMicSendersRef.current.values()].map(async (sender) => { await sender.replaceTrack(newTrack); await tuneMicEncoding(sender); }));
      if (previousSuppressor) disposeVoiceSuppressor(previousSuppressor);
      else previousStream?.getTracks().forEach((track) => track.stop());
      voiceSuppressorRef.current = nextSuppressor;
      micStreamRef.current = outgoingStream;
      appliedVoiceSettingsRef.current = settings;
      // Com grafo Web Audio, a track fica sempre "enabled": o mute já foi
      // aplicado via micMuteGain na criação do suppressor (ver
      // createVoiceSuppressor), com rampa curta e sem renegociar a track.
      // Sem suppressor (fallback nativo), não existe gain pra mutar —
      // track.enabled é a única forma, como antes.
      newTrack.enabled = nextSuppressor ? true : !micMutedRef.current;
      // O medidor do teste mede o microfone cru; o anel mede o que SAI (depois
      // do gate): acende exatamente quando a voz está sendo transmitida.
      startMicrophoneMeter(capturedStream, nextSuppressor?.context);
      attachSpeakingProbe("local", nextSuppressor?.monitorStream ?? outgoingStream);
      // Fallback nunca é silencioso: quem escolheu um supressor em worklet precisa saber
      // que está só com o filtro nativo (sem cadeia própria ou com o worklet que falhou).
      const active = nextSuppressor ? nextSuppressor.chain.activeSuppressor() : micProcessing(settings, true).suppressor;
      setNotice(isWorkletSuppressor(processing.suppressor) && active !== processing.suppressor ? "Não foi possível carregar a supressão de ruído neste navegador. Usando o filtro nativo." : settings.processingMode === "studio" ? "Microfone pronto no modo Estúdio, sem processamento." : active === "off" ? "Microfone pronto, sem supressão de ruído." : `Microfone pronto com supressão ${NOISE_SUPPRESSOR_LABELS[active]}.`);
      return true;
    } catch {
      if (nextSuppressor) disposeVoiceSuppressor(nextSuppressor);
      else capturedStream?.getTracks().forEach((track) => track.stop());
      setVoiceSuppressionMode("off");
      setNotice("Permissão do microfone negada ou dispositivo indisponível.");
      return false;
    }
  }

  // Troca de preferências durante a chamada. Supressor e sensibilidade mudam
  // AO VIVO na cadeia que já está tocando (crossfade de 20 ms, sem reabrir o
  // microfone nem renegociar); modo, eco, AGC ou outro dispositivo reabrem o
  // microfone (as restrições do getUserMedia mudam).
  async function applyVoiceSettings(settings: VoiceSettings, deviceId?: string): Promise<boolean> {
    const handle = voiceSuppressorRef.current;
    const applied = appliedVoiceSettingsRef.current;
    const rawTrack = handle?.rawStream.getAudioTracks()[0];
    const sameDevice = !deviceId || deviceId === rawTrack?.getSettings().deviceId;
    if (!handle || !applied || !rawTrack || !sameDevice || !sameCaptureProcessing(applied, settings)) return enableMic(deviceId, settings, true);
    handle.chain.configureGate(settings);
    const active = await handle.chain.setSuppressor(micProcessing(settings).suppressor);
    await setNativeNoiseSuppression(handle.rawStream, active === "browser");
    if (voiceSuppressorRef.current !== handle) return true;
    appliedVoiceSettingsRef.current = settings;
    setVoiceSuppressionMode(settings.processingMode === "studio" ? "studio" : active);
    return true;
  }

  // Só o "Padrão do navegador" (ou o fallback de um worklet que falhou) liga o
  // noiseSuppression nativo — nunca dois supressores em série.
  async function setNativeNoiseSuppression(stream: MediaStream, enabled: boolean) {
    const track = stream.getAudioTracks()[0];
    if (!track || track.readyState !== "live" || track.getSettings().noiseSuppression === enabled) return;
    try { await track.applyConstraints({ ...track.getConstraints(), noiseSuppression: enabled }); } catch { /* o dispositivo pode não aceitar trocar ao vivo — segue com o que tem */ }
  }

  function activePlayerElement() {
    return selectedViewRef.current === "sync" ? videoRef.current : streamVideoRef.current;
  }

  function syncPlaybackExpected() {
    const session = syncSessionRef.current;
    if (!session) return false;
    if (session.conductor) return !syncPlayerPaused;
    return lastSyncRef.current?.paused === false;
  }

  // nativeFallback = true quando a cadeia própria (Web Audio) não montou:
  // o worklet escolhido é trocado pelo filtro de ruído do navegador. Eco, AGC
  // e o noiseSuppression nativo seguem o modo (micProcessing em voice-settings.ts).
  function microphoneConstraints(deviceId: string | undefined, settings: VoiceSettings, nativeFallback = false): MediaTrackConstraints {
    const processing = micProcessing(settings, nativeFallback);
    return {
      deviceId: deviceId ? { exact: deviceId } : undefined,
      echoCancellation: processing.echoCancellation,
      autoGainControl: processing.autoGainControl,
      noiseSuppression: processing.noiseSuppression,
      channelCount: 1,
      // Captura já a 48 kHz quando o dispositivo deixa (o AudioContext da
      // cadeia é 48 kHz fixo; se o driver só der 44,1 kHz o navegador
      // reamostra uma vez, na entrada — nada roda a 16 kHz no caminho).
      sampleRate: { ideal: 48000 },
      sampleSize: { ideal: 16 },
    };
  }

  // A cadeia em si (supressor → gate de atividade de voz → volume → soft
  // clip) é montada por buildVoiceChain (app/room-client/voice-chain.ts), a
  // MESMA função que o scripts/voice-bench.mjs mede num OfflineAudioContext.
  // Aqui só entram o contexto ao vivo, o mudo e o monitor do teste do microfone.
  async function createVoiceSuppressor(rawStream: MediaStream, settings: VoiceSettings): Promise<VoiceSuppressorHandle> {
    const context = new AudioContext({ sampleRate: 48000 });
    let source: MediaStreamAudioSourceNode | null = null;
    let chain: VoiceChain | null = null;
    let destination: MediaStreamAudioDestinationNode | null = null;
    let monitorDestination: MediaStreamAudioDestinationNode | null = null;
    let micMuteGain: GainNode | null = null;
    try {
      await context.resume();
      source = context.createMediaStreamSource(rawStream);

      destination = context.createMediaStreamDestination();
      // Retorno do teste do microfone: a mesma voz processada, mas antes do mudo,
      // para "Ouvir minha voz" funcionar com o microfone mutado.
      monitorDestination = context.createMediaStreamDestination();
      destination.channelCount = 1;

      // Mutar o microfone é um GainNode (não mais track.enabled no destino
      // final): a rampa de 10 ms não estala e a track não muda de estado. A
      // track em si nunca é desabilitada enquanto este grafo existir; ver setMicrophoneMuted.
      micMuteGain = context.createGain();
      micMuteGain.channelCount = 1;
      micMuteGain.gain.value = micMutedRef.current ? 0 : 1;

      voiceGateLevelRef.current = null;
      chain = await buildVoiceChain(context, source, settings, {
        inputGain: micGainRef.current,
        loadSuppressorWasm,
        loadPackageWorklet,
        isSuppressorBroken: (kind) => brokenNeuralSuppressorsRef.current.has(kind),
        // Worklet que falhou ao montar ou travou na thread de áudio: a cadeia
        // já trocou para o "Padrão do navegador" no MESMO microfone; aqui só
        // liga o filtro nativo e não tenta mais aquele supressor nesta aba.
        onSuppressorError: (kind) => {
          if (brokenNeuralSuppressorsRef.current.has(kind)) return;
          brokenNeuralSuppressorsRef.current.add(kind);
          void setNativeNoiseSuppression(rawStream, true);
          setVoiceSuppressionMode("browser");
          setNotice(`A supressão ${NOISE_SUPPRESSOR_LABELS[kind]} falhou neste dispositivo. Usando o filtro do navegador.`);
        },
        onGateLevel: (level) => { voiceGateLevelRef.current = level; },
        reportGateLevels: false,
      });
      chain.output.connect(micMuteGain).connect(destination);
      chain.output.connect(monitorDestination);
      if (chain.activeSuppressor() === "browser") void setNativeNoiseSuppression(rawStream, true);

      if (!destination.stream.getAudioTracks()[0]) throw new Error("O processamento de voz não criou saída de áudio.");
      return { rawStream, outputStream: destination.stream, monitorStream: monitorDestination.stream, monitorDestination, context, source, destination, micMuteGain, chain };
    } catch (error) {
      source?.disconnect();
      chain?.disconnect();
      micMuteGain?.disconnect();
      destination?.disconnect();
      monitorDestination?.disconnect();
      void context.close();
      throw error;
    }
  }

  function workletUrl(module: { default?: string } | string): string {
    return typeof module === "string" ? module : module.default ?? "";
  }

  // WASM dos supressores do pacote servido pela própria origem (`?url` do
  // Vite, nunca CDN; RNNoise com SIMD quando o navegador suporta). O
  // processador do RNNoise é nosso (voice-rnnoise-worklet.ts). WebAssembly.validate
  // antes de criar o nó: asset devolvido como HTML ou WASM recusado vira
  // exceção aqui e aquele supressor cai para o filtro do navegador, em vez de
  // microfone mudo sem erro.
  async function loadSuppressorWasm(kind: SuppressorWasm): Promise<ArrayBuffer> {
    const suppressors = await import("@sapphi-red/web-noise-suppressor");
    let wasmBinary: ArrayBuffer;
    if (kind === "rnnoise") {
      const [wasmModule, simdModule] = await Promise.all([import("@sapphi-red/web-noise-suppressor/rnnoise.wasm?url"), import("@sapphi-red/web-noise-suppressor/rnnoise_simd.wasm?url")]);
      wasmBinary = await suppressors.loadRnnoise({ url: workletUrl(wasmModule), simdUrl: workletUrl(simdModule) });
    } else if (kind === "speex") wasmBinary = await suppressors.loadSpeex({ url: workletUrl(await import("@sapphi-red/web-noise-suppressor/speex.wasm?url")) });
    else wasmBinary = await suppressors.loadGtcrn({ url: workletUrl(await import("@sapphi-red/web-noise-suppressor/gtcrn.wasm?url")) });
    if (!WebAssembly.validate(wasmBinary)) throw new Error("O supressor de ruído não é suportado neste navegador.");
    return wasmBinary;
  }

  // Processadores do próprio pacote (Gate/Speex/GTCRN), também da própria origem.
  async function loadPackageWorklet(kind: PackageWorklet, context: BaseAudioContext): Promise<void> {
    const worklet = kind === "gate" ? await import("@sapphi-red/web-noise-suppressor/noiseGateWorklet.js?url") : kind === "speex" ? await import("@sapphi-red/web-noise-suppressor/speexWorklet.js?url") : await import("@sapphi-red/web-noise-suppressor/gtcrnWorklet.js?url");
    await context.audioWorklet.addModule(workletUrl(worklet));
  }

  // O gate só manda relatórios de nível (~15/s pela porta do worklet) enquanto o medidor da sensibilidade lê
  // (o workspace chama getVoiceGateLevel a cada 66 ms com ele visível); 1 s sem leitura e ele para de mandar.
  function readVoiceGateLevel(): VoiceGateLevel | null {
    const gate = voiceSuppressorRef.current?.chain.gate;
    if (!gate) return null;
    if (gateReportingRef.current !== gate) { gateReportingRef.current?.setLevelReporting(false); gate.setLevelReporting(true); gateReportingRef.current = gate; voiceGateLevelRef.current = null; }
    if (gateReportTimerRef.current !== null) window.clearTimeout(gateReportTimerRef.current);
    gateReportTimerRef.current = window.setTimeout(() => { gateReportTimerRef.current = null; gateReportingRef.current?.setLevelReporting(false); gateReportingRef.current = null; voiceGateLevelRef.current = null; }, 1000);
    return voiceGateLevelRef.current;
  }

  function disposeVoiceSuppressor(handle = voiceSuppressorRef.current) {
    if (!handle) return;
    handle.source.disconnect();
    // Solta todos os nós da cadeia e o estado dos supressores (destroy no worklet).
    handle.chain.disconnect();
    handle.micMuteGain.disconnect();
    handle.destination.disconnect();
    handle.monitorDestination.disconnect();
    handle.outputStream.getTracks().forEach((track) => track.stop());
    handle.monitorStream.getTracks().forEach((track) => track.stop());
    handle.rawStream.getTracks().forEach((track) => track.stop());
    void handle.context.close();
    if (voiceSuppressorRef.current === handle) voiceSuppressorRef.current = null;
  }

  function startMicrophoneMeter(stream: MediaStream, sharedContext?: AudioContext) {
    stopMicrophoneMeter();
    const audioContext = sharedContext ?? new AudioContext({ sampleRate: 48000 });
    const analyser = audioContext.createAnalyser();
    analyser.fftSize = 512;
    const source = audioContext.createMediaStreamSource(stream);
    source.connect(analyser);
    audioContextRef.current = audioContext;
    meterSourceRef.current = source;
    meterAnalyserRef.current = analyser;
    meterOwnsAudioContextRef.current = !sharedContext;
    if (audioContext.state === "suspended") void audioContext.resume().catch(() => undefined);
    const samples = new Float32Array(analyser.fftSize);
    const update = () => {
      analyser.getFloatTimeDomainData(samples);
      const rms = Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length);
      const decibels = rms > 0 ? 20 * Math.log10(rms) : -100;
      // Converte aproximadamente -58…-18 dBFS para 0…100 (medidor do teste do microfone, sinal cru).
      const level = Math.min(100, Math.max(0, Math.round((decibels + 58) * 2.5)));
      micLevelRef.current = level;
      const timestamp = performance.now();
      if (timestamp - lastActivitySentRef.current > 80) {
        // Quem está fora da chamada vê o anel pelo nível que eu mando (> 8 = falando):
        // ele segue o MESMO detector do anel daqui (o que sai depois do gate).
        const visibleLevel = micMutedRef.current ? 0 : localSpeakingRef.current ? Math.max(9, level) : Math.min(8, level);
        onLocalVoiceActivity(visibleLevel, micMutedRef.current, level);
        broadcastVoiceActivity(visibleLevel, micMutedRef.current, outputMutedRef.current);
        lastActivitySentRef.current = timestamp;
      }
    };
    update();
    meterIntervalRef.current = window.setInterval(update, 80);
  }

  function stopMicrophoneMeter() {
    if (meterIntervalRef.current) clearInterval(meterIntervalRef.current);
    meterIntervalRef.current = null;
    meterSourceRef.current?.disconnect();
    meterAnalyserRef.current?.disconnect();
    meterSourceRef.current = null;
    meterAnalyserRef.current = null;
    if (meterOwnsAudioContextRef.current) void audioContextRef.current?.close();
    meterOwnsAudioContextRef.current = false;
    audioContextRef.current = null;
  }

  // ————— anel de quem está falando (app/voice-activity.ts) —————
  // AnalyserNode (fftSize 512, suavização 0,2) lido a cada 50 ms; RMS no
  // domínio do tempo (contexto suspenso = 0); histerese de 30 ms para acender
  // e 220 ms para apagar. Mutado nunca acende. Para as pessoas remotas, o
  // mesmo RMS alimenta o reforço automático de quem fala baixo.
  function speakingAudioContext() {
    let context = speakingContextRef.current;
    if (!context || context.state === "closed") { context = new AudioContext(); speakingContextRef.current = context; }
    if (context.state === "suspended") void context.resume().catch(() => undefined);
    return context;
  }

  function attachSpeakingProbe(key: string, stream: MediaStream) {
    const track = stream.getAudioTracks()[0];
    const existing = speakingProbesRef.current.get(key);
    if (existing && existing.stream.getAudioTracks()[0] === track) return;
    detachSpeakingProbe(key);
    if (!track) return;
    try {
      const context = speakingAudioContext();
      const source = context.createMediaStreamSource(new MediaStream([track]));
      const analyser = context.createAnalyser();
      analyser.fftSize = SPEAKING_ANALYSER.fftSize;
      analyser.smoothingTimeConstant = SPEAKING_ANALYSER.smoothingTimeConstant;
      source.connect(analyser);
      const userId = key === "local" ? user.id : voicePeerInfoBySessionRef.current.get(key)?.userId ?? "";
      speakingProbesRef.current.set(key, { stream, source, analyser, samples: new Float32Array(analyser.fftSize), state: SPEAKING_IDLE, boost: PLAYBACK_BOOST_IDLE, userId, reported: false });
    } catch { return; /* sem Web Audio: o anel desta fonte fica apagado */ }
    if (speakingTimerRef.current === null) {
      speakingLastTickRef.current = performance.now();
      speakingTimerRef.current = window.setInterval(tickSpeaking, SPEAKING_ANALYSER.pollMs);
    }
  }

  function detachSpeakingProbe(key: string) {
    const probe = speakingProbesRef.current.get(key);
    if (!probe) return;
    probe.source.disconnect();
    probe.analyser.disconnect();
    speakingProbesRef.current.delete(key);
    if (key === "local") localSpeakingRef.current = false;
    if (probe.reported && probe.userId) onSpeakingChangeRef.current?.(probe.userId, false);
    if (playbackBoostRef.current.delete(key)) { const audio = voiceMeshAudiosRef.current.get(key); if (audio) audio.volume = voicePlaybackVolume(key); }
    if (speakingProbesRef.current.size === 0 && speakingTimerRef.current !== null) { window.clearInterval(speakingTimerRef.current); speakingTimerRef.current = null; }
  }

  function detachAllSpeakingProbes() { for (const key of [...speakingProbesRef.current.keys()]) detachSpeakingProbe(key); }

  function tickSpeaking() {
    const now = performance.now();
    // Aba em segundo plano: o navegador espaça o timer; o tempo real decorrido mantém a histerese certa.
    const elapsedMs = Math.min(1000, Math.max(1, now - speakingLastTickRef.current));
    speakingLastTickRef.current = now;
    const threshold = speakingThresholdFor(voiceSettingsRef.current);
    for (const [key, probe] of speakingProbesRef.current) {
      const local = key === "local";
      if (!probe.userId && !local) probe.userId = voicePeerInfoBySessionRef.current.get(key)?.userId ?? "";
      let rms = 0;
      if (probe.analyser.context.state === "running") { probe.analyser.getFloatTimeDomainData(probe.samples); rms = timeDomainRms(probe.samples); }
      probe.state = stepSpeaking(probe.state, rms, threshold, elapsedMs);
      const peer = local ? null : voicePeerInfoBySessionRef.current.get(key);
      const speaking = probe.state.speaking && !(local ? micMutedRef.current : peer?.muted || peer?.outputMuted);
      if (local) localSpeakingRef.current = speaking;
      if (speaking !== probe.reported && probe.userId) { probe.reported = speaking; onSpeakingChangeRef.current?.(probe.userId, speaking); }
      if (local) continue;
      const step = stepPlaybackBoost(probe.boost, { speaking, rms, threshold, elapsedMs });
      probe.boost = step.state;
      if (step.apply === null) continue;
      playbackBoostRef.current.set(key, step.apply);
      const audio = voiceMeshAudiosRef.current.get(key);
      if (audio) audio.volume = voicePlaybackVolume(key);
    }
  }

  function setMicrophoneMuted(muted: boolean) {
    micMutedRef.current = muted;
    const suppressor = voiceSuppressorRef.current;
    if (suppressor) {
      // Gain, não track.enabled: silencia só a contribuição do MIC no
      // destino final — a track continua "enabled" de verdade. Ramp curto
      // (10ms) só pra não estalar na troca, não é um fade perceptível.
      suppressor.micMuteGain.gain.setTargetAtTime(muted ? 0 : 1, suppressor.context.currentTime, 0.01);
    } else {
      // Sem grafo Web Audio (fallback nativo do navegador) não há onde
      // aplicar um gain — track.enabled é a única forma de mutar aqui.
      micStreamRef.current?.getAudioTracks().forEach((track) => { track.enabled = !muted; });
    }
    setMicMuted(muted);
    onLocalVoiceActivity(muted ? 0 : micLevelRef.current, muted);
    broadcastVoiceActivity(muted ? 0 : micLevelRef.current, muted, outputMutedRef.current);
  }

  // ————— sessão sincronizada por URL de mídia —————
  // Cada navegador busca o vídeo diretamente na origem informada. Pelo P2P
  // trafegam somente URL, posição e estado de play/pause, nunca os bytes da mídia.

  function mediaTitle(mediaUrl: string) {
    try {
      const url = new URL(mediaUrl);
      return decodeURIComponent(url.pathname.split("/").filter(Boolean).at(-1) ?? url.hostname).slice(0, 80);
    } catch {
      return "Player compartilhado";
    }
  }

  function loadSyncMedia(rawUrl: string, preferredTitle?: string) {
    const mediaUrl = normalizeMediaUrl(rawUrl);
    if (!mediaUrl) {
      setNotice("Link de mídia inválido. Use um endereço direto http:// ou https://.");
      return null;
    }
    destroyYoutubePlayer();
    const chosen: SyncMedia = { title: preferredTitle?.trim().slice(0, 120) || mediaTitle(mediaUrl), url: mediaUrl };
    syncMediaRef.current = chosen;
    setSyncMedia(chosen);
    setSyncUrl(mediaUrl);
    const player = videoRef.current;
    if (player) {
      player.srcObject = null;
      player.volume = screenVolumeRef.current;
      player.muted = screenVolumeRef.current === 0 || selectedViewRef.current !== "sync";
      syncSourceResolvedAtRef.current = Number.NEGATIVE_INFINITY;
      if (needsSecureSource(mediaUrl, window.location.protocol)) {
        player.removeAttribute("src");
        player.load();
        void loadSecureSyncSource(chosen);
      } else {
        player.src = mediaUrl;
        player.load();
      }
    }
    setSyncDuration(0);
    setSyncPlayerPaused(true);
    setSyncModal(false);
    return chosen;
  }

  // O endereço seguro é temporário e de cada pessoa: vale só neste player. A sala continua compartilhando o link original.
  async function loadSecureSyncSource(media: SyncMedia) {
    syncSourceResolvedAtRef.current = Date.now();
    const resolved = await api<{ url: string }>("/api/media/resolve", { method: "POST", body: JSON.stringify({ url: media.url }) }).catch(() => null);
    const player = videoRef.current;
    if (syncMediaRef.current !== media || !player) return; // trocou de vídeo ou saiu da chamada enquanto buscava
    if (!resolved) { failSyncSource(); return; }
    player.src = resolved.url;
    player.load();
  }

  function failSyncSource() {
    syncMediaRef.current = null;
    setSyncMedia(null);
    setNotice("Esse endereço não pôde ser reproduzido. Use uma URL direta de vídeo compatível com o navegador.");
  }

  function handleSyncError() {
    const media = syncMediaRef.current;
    const player = videoRef.current;
    if (!syncSessionRef.current || !media || !player) return;
    if (!shouldResolveAfterError(syncSourceResolvedAtRef.current, Date.now())) { failSyncSource(); return; }
    // Caiu no meio do filme: quem conduz retoma do mesmo ponto; os outros seguem pelo heartbeat.
    if (syncSessionRef.current.conductor && player.currentTime > 0) {
      catalogResumeSeekRef.current = player.currentTime;
      syncAutoplayRef.current = !player.paused;
    }
    void loadSecureSyncSource(media);
  }

  function startSyncSession(rawUrl: string, preferredTitle?: string) {
    startSyncSessionWithOptions(rawUrl, preferredTitle);
  }

  function startSyncSessionWithOptions(rawUrl: string, preferredTitle?: string, options?: { keepCatalogQueue?: boolean; autoplay?: boolean }) {
    if (!options?.keepCatalogQueue) {
      saveCatalogProgress("switch");
      catalogProgressRef.current = null;
      catalogResumeSeekRef.current = 0;
      setCatalogResumeHint(null);
      filmesJrQueueRef.current = null;
      setFilmesJrEpisodesOpen(false);
    }
    syncAutoplayRef.current = Boolean(options?.autoplay);
    const chosen = loadSyncMedia(rawUrl, preferredTitle);
    if (!chosen) { syncAutoplayRef.current = false; return; }
    const session: SyncSession = { id: crypto.randomUUID(), conductor: true, mediaUrl: chosen.url, mediaTitle: chosen.title, kind: "video" };
    syncSessionRef.current = session;
    setSyncSession(session);
    sendMediaPresence(); // selo "Ao vivo" da sessão sincronizada: sai na hora, sem depender do medidor do microfone
    selectSyncView();
    setSyncReady({});
    const player = videoRef.current;
    broadcastWire({
      type: "sync_start",
      id: session.id,
      mediaUrl: session.mediaUrl,
      mediaTitle: session.mediaTitle,
      positionSeconds: player?.currentTime ?? 0,
      paused: !options?.autoplay,
      kind: "video",
    });
    announceSyncStateOverSignaling(true, session, player?.currentTime ?? 0, !options?.autoplay);
    startSyncHeartbeat();
    setNotice("Player sincronizado aberto. Todos carregarão o mesmo link diretamente.");
  }

  async function selectFilmesJrTitle(title: FilmesJrTitle) {
    setFilmesJrSearching(true);
    setFilmesJrSearchError("");
    try {
      const result = await api<{ title: FilmesJrTitle }>(`/api/filmesjr/titles/${encodeURIComponent(title.id)}`);
      setFilmesJrSelected(result.title);
      setFilmesJrSelectedSeason(result.title.playbacks.find((item) => item.seasonNumber !== null && item.seasonNumber !== undefined)?.seasonNumber ?? null);
      void loadCatalogProgress(result.title);
    } catch (caught) {
      if (title.playbacks.length) {
        setFilmesJrSelected(title);
        setFilmesJrSelectedSeason(title.playbacks.find((item) => item.seasonNumber !== null && item.seasonNumber !== undefined)?.seasonNumber ?? null);
        void loadCatalogProgress(title);
      }
      else setFilmesJrSearchError(caught instanceof Error ? caught.message : "Não foi possível abrir esse título.");
    } finally {
      setFilmesJrSearching(false);
    }
  }

  // Progresso salvo desta sala para o título aberto: escolhe a temporada do episódio a retomar. Sem sala de voz ou com
  // o backend fora, o título abre do começo, como antes (falha em fundo: sem toast).
  async function loadCatalogProgress(title: FilmesJrTitle) {
    setFilmesJrSelectedProgress(null);
    catalogProgressRequestRef.current = title.id;
    const roomId = activeVoiceChannelId;
    if (!roomId) return;
    try {
      const result = await api<{ progress: CatalogProgress | null }>(`/api/filmesjr/rooms/${roomId}/progress/${encodeURIComponent(title.id)}`);
      catalogSavedProgressRef.current.set(`${roomId}:${title.id}`, result.progress);
      if (catalogProgressRequestRef.current !== title.id) return;
      setFilmesJrSelectedProgress(result.progress);
      const plan = result.progress ? catalogResumePlan(normalizeCatalogPlaybacks(title.playbacks), result.progress) : null;
      if (plan && plan.playback.seasonNumber !== null && plan.playback.seasonNumber !== undefined) setFilmesJrSelectedSeason(plan.playback.seasonNumber);
    } catch { /* progresso é conveniência: sem ele o título abre do começo */ }
  }

  // Grava episódio e minuto de quem conduz (só metadado; o vídeo nunca passa pelo backend). Tique a cada 15 s;
  // pausa, troca, fim e saída gravam na hora (shouldSaveCatalogProgress).
  function saveCatalogProgress(reason: CatalogSaveReason) {
    const target = catalogProgressRef.current;
    const player = videoRef.current;
    if (!target || !player || !syncSessionRef.current?.conductor) return;
    const duration = Number.isFinite(player.duration) && player.duration > 0 ? player.duration : null;
    const position = reason === "ended" && duration ? duration : player.currentTime;
    if (target.finished && reason !== "ended") return;
    const now = Date.now();
    if (!shouldSaveCatalogProgress({ lastSavedAt: target.lastSavedAt, now, reason, positionSeconds: position })) return;
    target.lastSavedAt = now;
    if (reason === "ended") target.finished = true;
    const body = catalogProgressBody(target.playback, position, duration);
    const progress: CatalogProgress = { titleId: target.titleId, ...body };
    catalogSavedProgressRef.current.set(`${target.roomId}:${target.titleId}`, progress);
    void api<{ progress: CatalogProgress }>(`/api/filmesjr/rooms/${target.roomId}/progress/${encodeURIComponent(target.titleId)}`, { method: "PUT", body: JSON.stringify(body) })
      .catch(() => undefined); // melhor esforço: o próximo tique grava de novo
  }

  /** `startAt` = segundos a retomar; sem ele, retoma sozinho se for o episódio salvo e ainda não terminado. */
  function startFilmesJrPlayback(title: FilmesJrTitle, playback: FilmesJrPlayback, useBackup = false, startAt?: number) {
    const url = useBackup ? playback.backupUrl : playback.url;
    if (!url) { setNotice("Essa fonte alternativa não está disponível."); return; }
    saveCatalogProgress("switch");
    const ordered = normalizeCatalogPlaybacks(title.playbacks);
    const currentIndex = Math.max(0, ordered.findIndex((item) => sameCatalogPlayback(item, playback)));
    filmesJrQueueRef.current = { title, playbacks: ordered, currentIndex };
    setFilmesJrEpisodesOpen(false);
    setFilmesJrEpisodesSeason(playback.seasonNumber ?? null);
    const roomId = activeVoiceChannelId;
    let resumeAt = startAt ?? 0;
    if (startAt === undefined && roomId) {
      const saved = catalogSavedProgressRef.current.get(`${roomId}:${title.id}`);
      const plan = saved ? catalogResumePlan(ordered, saved) : null;
      if (plan?.resumed && sameCatalogPlayback(plan.playback, ordered[currentIndex])) resumeAt = plan.positionSeconds;
    }
    const suffix = title.isSeries ? ` — ${playback.label}` : "";
    startSyncSessionWithOptions(url, `${title.name}${suffix}`, { keepCatalogQueue: true, autoplay: true });
    catalogProgressRef.current = roomId ? { roomId, titleId: title.id, playback: ordered[currentIndex] ?? playback, lastSavedAt: Date.now(), finished: false } : null;
    catalogResumeSeekRef.current = resumeAt;
    const session = syncSessionRef.current;
    setCatalogResumeHint(resumeAt > 0 && session ? { label: catalogResumeLabel(playback, resumeAt, title.isSeries), sessionId: session.id } : null);
  }

  // "Começar do início" da dica de retomada: volta a 0 para todos e o próximo tique grava.
  function restartCatalogPlayback() {
    catalogResumeSeekRef.current = 0;
    setCatalogResumeHint(null);
    const player = videoRef.current;
    if (!player || !syncSessionRef.current?.conductor) return;
    player.currentTime = 0;
    setSyncPosition(0);
    announceSyncNow();
  }

  function toggleFilmesJrEpisodes() {
    const queue = filmesJrQueueRef.current;
    if (!queue?.title.isSeries) return;
    setFilmesJrEpisodesSeason(queue.playbacks[queue.currentIndex]?.seasonNumber ?? null);
    setFilmesJrEpisodesOpen((open) => !open);
  }

  function playNextFilmesJrEpisode() {
    const queue = filmesJrQueueRef.current;
    if (!queue || !syncSessionRef.current?.conductor) return;
    const next = queue.playbacks[queue.currentIndex + 1];
    if (!next) {
      setNotice("Você chegou ao último episódio disponível.");
      return;
    }
    startFilmesJrPlayback(queue.title, next);
    setNotice(`Próximo episódio: ${next.label}`);
  }

  function handleSyncEnded() {
    saveCatalogProgress("ended");
    playNextFilmesJrEpisode();
  }

  function handleSyncCanPlay() {
    applyPendingSyncState();
    const session = syncSessionRef.current;
    const media = syncMediaRef.current;
    if (session && media) broadcastWire({ type: "sync_ready", id: session.id, mediaUrl: media.url });
    if (!session?.conductor || !syncAutoplayRef.current) return;
    syncAutoplayRef.current = false;
    void videoRef.current?.play().then(() => setAudioPlaybackBlocked(false)).catch(() => {
      setAudioPlaybackBlocked(true);
      setNotice("O navegador bloqueou o início automático. Clique em reproduzir.");
    });
  }

  // Carrega a IFrame Player API oficial do YouTube uma única vez por sessão de
  // navegador (o script fica em cache entre aberturas do player). Nunca extrai
  // ou baixa o vídeo — só controla o player embutido do próprio YouTube.
  function ensureYouTubeApi(): Promise<YouTubeApi> {
    if (window.YT?.Player) return Promise.resolve(window.YT);
    if (youtubeApiPromiseRef.current) return youtubeApiPromiseRef.current;
    const promise = new Promise<YouTubeApi>((resolve) => {
      const previous = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => { previous?.(); if (window.YT) resolve(window.YT); };
      if (!document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) {
        const script = document.createElement("script");
        script.src = "https://www.youtube.com/iframe_api";
        document.head.appendChild(script);
      }
    });
    youtubeApiPromiseRef.current = promise;
    return promise;
  }

  function applyYoutubeVolume(player: YouTubePlayerInstance | null = youtubePlayerRef.current) {
    if (!player) return;
    const command = youtubePlayerCommand(youtubeVolumeRef.current);
    try { player.setVolume(command.volume); if (command.muted) player.mute(); else player.unMute(); } catch { /* iframe ainda carregando: o onReady aplica */ }
  }

  function commitYoutubeVolume(next: YoutubeVolume) {
    youtubeVolumeRef.current = next;
    setYoutubeVolume(next);
    try { localStorage.setItem(YOUTUBE_VOLUME_STORAGE_KEY, serializeYoutubeVolume(next)); } catch { /* armazenamento bloqueado: vale só nesta aba */ }
    applyYoutubeVolume();
  }

  /** Controle de volume do YouTube para quem não conduz: local, sem sinalização e sem tocar na sincronia. */
  function youtubeVolumeControl(): MediaVolume {
    return { value: youtubeSliderValue(youtubeVolume), label: "o vídeo do YouTube", onChange: (value) => commitYoutubeVolume(youtubeVolumeFromSlider(youtubeVolumeRef.current, value)), onToggleMute: () => commitYoutubeVolume(toggledYoutubeVolume(youtubeVolumeRef.current)) };
  }

  function destroyYoutubePlayer() {
    stopYoutubeFollowerCorrection();
    if (youtubePlayerRef.current) { try { youtubePlayerRef.current.destroy(); } catch { /* iframe já pode ter sumido do DOM */ } }
    youtubePlayerRef.current = null;
    // A API troca o elemento informado por um iframe. Mantemos um invólucro
    // React estável e recriamos apenas o nó interno para uma nova sessão não
    // tentar montar o player num elemento que já foi removido do documento.
    youtubeContainerRef.current?.replaceChildren();
  }

  async function createYoutubePlayer(videoId: string, conductor: boolean) {
    const YT = await ensureYouTubeApi();
    const container = youtubeContainerRef.current;
    if (syncSessionRef.current?.kind !== "youtube" || !container) return;
    destroyYoutubePlayer();
    const mount = document.createElement("div");
    mount.style.width = "100%";
    mount.style.height = "100%";
    container.appendChild(mount);
    youtubePlayerRef.current = new YT.Player(mount, {
      width: "100%",
      height: "100%",
      videoId,
      playerVars: { controls: conductor ? 1 : 0, disablekb: conductor ? 0 : 1, modestbranding: 1, rel: 0, playsinline: 1, origin: window.location.origin },
      events: {
        onReady: (event: { target: YouTubePlayerInstance }) => {
          // O atributo width/height:"100%" do construtor às vezes não é suficiente
          // (ex.: player criado por um clique de resultado de busca, com o container
          // ainda 0x0 durante a transição do modal) — força via CSS diretamente no
          // iframe que a API gerou, igual ao resto do player (absolute inset-0).
          const iframe = event.target.getIframe?.();
          if (iframe) { iframe.style.position = "absolute"; iframe.style.inset = "0"; iframe.style.width = "100%"; iframe.style.height = "100%"; }
          // volume local salvo desta pessoa (o player nasce em 100% e sem mudo a cada sessão/recarga)
          applyYoutubeVolume(event.target);
          if (!conductor) startYoutubeFollowerCorrection(); else applyPendingYoutubeState();
        },
        onStateChange: (event: { data: YouTubePlayerState }) => {
          // Iframe do YouTube não dispara eventos DOM (onPlay/onPause) — sem isto,
          // syncPlayerPaused nunca atualizava pro condutor, e o botão "Reproduzir
          // para todos" ficava preso em cima do player mesmo já tocando.
          if (conductor) { setSyncPlayerPaused(event.data !== 1); announceSyncNow(); }
          else if (event.data === 1 || event.data === 2) applyPendingYoutubeState();
        },
      },
    });
  }

  function startYoutubeSync(rawUrl: string) {
    const videoId = extractYouTubeVideoId(rawUrl);
    if (!videoId) { setNotice("Não reconheci esse link como um vídeo do YouTube."); return; }
    saveCatalogProgress("switch");
    catalogProgressRef.current = null;
    catalogResumeSeekRef.current = 0;
    setCatalogResumeHint(null);
    filmesJrQueueRef.current = null;
    setFilmesJrEpisodesOpen(false);
    syncAutoplayRef.current = false;
    const previousPlayer = videoRef.current;
    if (previousPlayer) { previousPlayer.pause(); previousPlayer.removeAttribute("src"); previousPlayer.playbackRate = 1; previousPlayer.load(); }
    const chosen: SyncMedia = { title: "Vídeo do YouTube", url: `https://www.youtube.com/watch?v=${videoId}` };
    syncMediaRef.current = chosen;
    setSyncMedia(chosen);
    setSyncUrl(chosen.url);
    setSyncDuration(0);
    setSyncPlayerPaused(true);
    setSyncModal(false);
    const session: SyncSession = { id: crypto.randomUUID(), conductor: true, mediaUrl: chosen.url, mediaTitle: chosen.title, kind: "youtube" };
    syncSessionRef.current = session;
    setSyncSession(session);
    sendMediaPresence(); // selo "Ao vivo" da sessão sincronizada: sai na hora, sem depender do medidor do microfone
    selectSyncView();
    setSyncReady({});
    broadcastWire({ type: "sync_start", id: session.id, mediaUrl: session.mediaUrl, mediaTitle: session.mediaTitle, positionSeconds: 0, paused: true, kind: "youtube" });
    announceSyncStateOverSignaling(true, session, 0, true);
    void createYoutubePlayer(videoId, true);
    startSyncHeartbeat();
    setNotice("Watch Together aberto. O YouTube oficial toca igual para todo mundo.");
  }

  function closeSyncModal() {
    setSyncModal(false);
    setSyncSourceTab("catalog");
    setYoutubeQuery("");
    setYoutubeResults([]);
    setYoutubeSearchError("");
    setFilmesJrQuery("");
    setFilmesJrResults([]);
    setFilmesJrSelected(null);
    setFilmesJrSelectedSeason(null);
    setFilmesJrSearchError("");
  }

  function stopSyncSession(broadcast = true) {
    const session = syncSessionRef.current;
    stopSyncHeartbeat();
    saveCatalogProgress("leave");
    catalogProgressRef.current = null;
    catalogResumeSeekRef.current = 0;
    setCatalogResumeHint(null);
    if (session && broadcast && session.conductor) { broadcastWire({ type: "sync_stop", id: session.id }); announceSyncStateOverSignaling(false, session); }
    syncSessionRef.current = null;
    filmesJrQueueRef.current = null;
    setFilmesJrEpisodesOpen(false);
    setFilmesJrEpisodesSeason(null);
    syncAutoplayRef.current = false;
    setSyncSession(null);
    sendMediaPresence(); // selo "Ao vivo" da sessão sincronizada: sai na hora, sem depender do medidor do microfone
    setSyncReady({});
    setSyncPosition(0);
    setSyncDuration(0);
    setSyncPlayerPaused(true);
    lastSyncRef.current = null;
    const player = videoRef.current;
    if (player) { player.pause(); player.removeAttribute("src"); player.playbackRate = 1; player.load(); }
    destroyYoutubePlayer();
    syncMediaRef.current = null;
    setSyncMedia(null);
    if (selectedViewRef.current === "sync") selectFallbackSource();
  }

  // Só o condutor emite; os demais apenas corrigem contra o que recebem. O
  // datachannel carrega a posição a cada tick (fast path); a cada
  // SYNC_WS_HEARTBEAT_EVERY ticks o mesmo estado também viaja pelo WebSocket
  // (plano de controle confiável), para o snapshot do backend nunca ficar
  // parado no valor do início da sessão — datachannel nunca é fonte única de verdade.
  function startSyncHeartbeat() {
    stopSyncHeartbeat();
    syncHeartbeatTickRef.current = 0;
    const beat = () => {
      const session = syncSessionRef.current;
      if (!session?.conductor) return;
      syncHeartbeatTickRef.current += 1;
      const alsoOverSignaling = syncHeartbeatTickRef.current % SYNC_WS_HEARTBEAT_EVERY === 0;
      if (session.kind === "youtube") {
        const player = youtubePlayerRef.current;
        if (!player) return;
        const position = player.getCurrentTime();
        const paused = player.getPlayerState() !== 1;
        setSyncPosition(position);
        broadcastWire({ type: "sync_state", id: session.id, positionSeconds: position, paused });
        if (alsoOverSignaling) announceSyncStateOverSignaling(true, session, position, paused);
        return;
      }
      const player = videoRef.current;
      if (!player) return;
      setSyncPosition(player.currentTime);
      broadcastWire({ type: "sync_state", id: session.id, positionSeconds: player.currentTime, paused: player.paused });
      if (!player.paused) saveCatalogProgress("tick");
      if (alsoOverSignaling) announceSyncStateOverSignaling(true, session, player.currentTime, player.paused);
    };
    beat();
    syncHeartbeatRef.current = window.setInterval(beat, SYNC_HEARTBEAT_MS);
  }

  function stopSyncHeartbeat() {
    if (syncHeartbeatRef.current !== null) window.clearInterval(syncHeartbeatRef.current);
    syncHeartbeatRef.current = null;
  }

  // Ações do condutor (play/pause/seek) propagam na hora, sem esperar o
  // próximo heartbeat — e também pelo WebSocket, não só pelo datachannel:
  // uma pausa não pode ficar invisível para quem entra achando que ainda
  // está tocando (ver signal_ready.syncState no backend).
  function announceSyncNow() {
    const session = syncSessionRef.current;
    if (!session?.conductor) return;
    if (session.kind === "youtube") {
      const player = youtubePlayerRef.current;
      if (!player) return;
      const position = player.getCurrentTime();
      const paused = player.getPlayerState() !== 1;
      broadcastWire({ type: "sync_state", id: session.id, positionSeconds: position, paused });
      announceSyncStateOverSignaling(true, session, position, paused);
      return;
    }
    const player = videoRef.current;
    if (!player) return;
    broadcastWire({ type: "sync_state", id: session.id, positionSeconds: player.currentTime, paused: player.paused });
    announceSyncStateOverSignaling(true, session, player.currentTime, player.paused);
  }

  // Chega a cada heartbeat do condutor: guarda a referência e trata play/pause.
  function receiveSyncState(positionSeconds: number, paused: boolean) {
    const session = syncSessionRef.current;
    if (!session || session.conductor) return;

    lastSyncRef.current = { position: positionSeconds, paused, at: Date.now() };
    setSyncPosition(expectedPosition(positionSeconds, paused, 0));
    setSyncPlayerPaused(paused);
    if (session.kind === "youtube") applyPendingYoutubeState();
    else applyPendingSyncState();
  }

  // Equivalentes de applyPendingSyncState/correctSyncDrift para o player do
  // YouTube: mesma matemática de deriva, só trocando HTMLVideoElement pela
  // IFrame Player API (não há evento `timeupdate` em iframe, por isso o
  // acompanhamento roda por intervalo em vez de evento do player).
  function applyPendingYoutubeState() {
    const player = youtubePlayerRef.current;
    const session = syncSessionRef.current;
    const reference = lastSyncRef.current;
    if (!player || !session || session.conductor || !reference) return;
    const playing = player.getPlayerState() === 1;
    if (reference.paused && playing) player.pauseVideo();
    else if (!reference.paused && !playing) player.playVideo();
    correctYoutubeDrift();
  }

  function correctYoutubeDrift() {
    const player = youtubePlayerRef.current;
    const session = syncSessionRef.current;
    const reference = lastSyncRef.current;
    if (!player || !session || session.conductor || !reference) return;
    const expected = expectedPosition(reference.position, reference.paused, (Date.now() - reference.at) / 1000);
    setSyncPosition(expected);
    const correction = correctionFor(expected, player.getCurrentTime());
    if (correction.action === "seek") player.seekTo(correction.to, true);
    // o YouTube só aceita um conjunto fixo de taxas (getAvailablePlaybackRates);
    // ele arredonda sozinho para a mais próxima — pequenas derivas viram "seek".
    player.setPlaybackRate(correction.playbackRate);
  }

  function startYoutubeFollowerCorrection() {
    stopYoutubeFollowerCorrection();
    applyPendingYoutubeState();
    youtubeCorrectionRef.current = window.setInterval(correctYoutubeDrift, 500);
  }

  function stopYoutubeFollowerCorrection() {
    if (youtubeCorrectionRef.current !== null) window.clearInterval(youtubeCorrectionRef.current);
    youtubeCorrectionRef.current = null;
  }

  // O estado pode chegar antes de o navegador conhecer a duração da mídia.
  // Nesse caso ele fica guardado e é aplicado no loadedmetadata/canplay, sem
  // recarregar o vídeo nem perder o tempo que já passou desde a mensagem.
  function applyPendingSyncState() {
    const player = videoRef.current;
    const session = syncSessionRef.current;
    const reference = lastSyncRef.current;
    if (!player || !session || session.conductor || !reference || !syncMediaRef.current || player.readyState < HTMLMediaElement.HAVE_METADATA) return;

    if (reference.paused && !player.paused) player.pause();
    else if (!reference.paused && player.paused) void player.play().then(() => setAudioPlaybackBlocked(false)).catch(() => {
      setAudioPlaybackBlocked(true);
      setNotice("O navegador bloqueou a reprodução com áudio. Clique em Ativar áudio.");
    });
    correctSyncDrift();
  }

  // Roda também no `timeupdate` do vídeo (~4x/s), então a deriva é corrigida de
  // forma contínua entre um heartbeat e outro, e não só de 2 em 2 segundos.
  function correctSyncDrift() {
    const player = videoRef.current;
    const session = syncSessionRef.current;
    const reference = lastSyncRef.current;
    if (!player || !session || session.conductor || !reference || player.readyState < HTMLMediaElement.HAVE_METADATA) return;

    const expected = expectedPosition(reference.position, reference.paused, (Date.now() - reference.at) / 1000);
    setSyncPosition(expected);
    const correction = correctionFor(expected, player.currentTime);
    if (correction.action === "seek") player.currentTime = correction.to;
    if (player.playbackRate !== correction.playbackRate) player.playbackRate = correction.playbackRate;
  }

  function handleSyncPlay() {
    if (!syncSessionRef.current) return;
    setSyncPlayerPaused(false);
    announceSyncNow();
  }

  function handleSyncPause() {
    if (!syncSessionRef.current) return;
    setSyncPlayerPaused(true);
    const session = syncSessionRef.current;
    if (session?.conductor) { announceSyncNow(); saveCatalogProgress("pause"); }
    else if (lastSyncRef.current && !lastSyncRef.current.paused)
      window.setTimeout(applyPendingSyncState, 0);
  }

  function handleSyncSeeked() {
    if (!syncSessionRef.current) return;
    if (syncSessionRef.current?.conductor) announceSyncNow();
    else correctSyncDrift();
  }

  function handleSyncMetadata() {
    if (!syncSessionRef.current) return;
    const duration = videoRef.current?.duration ?? 0;
    if (Number.isFinite(duration) && duration > 0) setSyncDuration(duration);
    // Continuar de onde parou: o condutor pula para o minuto salvo assim que o vídeo conhece a duração; os outros seguem pelo heartbeat.
    const resumeAt = catalogResumeSeekRef.current;
    const player = videoRef.current;
    if (resumeAt > 0 && player && syncSessionRef.current.conductor) { catalogResumeSeekRef.current = 0; player.currentTime = Number.isFinite(duration) && duration > 0 ? Math.min(resumeAt, Math.max(0, duration - 5)) : resumeAt; setSyncPosition(player.currentTime); announceSyncNow(); }
    applyPendingSyncState();
  }

  async function toggleConductorPlayback() {
    const session = syncSessionRef.current;
    if (!session?.conductor) return;
    if (session.kind === "youtube") {
      const player = youtubePlayerRef.current;
      if (!player) return;
      if (player.getPlayerState() === 1) player.pauseVideo(); else player.playVideo();
      return;
    }
    const player = videoRef.current;
    if (!player) return;
    try {
      if (player.paused) await player.play();
      else player.pause();
    } catch {
      setAudioPlaybackBlocked(true);
      setNotice("O navegador bloqueou a reprodução deste endereço.");
    }
  }

  function seekConductor(position: number) {
    const session = syncSessionRef.current;
    if (!session?.conductor || !Number.isFinite(position)) return;
    if (session.kind === "youtube") {
      const player = youtubePlayerRef.current;
      if (!player) return;
      player.seekTo(Math.max(0, position), true);
      setSyncPosition(position);
      return;
    }
    const player = videoRef.current;
    if (!player) return;
    player.currentTime = Math.max(0, Math.min(position, Number.isFinite(player.duration) ? player.duration : position));
    setSyncPosition(player.currentTime);
  }

  function unlockFollowerPlayback() {
    const player = videoRef.current;
    const session = syncSessionRef.current;
    const reference = lastSyncRef.current;
    if (!player || !session || session.conductor || !reference) return;
    player.volume = screenVolumeRef.current;
    player.muted = screenVolumeRef.current === 0 || selectedViewRef.current !== "sync";
    if (reference.paused || !player.paused) {
      setAudioPlaybackBlocked(false);
      return;
    }
    void player.play().then(() => setAudioPlaybackBlocked(false)).catch(() => {
      setAudioPlaybackBlocked(true);
      setNotice("O navegador ainda bloqueou a reprodução. Clique em Ativar áudio.");
    });
  }

  // Nitidez preserva pixels de desktop/filme; jogo avisa ao encoder que movimento
  // e cadência importam mais. O áudio pula o processamento pensado para voz.
  function applyScreenContentHints(stream: MediaStream) {
    const videoTrack = stream.getVideoTracks()[0];
    if (videoTrack) videoTrack.contentHint = desktopGameCaptureActiveRef.current || screenProfileRef.current === "game" || screenTargetFpsRef.current > 30 ? "motion" : "detail";
    const audioTrack = stream.getAudioTracks()[0];
    if (audioTrack) audioTrack.contentHint = "music";
  }

  // VP8 (o que o navegador escolhia por padrão pro vídeo de compartilhamento
  // de tela) quase nunca tem codificação por hardware no Chromium — cai pro
  // codificador por software (libvpx), pesado pra CPU numa resolução de
  // compartilhamento de tela (1080p+). H.264 tem suporte de hardware muito
  // mais amplo (NVENC em GPUs NVIDIA, Quick Sync em Intel, via Media
  // Foundation no Windows) — preferir H.264 deixa o navegador escolher um
  // encoder de hardware quando disponível, sem abrir mão de resolução/fps.
  // Precisa ser chamado logo após addTrack, antes da negociação seguinte —
  // só tem efeito na PRÓXIMA oferta/resposta SDP, não retroativamente.
  // Microfone na malha: RED (`audio/red`, redundância do quadro anterior em
  // cada pacote) antes do Opus quando o navegador oferece (Chrome/Edge) — é o
  // principal contra voz picotada com perda de pacote. Ordem em orderVoiceCodecs.
  function preferOpusAudioCodec(transceiver: RTCRtpTransceiver | undefined) {
    if (!transceiver || typeof RTCRtpSender.getCapabilities !== "function") return;
    try {
      const capabilities = RTCRtpSender.getCapabilities("audio");
      if (!capabilities || !capabilities.codecs.some((codec) => codec.mimeType.toLowerCase() === "audio/opus")) return;
      transceiver.setCodecPreferences(orderVoiceCodecs(capabilities.codecs));
    } catch { /* navegadores antigos seguem com a ordem padrão do SDP */ }
  }

  function preferHardwareFriendlyVideoCodec(transceiver: RTCRtpTransceiver | undefined) {
    if (!transceiver || typeof RTCRtpSender.getCapabilities !== "function") return;
    try {
      const capabilities = RTCRtpSender.getCapabilities("video");
      if (!capabilities) return;
      const h264 = capabilities.codecs.filter((codec) => codec.mimeType.toLowerCase() === "video/h264");
      if (h264.length === 0) return;
      const rest = capabilities.codecs.filter((codec) => codec.mimeType.toLowerCase() !== "video/h264");
      transceiver.setCodecPreferences([...h264, ...rest]);
    } catch { /* setCodecPreferences pode não existir ou recusar a lista em navegadores mais antigos — segue com o padrão do navegador */ }
  }

  // O padrão do navegador para Opus de voz mono fica bem abaixo disso e soa fino
  // e comprimido perto de um app de voz dedicado. Roda para cada par novo da malha
  // (chamado logo após addTrack), não só uma vez no início da chamada.
  // Prioridade alta: com tela/webcam na mesma conexão, a voz passa na frente.
  async function tuneMicEncoding(sender: RTCRtpSender) {
    try {
      const parameters = sender.getParameters();
      if (!parameters.encodings?.length) parameters.encodings = [{}];
      parameters.encodings[0].maxBitrate = MIC_MAX_BITRATE_BPS;
      const encoding = parameters.encodings[0] as RTCRtpEncodingParameters & { priority?: RTCPriorityType; networkPriority?: RTCPriorityType };
      encoding.priority = "high";
      encoding.networkPriority = "high";
      try { await sender.setParameters(parameters); }
      catch {
        // Mesmo tratamento de applyScreenEncoding: navegador que recusa os campos de prioridade não pode levar junto o teto de bitrate.
        delete encoding.priority;
        delete encoding.networkPriority;
        await sender.setParameters(parameters);
      }
    } catch (error) {
      // Antes da primeira negociação alguns navegadores recusam; a conexão do par chama de novo (onconnectionstatechange).
      console.debug("Concord: ajuste do encoder de voz adiado", error);
    }
  }

  // Divide o orçamento de upload entre os pares e penaliza só quem está perdendo
  // pacote, para que uma conexão ruim não arraste a qualidade dos demais.
  async function applyScreenEncoding(sender: RTCRtpSender, peerCount: number, fractionLost: number, viaSfu: boolean) {
    try {
      const parameters = sender.getParameters();
      if (!parameters.encodings?.length) return;
      const encoding = screenEncodingFor(peerCount, fractionLost, screenProfileRef.current, screenTargetFpsRef.current);
      const outgoing = parameters.encodings[0] as RTCRtpEncodingParameters & {
        priority?: "very-low" | "low" | "medium" | "high";
        networkPriority?: "very-low" | "low" | "medium" | "high";
      };
      // Teto automático (stepScreenPriority): prioridade da voz e, no SFU, o upload estimado. Só o bitrate — resolução e
      // fps ficam como a qualidade escolhida pediu — e ele só muda em degraus espaçados, então o setParameters abaixo é raro.
      outgoing.maxBitrate = effectiveScreenKbps(encoding.maxBitrate / 1000, voicePriorityRef.current.factor, viaSfu ? uploadCeilingRef.current.ceilingKbps : null) * 1000;
      // Sem "aquecimento" em resolução reduzida: com a banda de partida de 3 Mbps
      // (room-client/sfu-sdp.ts) e o encoder da placa de vídeo, ele só segurava
      // 720p nos primeiros 6 s (medido no SFU real: sem ele, 1080p60 já no 2º segundo).
      outgoing.scaleResolutionDownBy = encoding.scaleResolutionDownBy;
      outgoing.maxFramerate = encoding.maxFramerate;
      // Reserva do simulcast (só no SFU, ADR 0003): acompanha a cheia pelo perfil (simulcastLowLayer). Deriva só
      // da camada cheia e do perfil, e o perfil entra na chave via degradationPreference: screenEncodingKey continua
      // decidindo quando reaplicar.
      const lowLayer = parameters.encodings[1];
      const low = lowLayer ? simulcastLowLayer(outgoing.maxBitrate ?? encoding.maxBitrate, encoding.maxFramerate, screenIsMotion(), encoding.scaleResolutionDownBy || 1) : null;
      if (lowLayer && low) Object.assign(lowLayer, low);
      outgoing.priority = "high";
      outgoing.networkPriority = "high";
      parameters.degradationPreference = screenDegradationPreference(screenProfileRef.current, desktopGameCaptureActiveRef.current);
      // Só chama setParameters quando algo mudou. Medido no Edge 156
      // (H.264, 1080p30): cada setParameters reconfigura o encoder, mesmo com
      // valores idênticos, e repetido a cada 700 ms derrubava a transmissão
      // para 2–24 fps e 1–4 Mbps; aplicando só as mudanças, 30 fps e ~8 Mbps.
      const appliedKey = screenEncodingKey(outgoing, parameters.degradationPreference);
      if (appliedScreenEncodingRef.current.get(sender) === appliedKey) return;
      appliedScreenEncodingRef.current.set(sender, appliedKey);
      try {
        await sender.setParameters(parameters);
      } catch {
        // Firefox e Chromium antigos podem rejeitar os hints de prioridade.
        // Repete com os parâmetros WebRTC universais em vez de perder toda a
        // adaptação de bitrate/resolução.
        delete outgoing.priority;
        delete outgoing.networkPriority;
        await sender.setParameters(parameters);
      }
    } catch {
      // tuning é otimização; a transmissão continua com os padrões do navegador
      // e a próxima rodada tenta de novo
      appliedScreenEncodingRef.current.delete(sender);
    }
  }

  async function senderStats(sender: RTCRtpSender) {
    try { return await sender.getStats(); } catch { return null; /* estatística indisponível enquanto a conexão sobe */ }
  }

  function packetLossIn(report: RTCStatsReport | null) {
    for (const entry of report?.values() ?? [])
      if (entry.type === "remote-inbound-rtp" && typeof entry.fractionLost === "number") return entry.fractionLost;
    return 0;
  }

  // Saúde da transmissão (room-client/stream-health.ts), na mesma leitura do reajuste: a captura que não entrega
  // o fps pedido baixa para 30 (não na captura de jogo do Concord Desktop, que tem o próprio caminho) e o gargalo
  // estável (captura → codificação → rede) vira aviso para quem transmite, só quando muda e persiste.
  function checkScreenHealth(sender: RTCRtpSender, report: RTCStatsReport | null) {
    const snapshot = report ? readVideoStats(report.values()) : null;
    const track = sender.track;
    if (!snapshot || snapshot.direction !== "outbound" || !track || !screenSharingRef.current) return;
    // pausada pela votação: a faixa desligada manda quadro preto devagar, não é gargalo
    if (!track.enabled) { screenHealthSamplesRef.current = []; captureAdaptationRef.current = CAPTURE_ADAPTATION_IDLE; return; }
    const samples = screenHealthSamplesRef.current = pushScreenSample(screenHealthSamplesRef.current, snapshot);
    const requestedFps = screenTargetFpsRef.current;
    if (!desktopGameCaptureActiveRef.current && samples.length > 1) {
      const step = stepCaptureAdaptation(captureAdaptationRef.current, snapshot.timestamp, captureFpsBetween(samples[0], snapshot), requestedFps);
      captureAdaptationRef.current = step.state;
      if (step.lower) { lowerScreenCaptureFps(track, requestedFps, snapshot.timestamp); return; }
    }
    // Captura nativa: só espera movimento se o Windows está entregando quadros (jogo em segundo plano não é gargalo).
    const expectMotion = desktopGameCaptureActiveRef.current
      ? nativeSourceExpectsMotion(nativeCaptureReadingRef.current, Date.now(), requestedFps)
      : screenProfileRef.current === "game" || requestedFps > CAPTURE_FALLBACK_FPS;
    const diagnosis = diagnoseScreenBottleneck(samples, requestedFps, sender.getParameters().encodings?.[0]?.maxBitrate ?? null, expectMotion);
    const step = stepBottleneckNotice(bottleneckNoticeRef.current, diagnosis, snapshot.timestamp);
    bottleneckNoticeRef.current = step.state;
    if (step.changed) setScreenBottleneck(step.state.stable);
    if (step.announce) setNotice({ kind: "warning", ...SCREEN_BOTTLENECK_NOTICES[step.announce] });
  }

  // Uma vez só e sem voltar sozinho (evita ficar trocando): a captura passa a 30 fps e o maxFramerate do
  // encoder acompanha no próximo reajuste (screenEncodingKey muda, então setParameters roda uma vez).
  function lowerScreenCaptureFps(track: MediaStreamTrack, previousFps: number, at: number) {
    screenTargetFpsRef.current = CAPTURE_FALLBACK_FPS;
    screenHealthSamplesRef.current = [];
    // applyConstraints troca TODAS as restrições: mantém largura/altura pedidas e muda só a cadência
    void track.applyConstraints({ ...track.getConstraints(), frameRate: { ideal: CAPTURE_FALLBACK_FPS, max: CAPTURE_FALLBACK_FPS } }).catch(() => undefined);
    bottleneckNoticeRef.current = markBottleneckAnnounced(bottleneckNoticeRef.current, "capture", at);
    setNotice({ kind: "warning", title: `A transmissão passou para ${CAPTURE_FALLBACK_FPS} fps para não travar.`, description: `Seu computador não estava conseguindo capturar o jogo a ${previousFps} fps. Limite o fps do jogo (ex.: fps_max 120) ou use janela em tela cheia em vez de tela cheia exclusiva e transmita de novo para voltar a ${previousFps}.` });
  }

  function nominalScreenKbps(peerCount: number) { return screenEncodingFor(peerCount, 0, screenProfileRef.current, screenTargetFpsRef.current).maxBitrate / 1000; }

  // Menor ping entre os pares conectados da malha: só sobe junto quando o gargalo é a ponta em comum — o meu upload.
  async function lowestVoiceRtt(): Promise<number | null> {
    const rtts = await Promise.all([...voiceMeshPeersRef.current.values()].filter((peer) => peer.connectionState === "connected").map(async (peer) => { try { return readSelectedPair((await peer.getStats()).values())?.rttMs ?? null; } catch { return null; } }));
    const measured = rtts.filter((rtt): rtt is number => rtt !== null);
    return measured.length ? Math.min(...measured) : null;
  }

  // Prioridade da voz (room-client/voice-priority.ts), uma leitura por segundo: ping da voz (ou do envio ao SFU) acima
  // da linha de base por 4 s, ou perda no envio, baixa o teto da tela em degraus; estável, sobe devagar. No SFU, o
  // upload estimado pelo WebRTC define outro teto com folga para a voz; o menor vence em applyScreenEncoding.
  async function stepScreenPriority(sfuSender: RTCRtpSender | null, sfuReport: RTCStatsReport | null) {
    const at = performance.now();
    const track = sfuSender?.track ?? screenStreamRef.current?.getVideoTracks()[0];
    // pausada pela votação, a faixa manda quadro preto devagar: nem o envio nem o ping dizem nada sobre o upload
    if (at - prioritySampledAtRef.current < PRIORITY_SAMPLE_MS || !screenSharingRef.current || !track?.enabled) return;
    prioritySampledAtRef.current = at;
    const viaSfu = Boolean(sfuSender);
    const nominal = nominalScreenKbps(viaSfu ? 1 : screenMeshSendersRef.current.size);
    const stats = sfuReport ? [...sfuReport.values()] : [];
    const snapshot = sfuReport ? readVideoStats(stats) : null;
    const priority = stepVoicePriority(voicePriorityRef.current, { at, voiceRttMs: await lowestVoiceRtt(), sendRttMs: snapshot?.rttMs ?? null, lossFraction: viaSfu ? packetLossIn(sfuReport) : null }, nominal);
    voicePriorityRef.current = priority.state;
    let changed = priority.changed;
    if (viaSfu) {
      // O enviado soma as camadas do simulcast: a estimativa (availableOutgoingBitrate) cobre o envio inteiro, não só a
      // "f". A "f" sozinha (bytes da camada maior) continua decidindo se quem segura o envio é o nosso próprio teto.
      const samples = screenHealthSamplesRef.current, first = samples[0], last = samples.at(-1);
      const elapsedMs = first && last ? last.timestamp - first.timestamp : 0;
      const topLayerKbps = first && last && elapsedMs > 0 && last.bytes >= first.bytes ? ((last.bytes - first.bytes) * 8) / elapsedMs : null;
      const ceiling = stepUploadCeiling(uploadCeilingRef.current, { at, availableKbps: readSelectedPair(stats)?.availableOutgoingKbps ?? null, sentKbps: sentKbpsAllLayers(first, last), topLayerKbps, limitation: snapshot?.qualityLimitationReason ?? null }, nominal);
      uploadCeilingRef.current = ceiling.state;
      changed ||= ceiling.changed;
      const { ceilingKbps, availableKbps } = ceiling.state;
      if (ceiling.changed && ceilingKbps !== null && availableKbps !== null && ceilingKbps < nominal * UPLOAD_LOW_RATIO && !lowUploadNoticeShownRef.current) {
        lowUploadNoticeShownRef.current = true;
        setNotice({ kind: "warning", ...lowUploadNotice(availableKbps) });
      }
    }
    if (!changed) return;
    const reason = screenCeilingReason(nominal, voicePriorityRef.current, uploadCeilingRef.current);
    setScreenCeiling(reason ? { kbps: effectiveScreenKbps(nominal, voicePriorityRef.current.factor, viaSfu ? uploadCeilingRef.current.ceilingKbps : null), reason } : null);
  }

  async function tuneScreenSenders() {
    // Via SFU só existe UM upload (o Cloudflare Realtime faz o fan-out pros
    // espectadores do lado dele), então o orçamento nunca é dividido por
    // par — sempre peerCount 1, igual ao publish() inicial. Sem isto aqui,
    // a publicação via SFU nunca recebia o reajuste por perda
    // de pacote depois do primeiro quadro (só a malha P2P abaixo tinha).
    const sfuPublication = screenSfuPublicationRef.current;
    const sfuSender = sfuPublication ? sfuSessionRef.current?.videoSenderFor(sfuPublication) : null;
    // Sem a penalidade por perda aqui: o fractionLost é de um único relatório RTCP e oscila em volta do limiar, e cada
    // troca de teto (−20%) virava um setParameters, que reconfigura o encoder e trava a imagem de todos os espectadores.
    // O controle de congestionamento do próprio WebRTC já reduz a taxa quando o upload perde pacote.
    const sfuReport = sfuSender ? await senderStats(sfuSender) : null;
    await stepScreenPriority(sfuSender ?? null, sfuReport);
    if (sfuSender) await applyScreenEncoding(sfuSender, 1, 0, true);
    if (sfuSender) checkScreenHealth(sfuSender, sfuReport);
    if (sfuSender && sfuReport && sfuPublication) checkOutboundStall(sfuSender, sfuReport, sfuPublication);
    if (sfuReport && sfuPublication) checkScreenEncoderFallback(sfuReport, sfuPublication);

    const peerCount = screenMeshSendersRef.current.size;
    if (peerCount === 0) return;
    // Na malha a captura é a mesma para todos os pares: a saúde é lida no primeiro sender (sem SFU).
    let healthChecked = Boolean(sfuSender);
    for (const senders of screenMeshSendersRef.current.values()) {
      if (!senders.video) continue;
      const report = await senderStats(senders.video);
      await applyScreenEncoding(senders.video, peerCount, packetLossIn(report), false);
      if (!healthChecked) { healthChecked = true; checkScreenHealth(senders.video, report); }
    }
  }

  // Vigia do envio (stream-health.ts, evaluateOutboundStall): a minha publicação parou de
  // chegar ao SFU (pacotes não saem, ou saem sem o SFU confirmar nada por 10 s). Antes, quem
  // só transmitia nunca era avisado — a UI seguia "ao vivo" sem ninguém ver a imagem.
  function checkOutboundStall(sender: RTCRtpSender, report: RTCStatsReport, publication: SfuPublication) {
    const track = sender.track;
    const sending = Boolean(track && track.readyState === "live" && track.enabled && !track.muted) && screenSharingRef.current;
    const step = evaluateOutboundStall(outboundStallRef.current, readOutboundProbe(report.values(), Date.now(), sending));
    outboundStallRef.current = step.state;
    const sfu = sfuSessionRef.current;
    if (!step.stalled || !sfu || screenSfuPublicationRef.current !== publication) return;
    // Mesmo um sinal certo não pode virar laço: no máximo uma recuperação por janela (60 s, dobrando).
    const gate = stepOutboundRecoveryGate(outboundRecoveryGateRef.current, Date.now());
    outboundRecoveryGateRef.current = gate.gate;
    if (!gate.allowed) { console.warn("Concord: o SFU não confirma a transmissão, mas a última recuperação foi há pouco; aguardando a janela", publication.sessionId); return; }
    console.warn("Concord: a transmissão não está chegando ao SFU; republicando", publication.sessionId);
    beginSfuRecovery(sfu, "o SFU parou de confirmar o envio da tela");
  }

  // Só diagnóstico, sem mudar nada: com simulcast H.264 uma camada pode cair no OpenH264 enquanto a outra segue na placa
  // de vídeo. Avisa uma vez por publicação quando a camada de cima é software e havia hardware (outra camada ou antes).
  function checkScreenEncoderFallback(report: RTCStatsReport, publication: SfuPublication) {
    const watch = screenEncoderWatchRef.current.publication === publication ? screenEncoderWatchRef.current : (screenEncoderWatchRef.current = { publication, sawHardware: false, warned: false });
    if (watch.warned) return;
    const fallback = topLayerSoftwareFallback(report.values(), watch.sawHardware);
    if (outboundUsesHardware(report.values())) watch.sawHardware = true;
    if (!fallback) return;
    watch.warned = true;
    console.warn("Concord: a camada de cima da transmissão está no encoder por software, mas havia encoder por hardware", { top: fallback.top, others: fallback.others, sessionId: publication.sessionId });
  }

  function startScreenTuning() {
    stopScreenTuning();
    outboundStallRef.current = null;
    screenHealthSamplesRef.current = [];
    captureAdaptationRef.current = CAPTURE_ADAPTATION_IDLE;
    bottleneckNoticeRef.current = BOTTLENECK_NOTICE_IDLE;
    voicePriorityRef.current = VOICE_PRIORITY_IDLE;
    uploadCeilingRef.current = UPLOAD_CEILING_IDLE;
    prioritySampledAtRef.current = 0;
    lowUploadNoticeShownRef.current = false;
    void tuneScreenSenders();
    screenTuneTimerRef.current = window.setInterval(() => void tuneScreenSenders(), SCREEN_TUNE_INTERVAL_MS);
  }

  function stopScreenTuning() {
    if (screenTuneTimerRef.current !== null) window.clearInterval(screenTuneTimerRef.current);
    screenTuneTimerRef.current = null;
    setScreenBottleneck(null);
    setScreenCeiling(null);
  }

  // "superseded": outra tentativa (ou a parada da tela) assumiu no meio de um await —
  // quem chamou não mexe em mais nada (A3/M4).
  async function publishScreenTransport(stream: MediaStream): Promise<"sfu" | "mesh" | "superseded"> {
    const epoch = bumpScreenPublishEpoch();
    screenTransportStartingRef.current = true;
    screenErrorRef.current = null;
    publishCallConnectionState();
    const sfu = await ensureSfuSession();
    if (epoch !== screenPublishEpochRef.current || !screenSharingRef.current || screenStreamRef.current !== stream) return "superseded";
    // Sem sessão e com SFU configurado (falha transitória ao criar) também é falha a tentar de novo.
    let sfuFailed = !sfu && !sfuUnavailableRef.current;
    let recoverSession: CloudflareSfuSession | null = null;
    if (sfu) {
      try {
        const publication = await sfu.publish(stream, screenPublishOptions());
        if (!screenPublishCurrent(epoch, stream, sfu)) { void sfu.unpublish(publication).catch(() => undefined); return "superseded"; }
        screenTransportStartingRef.current = false;
        onScreenSfuPublished(stream, publication);
        return "sfu";
      } catch (error) {
        if (epoch !== screenPublishEpochRef.current || !screenSharingRef.current || screenStreamRef.current !== stream) return "superseded";
        sfuFailed = true;
        screenSfuPublicationRef.current = null;
        // A sessão SFU é COMPARTILHADA com o que esta pessoa assiste. Uma
        // publicação que falhou só derruba a sessão se ela estiver morta de
        // verdade (registro perdido no proxy, transporte "failed"); se ela
        // ainda servia transmissões assistidas, recupera (recria e reassina)
        // em vez de só fechar e deixar a pessoa sem imagem.
        const sessionDead = sfuProxyFailureOf(error) === "session-invalid" || sfu.connectionPhase === "failed";
        if (sessionDead && sfu.activity.watching && sfuSessionRef.current === sfu) recoverSession = sfu;
        else if (sessionDead || !sfu.activity.watching) {
          sfu.close();
          if (sfuSessionRef.current === sfu) { sfuSessionRef.current = null; sfuPhaseRef.current = null; }
        }
        console.warn("Concord: a publicação da tela no SFU falhou; ponte P2P enquanto tenta de novo", error);
      }
    }

    screenTransportStartingRef.current = false;
    // SFU configurado mas falhando: a malha é só ponte e a publicação no SFU
    // continua sendo tentada (1 s → 30 s). Sem SFU no deploy: a malha é o transporte.
    const bridge = sfuFailed && !sfuUnavailableRef.current;
    if (bridge) {
      screenMeshBridgeRef.current = true;
      screenMeshBridgeStreamIdRef.current = stream.id;
      if (recoverSession) beginSfuRecovery(recoverSession, "sessão SFU inválida ao publicar");
      else scheduleScreenPublishRetry(stream, 0);
    }
    await publishScreenToMesh(stream, { bridge });
    publishCallConnectionState();
    return "mesh";
  }

  // Extraído para ser reaproveitado tanto pelo fallback inicial (SFU nunca
  // respondeu ao tentar transmitir) quanto pela migração automática depois de
  // esgotar a autorrecuperação do SFU em pleno voo (beginSfuRecovery) — os
  // dois casos precisam do mesmo "publica nos peers já existentes e
  // renegocia", sem reabrir o seletor de tela nem duplicar tracks.
  // Reaproveitado por createVoiceMeshPeer (par novo entrando enquanto a tela
  // já vai por mesh), publishScreenToMesh (todos os pares, fallback de
  // publicação) e pelo fallback por espectador (handleWireMessage ->
  // "request_mesh_fallback", quando só a ASSINATURA de um espectador
  // específico falhou pelo SFU, sem a sessão SFU inteira ter caído).
  function addScreenTracksToMeshPeer(targetSessionId: string, peer: RTCPeerConnection, stream: MediaStream) {
    const existingSenders = screenMeshSendersRef.current.get(targetSessionId);
    if (existingSenders?.video || existingSenders?.audio) return; // já publicando nesse par (ex.: chamada repetida)
    const senders: ScreenSenders = {};
    const videoTrack = stream.getVideoTracks()[0];
    const audioTrack = stream.getAudioTracks()[0];
    if (videoTrack) {
      senders.video = peer.addTrack(videoTrack, stream);
      preferHardwareFriendlyVideoCodec(peer.getTransceivers().find((transceiver) => transceiver.sender === senders.video));
    }
    if (audioTrack) senders.audio = peer.addTrack(audioTrack, stream);
    screenMeshSendersRef.current.set(targetSessionId, senders);
  }

  // `bridge`: os senders criados agora são da ponte P2P (desfeitos quando a tela volta ao SFU).
  async function publishScreenToMesh(stream: MediaStream, options?: { bridge?: boolean }) {
    broadcastWire({ type: "media_state", kind: "screen", active: true, streamId: stream.id, displayName: user.displayName, transport: "mesh" });
    for (const [sessionId, peer] of voiceMeshPeersRef.current) {
      const already = screenMeshSendersRef.current.has(sessionId);
      addScreenTracksToMeshPeer(sessionId, peer, stream);
      if (options?.bridge && !already) screenMeshBridgeSessionsRef.current.add(sessionId);
    }
    await Promise.all([...voiceMeshPeersRef.current.keys()].map((sessionId) => renegotiatePeer(sessionId)));
    startScreenTuning();
  }

  async function shareScreen() {
    primeUiSounds();
    setShareCaptureError("");
    if (!isConnectedToVoice) { setNotice("Entre em uma sala de voz antes de transmitir."); return; }
    // Só barra quem ainda não entrou de fato (nenhuma sessão confirmada). Com a chamada de pé e a sinalização
    // reconectando, a transmissão começa assim mesmo: os anúncios ficam na fila e saem no próximo signal_ready.
    if (!localSessionIdRef.current) {
      setShareModal(false);
      setNotice("A chamada ainda está conectando. Tente transmitir de novo em instantes.");
      return;
    }

    let stream: MediaStream;
    try {
      const supportedAudioConstraints = navigator.mediaDevices.getSupportedConstraints() as MediaTrackSupportedConstraints & {
        restrictOwnAudio?: boolean;
        suppressLocalAudioPlayback?: boolean;
      };
      const options: ConcordDisplayMediaOptions = {
        // 30 fps é o ponto de partida estável em PCs onde capturar/codificar
        // 60 fps compete com jogos pesados. Quem tiver folga pode optar por 60.
        video: displayVideoConstraints(browserCaptureFps, shareProfile === "game"),
        // Sem `restrictOwnAudio` (ver displayAudioConstraints): ele cortava o som
        // de qualquer aba/janela do mesmo navegador na captura de janela/tela.
        audio: shareAudio ? displayAudioConstraints(supportedAudioConstraints) : false,
        // Não fixa "browser": tela inteira, janela e guia precisam aparecer no
        // seletor. Os campos extras são apenas dicas e navegadores antigos podem
        // ignorá-los sem perder a captura básica de vídeo.
        monitorTypeSurfaces: "include",
        preferCurrentTab: false,
        selfBrowserSurface: "exclude",
        surfaceSwitching: "include",
        systemAudio: shareAudio ? "include" : "exclude",
        // O modo system é necessário para jogos e para janelas que não expõem
        // uma faixa própria. Quando o navegador oferece áudio por janela, pede somente o processo
        // escolhido. `system` capturaria também outros apps de chamada, músicas e notificações.
        windowAudio: shareAudio ? "window" : "exclude",
      };
      stream = await navigator.mediaDevices.getDisplayMedia(options);
    } catch (caught) {
      const name = caught instanceof DOMException ? caught.name : "";
      if (name === "NotAllowedError") setNotice("Compartilhamento negado ou cancelado no seletor do navegador.");
      else if (name === "NotReadableError") setNotice("A tela foi escolhida, mas o sistema bloqueou a captura. Verifique a permissão de gravação de tela do navegador.");
      else if (name === "InvalidStateError") setNotice("Mantenha esta página em foco e clique novamente em Transmitir tela.");
      else if (name === "NotFoundError") setNotice("O navegador não encontrou tela ou janela disponível para compartilhar.");
      else setNotice(`Não foi possível capturar a tela${name ? ` (${name})` : ""}. Tente sem áudio ou em outro navegador.`);
      return;
    }

    const capturedVideoSettings = stream.getVideoTracks()[0]?.getSettings();
    const displaySurface = capturedVideoSettings?.displaySurface;
    // O navegador só promete "ideal" — lê de volta o que ele realmente deu
    // (Windows/driver/monitor às vezes concedem menos) em vez de assumir que
    // o pedido foi atendido; o encoder abaixo precisa do valor real, não do
    // pedido, senão sub-tuna a malha achando que tem mais fps do que existe.
    screenTargetFpsRef.current = captureFpsCeiling(browserCaptureFps, capturedVideoSettings?.frameRate);
    const capturedAudio = stream.getAudioTracks().length > 0;
    // Antes isto interrompia a transmissão inteira (parava o stream e voltava
    // pro modal) sempre que o navegador não entregava áudio junto — o que em
    // captura de janela no Windows é praticamente garantido de acontecer
    // (limitação do navegador/SO, não do Concord). Sem áudio não devia ser um
    // erro fatal: a própria mensagem já dizia "desative a opção de áudio para
    // transmitir sem som", só que exigia fechar, desmarcar e tentar de novo.
    // Agora só guarda o motivo pro aviso abaixo (linha ~2565) e segue com o
    // vídeo mesmo, sem travar quem só queria mostrar a tela.
    if (shareAudio && !capturedAudio) {
      const guidance = displaySurface === "window" || displaySurface === "application"
        ? "O navegador não conseguiu isolar o áudio desta janela. Tela inteira funciona como fallback, mas também captura outros apps de chamada e os demais sons do Windows."
        : "O navegador não forneceu áudio do sistema. Marque Compartilhar áudio do sistema no seletor da próxima vez, se quiser som.";
      setShareCaptureError(guidance);
    }

    try {
      screenStreamRef.current = stream;
      screenSharingRef.current = true;
      // Ligado ANTES de qualquer await: parar pelo botão do navegador durante a publicação no SFU (segundos) perdia o
      // evento e deixava o selo "Ao vivo" ligado para sempre.
      watchScreenTrackEnd(stream);
      sendMediaPresence();
      setScreenSharing(true);
      setScreenHasAudio(stream.getAudioTracks().length > 0);
      applyScreenContentHints(stream);
      broadcastWire({ type: "screen_state", active: true });
      const transport = await publishScreenTransport(stream);
      // Parada no meio da publicação: nada de UI de "tela ativa" para uma captura já encerrada.
      if (transport === "superseded" && screenStreamRef.current !== stream) return;
      if (screenTrackEndedDuringPublish(stream)) return;

      if (!selectedViewRef.current && !callGridOpenRef.current) selectLocalBroadcast(stream, "local-screen");
      setPlaybackPaused(false);
      playUiSound("stream-start");
      setShareModal(false);
      const hasAudio = stream.getAudioTracks().length > 0;
      const callVoicesIncluded = hasAudio && shareAudioIncludesCallVoices(displaySurface);
      const profileLabel = screenProfileRef.current === "game" ? "perfil Jogo" : "Máxima nitidez";
      // `displaySurface` indica se a captura foi de guia, janela/aplicativo ou
      // monitor inteiro. Janela/aplicativo é o modo em que o Chrome mais falha
      // em trazer áudio de sistema (loopback), sobretudo para jogos — limitação
      // do navegador/SO, não algo que o Concord consegue contornar via JS.
      const noAudioReason = !shareAudio ? "." : displaySurface === "window" || displaySurface === "application"
        ? " — janelas específicas costumam não trazer som de jogos no seu navegador. Tente transmitir novamente escolhendo \"Tela inteira\"."
        : " — essa fonte/navegador não forneceu áudio.";
      const transportLabel = transport === "sfu" || (transport === "superseded" && screenSfuPublicationRef.current) ? "SFU" : "P2P";
      setNotice(hasAudio
        ? callVoicesIncluded
          ? `Tela ${transportLabel} ativa em até Full HD/${screenTargetFpsRef.current} fps, ${profileLabel}, com áudio. As vozes da chamada também vão junto: use fone para não dar eco, ou compartilhe só a aba do conteúdo.`
          : `Tela ${transportLabel} ativa em até Full HD/${screenTargetFpsRef.current} fps, ${profileLabel}, com o áudio da aba.`
        : `Tela ${transportLabel} ativa em até Full HD/${screenTargetFpsRef.current} fps, ${profileLabel}, sem áudio${noAudioReason}`);
    } catch (caught) {
      await stopCurrentScreen(true).catch(() => undefined);
      const name = caught instanceof DOMException ? caught.name : "";
      setNotice(`A tela foi capturada, mas não pôde ser publicada na chamada${name ? ` (${name})` : ""}.`);
    }
  }

  async function stopSharing() {
    await stopCurrentScreen(true);
    playUiSound("stream-stop");
    setNotice("Transmissão encerrada.");
  }

  async function refreshDesktopCaptureSources() {
    const bridge = ensureConcordDesktopBridge();
    if (!bridge) return;
    setDesktopSourcesLoading(true);
    try {
      const result = await bridge.listCaptureSources();
      setDesktopSources(result.sources);
      setDesktopDiagnostic(result.diagnostic);
    } catch {
      setShareCaptureError("Não foi possível listar as janelas capturáveis.");
    } finally {
      setDesktopSourcesLoading(false);
    }
  }

  function desktopSourceKey(source: CaptureSource) {
    return `${source.kind}-${source.processId}-${source.windowHandle}`;
  }

  async function startDesktopGameCapture(source: CaptureSource, quality: 480 | 720 | 1080, fps: 15 | 30 | 60) {
    // Sem esta trava, um duplo clique no botão "Compartilhar" (ele nunca ficava
    // desabilitado enquanto a captura subia) disparava DOIS "capture.start" nativos
    // sobrepostos — o coordenador nativo aceita ambos (o generation-lock só serializa
    // start/stop já registrados, não dois starts entrando ao mesmo tempo) e marca o
    // primeiro como "superseded" assim que o segundo assume, mas só DEPOIS que a
    // Desktop Duplication do primeiro já tinha pegado quadros de verdade — a captura
    // ficava presa nesse engine descartado, sem vídeo e sem nenhum erro visível.
    if (desktopCaptureStartingRef.current) return;
    desktopCaptureStartingRef.current = true;
    setDesktopCaptureStarting(true);
    try {
      primeUiSounds();
      setShareCaptureError("");
      screenTargetFpsRef.current = fps;
      // Sem isto, uma sessão de "Jogo do Windows" testada antes no fallback do
      // navegador deixava screenProfileRef em "game" (teto de 4,5 Mbps em vez
      // de 8) pendurado pra qualquer captura nativa seguinte — a captura
      // desktop nunca teve seletor de perfil próprio, sempre foi "clarity".
      screenProfileRef.current = "clarity";
      const bridge = ensureConcordDesktopBridge();
      if (!bridge) return;
      if (!isConnectedToVoice) { setNotice("Entre em uma sala de voz antes de transmitir."); return; }
      if (!localSessionIdRef.current) { // ver shareScreen: só barra quem ainda não entrou de fato
        setShareModal(false);
        setNotice("A chamada ainda está conectando. Tente transmitir de novo em instantes.");
        return;
      }

      const tracks: MediaStreamTrack[] = [];
      let nativeCaptureRequested = false;
      try {
        tracks.push(await createDesktopGameVideoTrack());
        // A tela inteira usa loopback do sistema excluindo a árvore do WebView2 (vozes da chamada);
        // janela usa apenas a árvore do aplicativo selecionado.
        if (bridge.getCapabilities()?.processLoopbackSupported !== false) {
          const audioContext = new AudioContext({ sampleRate: 48000 });
          desktopAudioContextRef.current = audioContext;
          tracks.push(await createDesktopGameAudioTrack(audioContext));
        }
        nativeCaptureRequested = true;
        const outcome = await bridge.startGameCapture(source, quality, fps);
        if (!outcome.audioAvailable) {
          for (let index = tracks.length - 1; index >= 0; index--) {
            if (tracks[index].kind !== "audio") continue;
            tracks[index].stop();
            tracks.splice(index, 1);
          }
          void desktopAudioContextRef.current?.close();
          desktopAudioContextRef.current = null;
        }
        desktopGameCaptureActiveRef.current = true;
        const stream = new MediaStream(tracks);
        const audioNote = outcome.audioAvailable
          ? source.kind === "screen" ? " — áudio do sistema ativo, sem retransmitir o Dispeak." : " — só o áudio deste aplicativo é transmitido."
          : ` — ${outcome.warning ?? "áudio indisponível neste computador"}`;
        await publishCapturedScreenStream(stream, `Captura nativa de ${source.processName} ativa (${quality}p/${fps}fps)${audioNote}`);
      } catch (caught) {
        // Uma falha no meio (publicação inclusive) não pode deixar a captura
        // nativa rodando nem a UI "transmitindo": desfaz tudo, como em shareScreen.
        await stopCurrentScreen(true).catch(() => undefined);
        if (nativeCaptureRequested) await bridge.stopGameCapture().catch(() => undefined);
        for (const track of tracks) track.stop();
        desktopGameCaptureActiveRef.current = false;
        void desktopAudioContextRef.current?.close();
        desktopAudioContextRef.current = null;
        setShareCaptureError("Não foi possível iniciar a captura nativa.");
        setNotice({ kind: "error", title: caught instanceof Error ? caught.message : "Falha ao iniciar a captura nativa." });
      }
    } finally {
      desktopCaptureStartingRef.current = false;
      setDesktopCaptureStarting(false);
    }
  }

  // Publica um MediaStream já pronto (captura nativa do Concord Desktop) uma
  // única vez no SFU; sem configuração/indisponibilidade, preserva o fallback
  // mesh antigo para a chamada não deixar de funcionar.
  async function publishCapturedScreenStream(stream: MediaStream, readyNotice: string) {
    screenStreamRef.current = stream;
    screenSharingRef.current = true;
    watchScreenTrackEnd(stream); // a captura nativa nunca ligava o `ended`: a faixa morria e o selo ficava
    sendMediaPresence();
    setScreenSharing(true);
    setScreenHasAudio(stream.getAudioTracks().length > 0);
    applyScreenContentHints(stream);
    broadcastWire({ type: "screen_state", active: true });
    const transport = await publishScreenTransport(stream);
    if (transport === "superseded" && screenStreamRef.current !== stream) return;
    if (screenTrackEndedDuringPublish(stream)) return;

    if (!selectedViewRef.current && !callGridOpenRef.current) selectLocalBroadcast(stream, "local-screen");
    setPlaybackPaused(false);
    playUiSound("stream-start");
    setShareModal(false);
    console.debug("Concord: transmissão de tela no ar", transport);
    setNotice(readyNotice);
  }

  async function stopCurrentScreen(renegotiate: boolean) {
    if (!screenStreamRef.current && !screenSharingRef.current) return;
    // O usuário decidiu encerrar a transmissão — nenhuma recuperação de SFU
    // em andamento deve republicar essa tela depois que ela já foi parada.
    cancelSfuRecovery();
    clearScreenPublishRetry();
    clearScreenBridgeRetire();
    bumpScreenPublishEpoch(); // nenhuma tentativa em voo publica depois da parada
    screenRecoveringRef.current = false;
    screenRecoveryStartedAtRef.current = null;
    screenMeshBridgeRef.current = false;
    screenMeshBridgeSessionsRef.current.clear();
    screenMeshBridgeStreamIdRef.current = null;
    screenTransportStartingRef.current = false;
    outboundStallRef.current = null;
    outboundRecoveryGateRef.current = OUTBOUND_RECOVERY_GATE_IDLE;
    const stoppingStream = screenStreamRef.current;
    const streamId = stoppingStream?.id ?? "";
    // Selo "Ao vivo" fantasma: a intenção cai e a presença sem tela sai ANTES dos awaits abaixo (parar a captura nativa,
    // desanunciar no SFU), que podem levar segundos ou nunca voltar. Zerar o stream aqui também faz uma segunda parada
    // concorrente (botão + `ended` + vigia do heartbeat) virar no-op pela guarda do início.
    screenStreamRef.current = null;
    screenSharingRef.current = false;
    setScreenSharing(false);
    sendMediaPresence(); // antes do media_stop: quem assiste pode confiar na presença sem tela (presence_state)
    stopScreenTuning();
    if (desktopGameCaptureActiveRef.current) {
      desktopGameCaptureActiveRef.current = false;
      await ensureConcordDesktopBridge()?.stopGameCapture().catch(() => undefined);
      void desktopAudioContextRef.current?.close();
      desktopAudioContextRef.current = null;
    }
    const sfuPublication = screenSfuPublicationRef.current;
    screenSfuPublicationRef.current = null;
    if (sfuPublication) await sfuSessionRef.current?.unpublish(sfuPublication).catch(() => undefined);
    const hadMeshSenders = screenMeshSendersRef.current.size > 0; // ponte P2P ou fallback por espectador, mesmo com o SFU publicado
    for (const [sessionId, senders] of screenMeshSendersRef.current) {
      const peer = voiceMeshPeersRef.current.get(sessionId);
      if (!peer) continue;
      if (senders.video) peer.removeTrack(senders.video);
      if (senders.audio) peer.removeTrack(senders.audio);
    }
    screenMeshSendersRef.current.clear();
    stoppingStream?.getTracks().forEach((track) => track.stop());
    broadcastWire({ type: "screen_state", active: false });
    if (nativeSourceMinimizedRef.current) {
      nativeSourceMinimizedRef.current = false;
      broadcastWire({ type: "screen_source_state", minimized: false });
    }
    if (streamId) broadcastWire({ type: "media_state", kind: "screen", active: false, streamId, displayName: user.displayName });
    // Em uma queda temporaria do WebSocket, conserva a intencao de parada
    // para reconciliar quando a sinalizacao voltar. Em uma saida definitiva
    // da sala, localSessionId ja foi limpo: peer_left/room_closed faz a
    // limpeza remota e nao devemos carregar um media_stop para a proxima sala.
    if (streamId && localSessionIdRef.current) sendSfuMediaState(false, streamId);
    else screenSignalStateRef.current = null; // saída definitiva: nada de anúncio de tela pendurado para a próxima sala
    if (renegotiate && (!sfuPublication || hadMeshSenders)) await Promise.all([...voiceMeshPeersRef.current.keys()].map((sessionId) => renegotiatePeer(sessionId)));
    if (selectedViewRef.current === "local-screen") selectFallbackSource();
    if (!syncSessionRef.current) setPlaybackPaused(false);
    publishCallConnectionState();
  }

  stopCurrentScreenRef.current = stopCurrentScreen;

  // Janela transmitida pelo app desktop minimizada/restaurada: avisa quem assiste (o Windows não
  // entrega quadro de janela minimizada) e, ao minimizar, quem transmite também.
  function announceSourceMinimized(minimized: boolean) {
    nativeSourceMinimizedRef.current = minimized;
    broadcastWire({ type: "screen_source_state", minimized });
    if (minimized) setNotice({ kind: "warning", title: "A janela transmitida está minimizada", description: "Quem assiste vê um aviso até você restaurá-la." });
  }
  announceSourceMinimizedRef.current = announceSourceMinimized;

  async function toggleCamera() {
    if (cameraStreamRef.current) { await stopCamera(true); return; }
    if (!isConnectedToVoice) { setNotice("Entre em uma sala de voz antes de ligar a câmera."); return; }
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setNotice("A webcam só pode ser aberta em uma página HTTPS e em um navegador compatível.");
      return;
    }
    setCameraStarting(true);
    let capturedStream: MediaStream | null = null;
    try {
      // Pedir `video: true` primeiro faz o navegador exibir a permissão sem
      // rejeitar câmeras antigas por causa de uma resolução específica.
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      capturedStream = stream;
      const videoTrack = stream.getVideoTracks()[0];
      if (!videoTrack) {
        stream.getTracks().forEach((track) => track.stop());
        throw new DOMException("Nenhuma faixa de vídeo disponível.", "NotFoundError");
      }
      await videoTrack.applyConstraints({
        width: { ideal: 1280 },
        height: { ideal: 720 },
        frameRate: { ideal: 30, max: 30 },
      }).catch(() => undefined);
      videoTrack.contentHint = "motion";
      cameraStreamRef.current = stream;
      cameraSignalStateRef.current = null;
      setCameraSharing(true);
      if (!selectedViewRef.current && !callGridOpenRef.current) selectLocalBroadcast(stream, "local-camera");
      videoTrack.addEventListener("ended", () => { if (cameraStreamRef.current === stream) void stopCamera(true); });
      await publishCameraTransport(stream);
      if (cameraStreamRef.current !== stream) return; // desligada durante a publicação
      setNotice("Webcam publicada para os participantes da chamada.");
    } catch (caught) {
      if (capturedStream && cameraStreamRef.current === capturedStream) await stopCamera(false);
      else capturedStream?.getTracks().forEach((track) => track.stop());
      const name = caught instanceof DOMException ? caught.name : "";
      if (name === "NotAllowedError" || name === "SecurityError") setNotice("Permissão da webcam negada. Libere a câmera nas permissões deste site e tente novamente.");
      else if (name === "NotFoundError" || name === "DevicesNotFoundError") setNotice("Nenhuma webcam foi encontrada. Verifique se ela está conectada e habilitada no sistema.");
      else if (name === "NotReadableError" || name === "TrackStartError") setNotice("A webcam está ocupada ou bloqueada por outro aplicativo. Feche-o e tente novamente.");
      else if (name === "OverconstrainedError" || name === "ConstraintNotSatisfiedError") setNotice("A webcam não suporta o formato solicitado.");
      else setNotice(`Não foi possível abrir a webcam${name ? ` (${name})` : ""}.`);
    } finally {
      setCameraStarting(false);
    }
  }

  // Webcam pelo SFU quando ele existe (uma cópia sobe, a Cloudflare distribui, ADR 0003); sem SFU, ou se a
  // publicação falhar, pela malha como antes. Nunca desliga a câmera por causa do transporte.
  async function publishCameraTransport(stream: MediaStream): Promise<"sfu" | "mesh"> {
    const sfu = CAMERA_VIA_SFU ? await ensureSfuSession() : null;
    if (sfu && cameraStreamRef.current === stream) {
      try {
        const publication = await sfu.publish(stream, cameraPublishOptions());
        if (cameraStreamRef.current !== stream || sfuSessionRef.current !== sfu) {
          // Desligada, ou a sessão caiu e a recuperação começou durante o await: desfaz em vez de anunciar faixa morta.
          void sfu.unpublish(publication).catch(() => undefined);
          if (cameraStreamRef.current !== stream) return "mesh";
        } else {
          cameraSfuPublicationRef.current = publication;
          announceCamera(stream);
          return "sfu";
        }
      } catch (error) {
        console.warn("Concord: a webcam não subiu pelo SFU; vai pela malha", error);
      }
    }
    if (cameraStreamRef.current === stream) await publishCameraToMesh(stream);
    return "mesh";
  }

  async function publishCameraToMesh(stream: MediaStream) {
    cameraSfuPublicationRef.current = null;
    for (const [sessionId, peer] of voiceMeshPeersRef.current) addCameraTrackToMeshPeer(sessionId, peer, stream);
    announceCamera(stream);
    await Promise.all([...voiceMeshPeersRef.current.keys()].map((sessionId) => renegotiatePeer(sessionId)));
  }

  function cameraPublishOptions() {
    return { maxBitrate: CAMERA_MAX_BITRATE_BPS, maxFramerate: CAMERA_MAX_FRAMERATE, degradationPreference: "balanced" as RTCDegradationPreference, simulcastLow: simulcastLowLayer(CAMERA_MAX_BITRATE_BPS, CAMERA_MAX_FRAMERATE, true) ?? undefined };
  }

  function cameraMediaState(stream: MediaStream): WireMessage {
    const publication = cameraSfuPublicationRef.current;
    return publication
      ? { type: "media_state", kind: "camera", active: true, streamId: stream.id, displayName: user.displayName, transport: "sfu", sfuSessionId: publication.sessionId, sfuTracks: publication.tracks, e2ee: publication.e2ee === true }
      : { type: "media_state", kind: "camera", active: true, streamId: stream.id, displayName: user.displayName, transport: "mesh" };
  }

  // Anuncia a webcam com o transporte atual: datachannel (caminho rápido) e, pelo SFU, também o WebSocket
  // (chega a quem ainda está com a malha se formando).
  function announceCamera(stream: MediaStream) {
    broadcastWire(cameraMediaState(stream));
    const publication = cameraSfuPublicationRef.current;
    if (publication) sendSignal({ type: "sfu_media_state", kind: "camera", active: true, streamId: stream.id, sfuSessionId: publication.sessionId, sfuTracks: publication.tracks, e2ee: publication.e2ee === true });
  }

  function addCameraTrackToMeshPeer(targetSessionId: string, peer: RTCPeerConnection, stream: MediaStream) {
    const track = stream.getVideoTracks()[0];
    if (!track || cameraMeshSendersRef.current.has(targetSessionId)) return;
    const sender = peer.addTrack(track, stream);
    cameraMeshSendersRef.current.set(targetSessionId, sender);
    void tuneCameraEncoding(sender);
  }

  // Webcam na malha: o teto padrão do Chromium para 720p, agora explícito, e prioridade média (a voz, alta, passa
  // na frente quando falta banda). Mesmo tratamento de recusa de tuneMicEncoding.
  async function tuneCameraEncoding(sender: RTCRtpSender) {
    try {
      const parameters = sender.getParameters();
      if (!parameters.encodings?.length) parameters.encodings = [{}];
      const encoding = parameters.encodings[0] as RTCRtpEncodingParameters & { priority?: RTCPriorityType; networkPriority?: RTCPriorityType };
      encoding.maxBitrate = CAMERA_MAX_BITRATE_BPS;
      encoding.maxFramerate = CAMERA_MAX_FRAMERATE;
      encoding.priority = "medium";
      encoding.networkPriority = "medium";
      try { await sender.setParameters(parameters); }
      catch {
        delete encoding.priority;
        delete encoding.networkPriority;
        await sender.setParameters(parameters);
      }
    } catch (error) {
      console.debug("Concord: ajuste do encoder da webcam adiado", error);
    }
  }

  async function stopCamera(renegotiate: boolean) {
    const stream = cameraStreamRef.current;
    if (!stream) return;
    for (const [sessionId, sender] of cameraMeshSendersRef.current) voiceMeshPeersRef.current.get(sessionId)?.removeTrack(sender);
    cameraMeshSendersRef.current.clear();
    cameraStreamRef.current = null;
    const cameraPublication = cameraSfuPublicationRef.current;
    cameraSfuPublicationRef.current = null;
    if (cameraPublication) void sfuSessionRef.current?.unpublish(cameraPublication).catch((error) => console.warn("Concord: falha ao retirar a webcam do SFU", error));
    stream.getTracks().forEach((track) => track.stop());
    setCameraSharing(false);
    if (selectedViewRef.current === "local-camera") selectFallbackSource();
    broadcastWire({ type: "media_state", kind: "camera", active: false, streamId: stream.id, displayName: user.displayName });
    if (localSessionIdRef.current) {
      cameraSignalStateRef.current = { active: false, streamId: stream.id };
      sendSignal({ type: "media_stop", kind: "camera", streamId: stream.id }, "camera_media", buildCameraMediaIntent);
    } else {
      cameraSignalStateRef.current = null;
    }
    if (renegotiate) await Promise.all([...voiceMeshPeersRef.current.keys()].map((sessionId) => renegotiatePeer(sessionId)));
  }

  function setLiveWatch(next: LiveWatchState) {
    liveWatchRef.current = next;
    setLiveWatchState(next);
    if (liveWatchTimerRef.current !== null) window.clearTimeout(liveWatchTimerRef.current);
    liveWatchTimerRef.current = next.phase === "connecting" ? window.setTimeout(handleLiveWatchTimeout, LIVE_WATCH_ATTEMPT_MS) : null;
  }

  function cancelLiveWatch() { if (liveWatchRef.current.phase !== "idle") setLiveWatch(LIVE_WATCH_IDLE); }

  function commitAnnouncedScreens() { setAnnouncedScreens(announcementsRef.current.watchableScreens()); }

  // Tira só o anúncio (e a capa) de algo que não estou assistindo — snapshot do backend que o desmente, linger de
  // quem transmite. O que já assisto só sai por parada explícita, peer_left ou fim da faixa.
  function forgetAnnouncement(item: MediaAnnouncement) {
    if (remoteBroadcastsRef.current.some((broadcast) => broadcast.id === item.id)) return;
    announcementsRef.current.stop(item.id);
    stoppedBroadcastsRef.current.add(item.id);
    commitAnnouncedScreens();
  }

  // signal_ready (com ou sem retomada) e o anúncio guardado no registro de cada sessão: o que o backend tem entra (o
  // mesmo caminho de um sfu_media_state, inclusive a substituição); o que ele desmente sai.
  function applyMediaSnapshot(peers: PeerInfo[]) {
    for (const peer of snapshotReplayOrder(peers)) for (const media of peer.media ?? []) handleWireMessage(JSON.stringify(wireFromSnapshotMedia(media, peer.displayName) satisfies WireMessage), peer.sessionId);
    for (const item of announcementsRef.current.staleAfterSnapshot(peers)) forgetAnnouncement(item);
    const state = liveWatchRef.current;
    if (state.phase === "connecting" && state.request.kind === "screen") endLiveWatchIfScreenGone(state.request.userId);
  }

  // Quem transmite retomou a sessão: o anúncio guardado no backend foi limpo ao entrar em linger.
  function reannounceSfuMedia() {
    const screen = screenStreamRef.current;
    const screenPublication = screenSfuPublicationRef.current;
    if (screen && screenPublication && screenSharingRef.current) sendSfuMediaState(true, screen.id, screenPublication);
    const camera = cameraStreamRef.current;
    if (camera && cameraSfuPublicationRef.current) announceCamera(camera);
  }

  // Quem transmite recebeu pedido de um streamId que não é o atual (republicação, cópia P2P): reanuncia a tela atual,
  // se houver, e diz à sala que aquele acabou. Sem isso o espectador esperava as duas tentativas de 12 s.
  function answerEndedStream(streamId: string) {
    const now = Date.now();
    if (now - (endedStreamAnsweredAtRef.current.get(streamId) ?? -Infinity) < 3_000) return;
    endedStreamAnsweredAtRef.current.set(streamId, now);
    console.warn("Concord: pedido de uma transmissão que já acabou; avisando a sala", streamId);
    const screen = screenStreamRef.current;
    const publication = screenSfuPublicationRef.current;
    if (screen && publication && screenSharingRef.current) sendSfuMediaState(true, screen.id, publication);
    sendSignal({ type: "media_stop", kind: "screen", streamId });
  }

  // "Assistir" de uma tela que não existe mais (parada explícita, ou todas as sessões da pessoa sem tela): erro na hora.
  function endLiveWatchIfScreenGone(userId: string, stopped = false) {
    const state = liveWatchRef.current;
    if (state.phase !== "connecting" || state.request.kind !== "screen" || state.request.userId !== userId || userId === user.id) return false;
    if (fulfillPendingLiveWatch()) return false;
    const presence = [...voicePeerInfoBySessionRef.current.values()].filter((peer) => peer.userId === userId).map((peer) => peer.screenSharing);
    if (!screenSourceGone({ announced: announcementsRef.current.ofUser(userId, "screen").length > 0, receiving: remoteBroadcastsRef.current.some((item) => item.userId === userId && item.kind === "screen"), stopped, presence })) return false;
    setLiveWatch(liveWatchEnded(state));
    return true;
  }

  function liveWatchWaitsFor(userId: string) {
    const state = liveWatchRef.current;
    return state.phase !== "idle" && state.request.kind === "screen" && state.request.userId === userId;
  }

  // Clicou em Assistir: só agora assina no SFU a tela anunciada dessa pessoa.
  function subscribeAnnouncedScreen(userId: string) {
    for (const item of announcementsRef.current.watchableScreens())
      if (item.userId === userId && !remoteBroadcastsRef.current.some((broadcast) => broadcast.id === item.id))
        void subscribeSfuBroadcast(item.sessionId, item.userId, item.streamId, "screen", item.displayName, item.tracks, item.requireEncrypted);
  }

  // Parar de assistir: fecha a assinatura no SFU (para de baixar o vídeo e o áudio) e a tela volta
  // a ser só uma capa com Assistir. Transmissão que chegou direto por P2P só perde o foco.
  function stopWatchingBroadcast(broadcastId: string) {
    if (selectedViewRef.current === broadcastId) selectFallbackSource();
    const item = remoteBroadcastsRef.current.find((broadcast) => broadcast.id === broadcastId);
    const tracks = sfuRemoteTracksRef.current.get(broadcastId);
    if (!item || !tracks || !isWatchableScreen(announcementsRef.current.get(broadcastId))) return;
    sfuRemoteTracksRef.current.delete(broadcastId);
    commitRemoteBroadcasts(remoteBroadcastsRef.current.filter((broadcast) => broadcast.id !== broadcastId));
    item.stream.getTracks().forEach((track) => track.stop());
    const timer = pendingRemoteAudioTimersRef.current.get(broadcastId);
    if (timer !== undefined) window.clearTimeout(timer);
    pendingRemoteAudioTimersRef.current.delete(broadcastId);
    void sfuSessionRef.current?.unsubscribe(tracks).catch((error) => console.warn("Concord: falha ao cancelar a assinatura da transmissão", broadcastId, error));
  }

  // Fechar o palco/o miniplayer: as telas abertas em outra janela continuam (a janela tem o próprio "Parar de assistir").
  function stopWatchingAllScreens() {
    const watched = remoteBroadcastsRef.current.filter((item) => isWatchableScreen(announcementsRef.current.get(item.id))).map((item) => item.id);
    for (const id of screensToStopWatching(watched, openPopoutIds())) stopWatchingBroadcast(id);
  }

  // Abre a fonte pedida assim que ela existir (chamado no pedido, a cada
  // transmissão recebida e na sessão sincronizada). Um pedido que já deu erro
  // ainda abre se a mídia chegar atrasada.
  function fulfillPendingLiveWatch() {
    const state = liveWatchRef.current;
    if (state.phase === "idle") return false;
    const match = matchLiveWatch(state.request, { localUserId: user.id, remote: remoteBroadcastsRef.current, localScreen: Boolean(screenStreamRef.current), localCamera: Boolean(cameraStreamRef.current), sync: Boolean(syncSessionRef.current) });
    if (!match) return false;
    if (state.request.inGrid) { cancelLiveWatch(); return true; } // já está na grade: não amplia
    if (match.type === "sync") selectSyncView();
    else if (match.type === "local") {
      const stream = match.kind === "screen" ? screenStreamRef.current : cameraStreamRef.current;
      if (stream) selectLocalBroadcast(stream, match.kind === "screen" ? "local-screen" : "local-camera");
    } else {
      const remote = remoteBroadcastsRef.current.find((item) => item.id === match.id);
      if (remote) selectBroadcast(remote);
    }
    cancelLiveWatch();
    return true;
  }

  function handleLiveWatchTimeout() {
    liveWatchTimerRef.current = null;
    if (fulfillPendingLiveWatch()) return;
    const { next, action } = liveWatchTimedOut(liveWatchRef.current, Date.now());
    setLiveWatch(next);
    if (action === "retry") requestLiveWatchMedia(next);
  }

  // Segunda tentativa: pede a tela de novo direto por P2P a quem a anunciou
  // (o mesmo fallback de quando a assinatura no SFU falha).
  function requestLiveWatchMedia(state: LiveWatchState) {
    if (state.phase !== "connecting" || state.request.kind !== "screen") return;
    requestMissingScreenAnnouncement(state.request.userId);
    subscribeAnnouncedScreen(state.request.userId);
    for (const item of announcementsRef.current.ofUser(state.request.userId, "screen"))
      if (voicePeerInfoBySessionRef.current.has(item.sessionId)) requestScreenMeshFallback(item.sessionId, item.streamId);
  }

  function requestLiveWatch(userId: string, kind: "screen" | "camera" | "sync", inGrid = false) {
    setLiveSourcePickerOpen(false);
    setPinnedTileId("");
    setLiveWatch(startLiveWatch({ userId, kind, inGrid }, Date.now()));
    if (!fulfillPendingLiveWatch() && kind === "screen" && !endLiveWatchIfScreenGone(userId)) {
      requestMissingScreenAnnouncement(userId);
      subscribeAnnouncedScreen(userId);
    }
  }

  // A pessoa diz transmitir, mas não tenho o anúncio da tela dela (ex.: o de uma sessão antiga dela o substituiu e saiu):
  // pede de novo pela malha. A resposta (`media_state`) assina sozinha, porque o Assistir está esperando por ela.
  function requestMissingScreenAnnouncement(userId: string) {
    if (announcementsRef.current.ofUser(userId, "screen").length) return;
    const sent = sendToUserChannels(userId, JSON.stringify({ type: "media_state_request" } satisfies WireMessage));
    console.warn("Concord: sem o anúncio da tela de quem transmite; pedindo de novo pela malha", userId, `canais ${sent}`);
  }

  function retryLiveWatchNow() {
    setLiveWatch(retryLiveWatch(liveWatchRef.current, Date.now()));
    const state = liveWatchRef.current;
    if (fulfillPendingLiveWatch() || (state.phase === "connecting" && state.request.kind === "screen" && endLiveWatchIfScreenGone(state.request.userId))) return;
    requestLiveWatchMedia(state);
  }

  // O <video> remoto às vezes recusa o play() logo depois de trocar o
  // srcObject (AbortError: a faixa ainda não tem quadro). Tenta de novo quando
  // o primeiro quadro chegar, em vez de ficar parado em preto.
  function toggleStreamDebug() {
    const next = !streamDebug;
    setStreamDebug(next);
    try { localStorage.setItem(STREAM_DEBUG_STORAGE_KEY, next ? "1" : "0"); } catch { /* armazenamento bloqueado: vale só nesta aba */ }
  }

  // getStats() da faixa de vídeo focada, onde quer que ela trafegue: sessão
  // do SFU (tela) ou um dos pares da malha (webcam, fallback P2P da tela).
  async function getStreamTrackStats(track: MediaStreamTrack): Promise<RTCStatsReport | null> {
    const fromSfu = await sfuSessionRef.current?.getTrackStats(track);
    if (fromSfu && readVideoStats(fromSfu.values())) return fromSfu;
    for (const peer of voiceMeshPeersRef.current.values()) {
      try { const report = await peer.getStats(track); if (readVideoStats(report.values())) return report; }
      catch { /* a faixa não passa por este par */ }
    }
    return null;
  }

  function playStreamVideo(video: HTMLVideoElement) {
    void video.play().catch(() => { video.addEventListener("loadeddata", () => { if (video.srcObject) void video.play().catch(() => undefined); }, { once: true }); });
  }

  function getLivePreview(userId: string, kind: "screen" | "camera") {
    if (userId === user.id) return kind === "screen" ? screenStreamRef.current : cameraStreamRef.current;
    return remoteBroadcastsRef.current.find((item) => item.userId === userId && item.kind === kind)?.stream ?? null;
  }

  function getSyncPreview(): SyncPreview | null {
    const session = syncSessionRef.current;
    return session ? { kind: session.kind, mediaUrl: session.mediaUrl, mediaTitle: session.mediaTitle } : null;
  }

  function selectSyncView() {
    if (!syncSessionRef.current) return;
    cancelLiveWatch();
    selectedViewRef.current = "sync";
    setSelectedBroadcastId("sync");
    remoteScreenStreamRef.current = null;
    remoteScreenOwnerRef.current = null;
    const player = videoRef.current;
    if (player) {
      player.volume = screenVolumeRef.current;
      player.muted = screenVolumeRef.current === 0;
      applyPendingSyncState();
      if (!player.muted && syncPlaybackExpected() && player.paused) void player.play().catch(() => setAudioPlaybackBlocked(true));
    }
  }

  function selectLocalBroadcast(stream: MediaStream, sourceId: "local-screen" | "local-camera") {
    cancelLiveWatch();
    selectedViewRef.current = sourceId;
    setSelectedBroadcastId(sourceId);
    remoteScreenStreamRef.current = null;
    remoteScreenOwnerRef.current = null;
    if (streamVideoRef.current) {
      streamVideoRef.current.srcObject = stream;
      streamVideoRef.current.muted = true;
      playStreamVideo(streamVideoRef.current);
    }
    setScreenHasAudio(stream.getAudioTracks().length > 0);
    syncScreenAudios(); // a tela que saiu do player volta para o <audio> dela, se ainda é ouvida
  }

  function selectBroadcast(item: RemoteBroadcast) {
    cancelLiveWatch();
    selectedViewRef.current = item.id;
    setSelectedBroadcastId(item.id);
    remoteScreenStreamRef.current = item.stream;
    remoteScreenOwnerRef.current = item.sessionId;
    if (streamVideoRef.current) {
      streamVideoRef.current.srcObject = item.stream;
      streamVideoRef.current.muted = true;
      playStreamVideo(streamVideoRef.current);
    }
    bindRemoteScreenAudio(item.stream);
    syncScreenAudios(); // a tela que saiu do player volta para o <audio> dela; a nova toca pelo player
  }

  function removeRemoteBroadcast(broadcastId: string) {
    const removed = remoteBroadcastsRef.current.find((item) => item.id === broadcastId);
    if (removed) discardRemoteBroadcastResources(removed);
    else {
      stoppedBroadcastsRef.current.add(broadcastId);
      if (announcementsRef.current.stop(broadcastId)) commitAnnouncedScreens();
      remoteTrackStreamsRef.current.delete(broadcastId);
      const sfuTracks = sfuRemoteTracksRef.current.get(broadcastId);
      if (sfuTracks) sfuSessionRef.current?.forgetSubscription(sfuTracks);
      sfuRemoteTracksRef.current.delete(broadcastId);
    }
    const remaining = remoteBroadcastsRef.current.filter((item) => item.id !== broadcastId);
    commitRemoteBroadcasts(remaining);
    if (selectedViewRef.current === broadcastId) selectFallbackSource();
  }

  function removeRemoteBroadcastsByOwner(sessionId: string, kind: "screen" | "camera", streamId = "") {
    const exactId = streamId ? `${sessionId}:${streamId}` : "";
    // A parada pode chegar pelo WebSocket depois de uma nova transmissão já
    // ter sido anunciada pelo DataChannel. Nesse caso ela só vale para o ID
    // antigo; sem anúncio mais novo, removemos também qualquer faixa congelada
    // do mesmo participante/tipo, mesmo que o navegador tenha trocado o ID.
    const hasNewerAnnouncement = Boolean(exactId) && announcementsRef.current.hasOther(sessionId, kind, exactId);
    const removeEveryOwnedTrack = !exactId || !hasNewerAnnouncement;
    const removedIds = new Set(
      remoteBroadcastsRef.current
        .filter((item) => item.id === exactId || (removeEveryOwnedTrack && item.sessionId === sessionId && item.kind === kind))
        .map((item) => item.id),
    );
    if (exactId) removedIds.add(exactId);
    for (const item of announcementsRef.current.ofSession(sessionId, kind))
      if (item.id === exactId || removeEveryOwnedTrack) removedIds.add(item.id);

    for (const item of remoteBroadcastsRef.current)
      if (removedIds.has(item.id)) discardRemoteBroadcastResources(item);
    if (announcementsRef.current.removeWhere((item) => removedIds.has(item.id)).length) commitAnnouncedScreens();
    for (const id of removedIds) {
      stoppedBroadcastsRef.current.add(id);
      remoteTrackStreamsRef.current.delete(id);
      const sfuTracks = sfuRemoteTracksRef.current.get(id);
      if (sfuTracks) sfuSessionRef.current?.forgetSubscription(sfuTracks);
      sfuRemoteTracksRef.current.delete(id);
    }

    const selectedWasRemoved = removedIds.has(selectedViewRef.current);
    const remaining = remoteBroadcastsRef.current.filter((item) => !removedIds.has(item.id));
    commitRemoteBroadcasts(remaining);
    if (selectedWasRemoved) selectFallbackSource();
    else if (removeEveryOwnedTrack && remoteScreenOwnerRef.current === sessionId && kind === "screen") clearRemoteScreen();
  }

  function discardRemoteBroadcastResources(item: RemoteBroadcast) {
    stoppedBroadcastsRef.current.add(item.id);
    if (announcementsRef.current.stop(item.id)) commitAnnouncedScreens();
    remoteTrackStreamsRef.current.delete(item.id);
    remoteScreenStreamIdsRef.current.delete(item.stream.id);
    const sfuTracks = sfuRemoteTracksRef.current.get(item.id);
    if (sfuTracks) sfuSessionRef.current?.forgetSubscription(sfuTracks);
    sfuRemoteTracksRef.current.delete(item.id);
    item.stream.getTracks().forEach((track) => track.stop());
    const timer = pendingRemoteAudioTimersRef.current.get(item.id);
    if (timer !== undefined) window.clearTimeout(timer);
    pendingRemoteAudioTimersRef.current.delete(item.id);
  }

  function commitRemoteBroadcasts(next: RemoteBroadcast[]) {
    remoteBroadcastsRef.current = next;
    setRemoteBroadcasts(next);
    setReceivingScreen(next.some((item) => item.kind === "screen"));
  }

  function upsertRemoteBroadcast(incoming: RemoteBroadcast) {
    stoppedBroadcastsRef.current.delete(incoming.id);
    const superseded = remoteBroadcastsRef.current.filter((item) => item.id !== incoming.id && item.userId === incoming.userId && item.kind === incoming.kind);
    for (const item of superseded) discardRemoteBroadcastResources(item);
    const next = [...remoteBroadcastsRef.current.filter((item) => item.id !== incoming.id && !superseded.some((old) => old.id === item.id)), incoming];
    const replacesSelected = superseded.some((item) => item.id === selectedViewRef.current);
    commitRemoteBroadcasts(next);
    if (selectedViewRef.current === incoming.id || replacesSelected) selectBroadcast(incoming);
    fulfillPendingLiveWatch();
  }

  function selectFallbackSource() {
    // Encerrar a fonte escolhida nunca rouba o foco para outra transmissão.
    // O usuário volta ao chat e decide explicitamente o que assistir depois.
    selectedViewRef.current = "";
    setSelectedBroadcastId("");
    remoteScreenStreamRef.current = null;
    remoteScreenOwnerRef.current = null;
    if (streamVideoRef.current) streamVideoRef.current.srcObject = null;
    setScreenHasAudio(false);
  }

  // Abrir ou fechar a visão da chamada sempre solta o destaque sem player (Grade é o modo padrão).
  function setCallGrid(open: boolean) { callGridOpenRef.current = open; setCallGridOpen(open); setPinnedTileId(""); }

  // Com a grade aberta, encerrar a fonte ampliada cai de volta na grade (selectFallbackSource
  // só solta o foco); sem ela, volta ao chat como sempre.
  function showCallGrid() { cancelLiveWatch(); selectFallbackSource(); setCallGrid(true); }

  function closeBroadcastPanel() { cancelLiveWatch(); setCallGrid(false); selectFallbackSource(); stopWatchingAllScreens(); }

  // Barra de controles da chamada (embaixo da grade/do player e na tela cheia): mesmas ações do
  // painel do usuário no workspace, nunca um segundo estado de mute.
  function renderCallControls() {
    return <>
      <span className={CALL_BAR_GROUP_CLASS}>
        <span className={CALL_BAR_SPLIT_SLOT_CLASS}>
          <IconButton className={`${CALL_BAR_SPLIT_MAIN_CLASS} ${micMuted ? CALL_BAR_MUTED_CLASS : CALL_BAR_IDLE_ICON_CLASS}`} disabled={outputMuted} aria-pressed={micMuted} aria-label={micMuted ? "Ativar microfone" : "Mutar microfone"} title={outputMuted ? "Ative o áudio antes de ativar o microfone" : (micMuted ? "Ativar microfone" : "Mutar microfone")} onClick={() => onToggleMic?.()}>{micMuted ? <RiMicOffFill key="off" className="h-6 w-6 animate-mute-toggle" /> : <RiMicFill key="on" className="h-6 w-6 animate-mute-toggle" />}</IconButton>
          {onToggleAudioMenu && <IconButton className={CALL_BAR_SPLIT_CARET_CLASS} aria-haspopup="dialog" aria-expanded={audioMenu === "mic"} aria-label="Mais opções de microfone" title="Mais opções de microfone" onClick={() => onToggleAudioMenu("mic", "call")}><RiArrowDownSFill className="h-4 w-4" /></IconButton>}
        </span>
        <span className={CALL_BAR_SPLIT_SLOT_CLASS}>
          <IconButton className={`${CALL_BAR_SPLIT_MAIN_CLASS} ${outputMuted ? CALL_BAR_MUTED_CLASS : CALL_BAR_IDLE_ICON_CLASS}`} aria-pressed={outputMuted} aria-label={outputMuted ? "Ativar som" : "Mutar som"} title={outputMuted ? "Ativar som" : "Mutar som e microfone"} onClick={() => onToggleOutput?.()}>{outputMuted ? <RiVolumeMuteFill key="off" className="h-6 w-6 animate-mute-toggle" /> : <RiHeadphoneFill key="on" className="h-6 w-6 animate-mute-toggle" />}</IconButton>
          {onToggleAudioMenu && <IconButton className={CALL_BAR_SPLIT_CARET_CLASS} aria-haspopup="dialog" aria-expanded={audioMenu === "output"} aria-label="Mais opções de áudio" title="Mais opções de áudio" onClick={() => onToggleAudioMenu("output", "call")}><RiArrowDownSFill className="h-4 w-4" /></IconButton>}
        </span>
        <IconButton className={callBarActionClass(cameraSharing)} disabled={cameraStarting} aria-pressed={cameraSharing} aria-label={cameraSharing ? "Desligar webcam" : "Ligar webcam"} title={cameraSharing ? "Desligar webcam" : "Ligar webcam"} onClick={requestCameraToggle}>{cameraSharing ? <RiVideoOnFill className="h-6 w-6" /> : <RiVideoOffFill className="h-6 w-6" />}</IconButton>
      </span>
      <span className={CALL_BAR_GROUP_CLASS}>
        {/* gargalo estável de quem transmite: bolinha âmbar no próprio botão, a frase no título (o aviso já saiu no toast) */}
        <span className="relative flex">
          <IconButton className={callBarActionClass(screenSharing)} aria-pressed={screenSharing} aria-label={screenSharing ? `Parar transmissão de tela${screenBottleneck ? ` (${SCREEN_BOTTLENECK_NOTICES[screenBottleneck].title})` : ""}` : "Transmitir tela"} title={screenSharing ? (screenBottleneck ? `Parar transmissão de tela — ${SCREEN_BOTTLENECK_NOTICES[screenBottleneck].title}` : "Parar transmissão de tela") : (playerFullscreen ? "Transmitir tela (sai da tela cheia para escolher a fonte)" : "Transmitir tela")} onClick={() => { if (screenSharing) requestScreenShareToggle(); else void runOutsidePlayerFullscreen(requestScreenShareToggle); }}><RiCastFill className="h-6 w-6" /></IconButton>
          {screenSharing && screenBottleneck && <span className="screen-bottleneck-dot pointer-events-none absolute right-1.5 top-1.5 h-2.5 w-2.5 rounded-full bg-warn-400 ring-2 ring-stone-900" aria-hidden="true" />}
        </span>
        <IconButton className={callBarActionClass(Boolean(syncSession))} disabled={!isCurrentVoiceChannel} aria-pressed={Boolean(syncSession)} aria-label={syncSession ? "Encerrar sessão de filme" : "Abrir sessão de filme"} title={isCurrentVoiceChannel ? (syncSession ? "Encerrar sessão sincronizada" : (playerFullscreen ? "Sessão sincronizada (sai da tela cheia para escolher o filme)" : "Sessão sincronizada")) : "Entre na sala exibida para abrir um filme"} onClick={() => { if (syncSessionRef.current) requestSyncSessionToggle(); else void runOutsidePlayerFullscreen(requestSyncSessionToggle); }}><RiMovieFill className="h-6 w-6" /></IconButton>
        {/* "Parar de assistir" mora no controlador da própria transmissão (MediaController), não aqui. */}
        {(onToggleSoundboard || onToggleAudioMenu) && <span className="call-more-root relative flex">
          <IconButton className={callBarActionClass(callMoreOpen || soundboardOpen)} aria-haspopup="menu" aria-expanded={callMoreOpen} aria-label="Mais opções da chamada" title="Mais opções" onClick={() => setCallMoreOpen((open) => !open)}><RiMore2Fill className="h-6 w-6" /></IconButton>
          {callMoreOpen && <div role="menu" aria-label="Mais opções da chamada" className="call-more-menu absolute bottom-full right-0 z-[610] mb-3 grid w-56 origin-bottom-right animate-menu-in gap-0.5 rounded-xl border border-white/10 bg-black p-1.5 shadow-2xl shadow-black/60">
            {onToggleSoundboard && <button type="button" role="menuitem" className={`soundboard-trigger ${CALL_BAR_MENU_ITEM_CLASS}`} aria-haspopup="dialog" aria-expanded={soundboardOpen} onClick={() => { setCallMoreOpen(false); onToggleSoundboard("call"); }}><RiSoundModuleFill className="h-5 w-5 shrink-0" />Sons do soundboard</button>}
            {onToggleAudioMenu && <button type="button" role="menuitem" className={CALL_BAR_MENU_ITEM_CLASS} aria-haspopup="dialog" onClick={() => { setCallMoreOpen(false); onToggleAudioMenu("output", "call"); }}><RiHeadphoneFill className="h-5 w-5 shrink-0" />Opções de áudio</button>}
          </div>}
        </span>}
      </span>
      {onMobileVoiceHangup && <><IconButton className={CALL_BAR_HANGUP_CLASS} aria-label={mobileVoiceHangupTitle ?? "Desconectar"} title={mobileVoiceHangupTitle ?? "Desconectar"} onClick={onMobileVoiceHangup}><RiPhoneFill className="h-6 w-6 rotate-[135deg]" /></IconButton></>}
    </>;
  }

  // Clique num quadradinho da grade, da fileira ou do destaque (Enter/Espaço também). Fonte com player — tela, webcam, sessão ou a
  // capa "Assistir transmissão", que começa a assistir — vai para o player; participante sem webcam fica em destaque sozinho.
  // Clicar de novo no que está em destaque solta e volta à grade.
  function selectCallTile(tile: CallGridTile) {
    if (tile.id === pinnedTile?.id && tile.kind === "participant") { showCallGrid(); return; }
    if (tile.focusId && tile.focusId === selectedViewRef.current) { showCallGrid(); return; }
    if (isConnectedToVoice) setCallGrid(true);
    if (tile.focusId) { focusCallTile(tile.focusId); return; }
    cancelLiveWatch();
    selectFallbackSource();
    setPinnedTileId(tile.id);
  }

  // "Só transmissões" (cabeçalho do palco): liga na grade, mesmo vindo de uma tela ampliada; desliga mostrando todo mundo de novo.
  function toggleStreamsOnly() {
    const next = !streamsOnly;
    cancelLiveWatch();
    setHiddenSplitIds(new Set());
    setStreamsOnly(next);
    if (next) showCallGrid();
  }

  // Põe ou tira uma tela da grade. Tirar para de baixar; o que não tem assinatura para soltar (a minha tela, P2P) só se esconde.
  function toggleSplitStream(tile: CallStreamTile) {
    if (!tile.source.stream) {
      if (tile.source.userId !== splitConnectingUserId) requestLiveWatch(tile.source.userId, "screen", true);
      return;
    }
    const hide = !hiddenSplitIds.has(tile.id);
    if (hide) stopWatchingBroadcast(tile.id);
    const stillReceiving = tile.source.local || remoteBroadcastsRef.current.some((item) => item.id === tile.id);
    setHiddenSplitIds((current) => { const next = new Set(current); if (hide && stillReceiving) next.add(tile.id); else next.delete(tile.id); return next; });
  }

  // Na grade de "Só transmissões", a capa abre ali mesmo; a tela que já toca amplia, como na grade comum.
  function selectGridTile(tile: CallGridTile) {
    if (streamsOnly && tile.kind === "stream" && !tile.source.stream) toggleSplitStream(tile);
    else selectCallTile(tile);
  }

  // Grade → Foco sem nada fixado (botão do cabeçalho e o "+K"): a primeira tela; senão quem falou por último; senão o primeiro
  // participante. Tela ainda não assistida entra como capa — nada é baixado até clicar em Assistir.
  function enterCallFocus() {
    const tile = pickDefaultFocusTile(displayTiles.length ? displayTiles : callTiles, lastSpeakerRef.current);
    if (!tile) return;
    if (tile.kind === "stream" && !tile.source.stream) { setCallGrid(true); setPinnedTileId(tile.id); return; }
    selectCallTile(tile);
  }

  function focusCallTile(focusId: string) {
    if (focusId === "sync") { selectSyncView(); return; }
    if (focusId === "local-screen" || focusId === "local-camera") {
      const stream = focusId === "local-screen" ? screenStreamRef.current : cameraStreamRef.current;
      if (stream) selectLocalBroadcast(stream, focusId);
      return;
    }
    const remote = remoteBroadcastsRef.current.find((item) => item.id === focusId);
    if (remote) { selectBroadcast(remote); return; }
    const announced = announcementsRef.current.get(focusId);
    if (isWatchableScreen(announced)) requestLiveWatch(announced.userId, "screen");
  }

  async function applyPlaybackState(paused: boolean, broadcast = true) {
    screenStreamRef.current?.getTracks().forEach((track) => { track.enabled = !paused; });
    const player = streamVideoRef.current;
    if (paused) player?.pause();
    else if (player?.srcObject) {
      try { await player.play(); }
      catch {
        setPlaybackPaused(true);
        setNotice("O navegador bloqueou a retomada automática. Clique novamente em Retomar vídeo.");
        return;
      }
    }
    setPlaybackPaused(paused);
    if (broadcast) broadcastWire({ type: "playback_state", paused });
    setNotice(paused ? "Votação aprovada: a transmissão P2P foi pausada para todos." : "Transmissão retomada para todos.");
  }

  async function pauseSyncPlaybackFromVote() {
    const session = syncSessionRef.current;
    if (!session) return;
    let position = syncPosition;

    if (session.kind === "youtube") {
      const player = youtubePlayerRef.current;
      position = player?.getCurrentTime() ?? syncPosition;
      if (!session.conductor) lastSyncRef.current = { position, paused: true, at: Date.now() };
      player?.pauseVideo();
      setSyncPosition(position);
    } else {
      const player = videoRef.current;
      position = player?.currentTime ?? syncPosition;
      if (!session.conductor) lastSyncRef.current = { position, paused: true, at: Date.now() };
      player?.pause();
      setSyncPosition(position);
    }
    setSyncPlayerPaused(true);
    if (session.conductor) {
      broadcastWire({ type: "sync_state", id: session.id, positionSeconds: position, paused: true });
      announceSyncStateOverSignaling(true, session, position, true);
    }
    setNotice("Votação aprovada: a sessão sincronizada foi pausada para todos.");
  }

  function requestVote() {
    if (!syncSessionRef.current) return;
    const total = [...voiceMeshChannelsRef.current.values()].filter((item) => item.readyState === "open").length + 1;
    if (total === 1) { void pauseSyncPlaybackFromVote(); return; }
    const next = { id: crypto.randomUUID(), yes: 1, no: 0, choice: "yes" as const, total };
    setVote(next);
    broadcastWire({ type: "vote_request", id: next.id, total });
    setNotice("Votação para pausar a sessão enviada aos participantes.");
  }

  function castVote(choice: VoteChoice) {
    if (!vote || vote.choice) return;
    const next = { ...vote, [choice]: vote[choice] + 1, choice };
    setVote(next);
    broadcastWire({ type: "vote", id: vote.id, choice });
    const required = Math.floor(next.total / 2) + 1;
    if (next.yes >= required) void finishVote(next.id, true);
    else if (next.no > next.total - required) void finishVote(next.id, false);
    setNotice("Seu voto foi enviado.");
  }

  function leaveVoice() {
    cancelLiveWatch();
    signalSocketRef.current?.close(1000, "saindo da sala");
    signalSocketRef.current = null;
    closeVoiceMesh();
    void stopCurrentScreen(false);
    void stopCamera(false);
    if (voiceSuppressorRef.current) disposeVoiceSuppressor();
    else micStreamRef.current?.getTracks().forEach((track) => track.stop());
    micStreamRef.current = null;
    appliedVoiceSettingsRef.current = null;
    stopMicrophoneMeter();
    detachAllSpeakingProbes();
    clearRemoteScreen();
    setMicMuted(false);
    micMutedRef.current = false;
    setVoiceSuppressionMode("off");
    micLevelRef.current = 0;
    onLocalVoiceActivity(0, true);
  }

  function changeMessage(next: string) {
    setMessage(next);
    const match = next.match(/(?:^|\s)@([a-z0-9._-]*)$/i);
    setMentionQuery(match ? match[1].toLowerCase() : null);
    if (typingStopTimerRef.current) window.clearTimeout(typingStopTimerRef.current);
    if (!next.trim()) {
      void api(typingEndpoint, { method: "DELETE" }).catch(() => undefined);
      return;
    }
    if (!readAppPreferences().sendTypingIndicator) return;
    if (Date.now() - lastTypingTouchRef.current > 1000) {
      lastTypingTouchRef.current = Date.now();
      void api(typingEndpoint, { method: "POST" }).catch(() => undefined);
    }
    typingStopTimerRef.current = window.setTimeout(() => void api(typingEndpoint, { method: "DELETE" }).catch(() => undefined), 1800);
  }

  function addEmoji(emoji: EmojiSelection) {
    setMessage((current) => `${current}${emoji.emoji}`);
    window.setTimeout(() => messageInputRef.current?.focus(), 0);
  }

  function resetMediaPicker() {
    setChatMediaTab("gifs");
    setMediaSearch("");
    setGifQuery("");
    setGifResults([]);
    setGifFeatured([]);
    setGifNext("");
    setGifLoading(false);
    setGifError("");
    setGifSubTab("discover");
    setStickerComposerOpen(false);
    setStickerName("");
    setStickerUrl("");
  }

  function closeMediaPicker() {
    setChatToolsOpen(false);
    resetMediaPicker();
  }

  function toggleMediaPicker() {
    if (chatToolsOpen) closeMediaPicker();
    else setChatToolsOpen(true);
  }

  function closeReactionPicker() {
    setReactionPicker(null);
    setReactionTab("emoji");
  }

  function openReactionPicker(messageId: string, target: HTMLButtonElement) {
    if (reactionPicker?.messageId === messageId) { closeReactionPicker(); return; }
    const box = target.getBoundingClientRect();
    const width = Math.min(360, window.innerWidth - 20);
    const estimatedHeight = Math.min(390, window.innerHeight - 20);
    setReactionTab("emoji");
    setReactionPicker({
      messageId,
      left: Math.max(10, Math.min(box.left, window.innerWidth - width - 10)),
      top: Math.max(10, box.bottom + estimatedHeight > window.innerHeight ? box.top - estimatedHeight - 6 : box.bottom + 6),
    });
  }

  async function toggleMessageReaction(messageId: string, kind: "emoji" | "sticker", value: string, closeAfter = false) {
    try {
      const result = await api<{ reactions: MessageReaction[] }>(`${messageEndpoint}/${messageId}/reactions`, { method: "POST", body: JSON.stringify({ kind, value }) });
      setMessages((current) => current.map((item) => item.id === messageId ? { ...item, reactions: result.reactions } : item));
      if (closeAfter) closeReactionPicker();
    } catch (caught) {
      setNotice({ kind: "error", title: caught instanceof Error ? caught.message : "Não foi possível registrar a reação." });
    }
  }

  function startReply(messageToReply: ChatMessage) {
    setEditingMessage(null);
    setEditBody("");
    setReplyingTo(messageToReply);
    window.setTimeout(() => messageInputRef.current?.focus(), 0);
  }

  function startEditing(messageToEdit: ChatMessage) {
    if (!messageToEdit.body) return;
    setReplyingTo(null);
    setEditingMessage(messageToEdit);
    setEditBody(messageToEdit.body);
  }

  function cancelEditing() {
    setEditingMessage(null);
    setEditBody("");
  }

  async function saveEditedMessage(event: FormEvent) {
    event.preventDefault();
    if (!editingMessage || !editBody.trim()) return;
    try {
      const result = await api<{ message: ChatMessage }>(`${messageEndpoint}/${editingMessage.id}`, { method: "PATCH", body: JSON.stringify({ body: editBody.trim() }) });
      setMessages((current) => current.map((item) => item.id === editingMessage.id ? { ...result.message, reactions: item.reactions ?? [] } : item));
      cancelEditing();
    } catch (caught) {
      setNotice({ kind: "error", title: caught instanceof Error ? caught.message : "Não foi possível editar a mensagem." });
    }
  }

  async function loadOlderMessages() {
    const oldest = messages[0];
    if (!oldest || loadingOlder || historyComplete || loadedMessagesEndpoint !== messageEndpoint) return;
    setLoadingOlder(true);
    try {
      const result = await api<{ messages: ChatMessage[] }>(olderPagePath(messageEndpoint, oldest));
      if (messageEndpointRef.current !== messageEndpoint) return;
      const log = chatLogRef.current;
      if (log && result.messages.length) olderPageAnchorRef.current = { height: log.scrollHeight, top: log.scrollTop };
      setMessages((current) => prependOlderPage(current, result.messages));
      setHistoryComplete(result.messages.length < MESSAGE_PAGE_SIZE);
    } catch (caught) {
      setNotice({ kind: "error", title: caught instanceof Error ? caught.message : "Não foi possível carregar as mensagens anteriores." });
    } finally { setLoadingOlder(false); }
  }

  function handleChatScroll() {
    const log = chatLogRef.current;
    if (log) chatPinnedToEndRef.current = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
  }

  async function confirmRemoval() {
    if (!pendingRemoval || removing) return;
    setRemoving(true);
    try {
      if (pendingRemoval.kind === "message") {
        const { id } = pendingRemoval.message;
        await api<void>(`${messageEndpoint}/${id}`, { method: "DELETE" });
        setMessages((current) => current.filter((item) => item.id !== id).map((item) => item.replyTo?.id === id ? { ...item, replyTo: null } : item));
        if (editingMessage?.id === id) cancelEditing();
        if (replyingTo?.id === id) setReplyingTo(null);
      } else {
        const { id } = pendingRemoval.sticker;
        await api<void>(`/api/stickers/${id}`, { method: "DELETE" });
        setStickers((current) => current.filter((item) => item.id !== id));
      }
      setPendingRemoval(null);
    } catch (caught) {
      setNotice({ kind: "error", title: caught instanceof Error ? caught.message : "Não foi possível apagar." });
    } finally { setRemoving(false); }
  }

  function focusReferencedMessage(messageId: string) {
    const target = document.getElementById(`message-${messageId}`);
    if (!target) { setNotice(historyComplete ? "Essa mensagem não está mais na conversa." : "Essa mensagem é mais antiga. Carregue as anteriores no começo da conversa."); return; }
    target.scrollIntoView({ behavior: "smooth", block: "center" });
    target.classList.add("message-highlight");
    window.setTimeout(() => target.classList.remove("message-highlight"), 1400);
  }

  function insertMention(candidate: MentionCandidate) {
    setMessage((current) => current.replace(/(^|\s)@[a-z0-9._-]*$/i, `$1@${candidate.username} `));
    setMentionQuery(null);
    setMentionCandidates([]);
    window.setTimeout(() => messageInputRef.current?.focus(), 0);
  }

  async function sendMessage(event: FormEvent) {
    event.preventDefault();
    if (sendingMessage) return;
    const typed = message.trim();
    let text = readAppPreferences().convertEmoticons ? convertEmoticons(typed) : typed;
    if (pendingAttachments.some((item) => item.status === "uploading")) { setNotice("Espere os anexos terminarem de carregar…"); return; }
    const ready = pendingAttachments.filter((item): item is PendingAttachment & { url: string } => item.status === "ready" && Boolean(item.url));
    if (!text && !ready.length) return;
    setSendingMessage(true);
    try {
      const media: OutgoingMedia[] = ready.map((item) => ({ url: item.url, mediaKind: outgoingMediaKind(item.kind, item.url) }));
      // acima do limite o texto vai como mensagem.txt em vez de ser recusado (como no Discord/Fluxer)
      if (messageBecomesFile(text)) { media.push({ url: await uploadChatFile(textAttachmentFile(text)), mediaKind: "file" }); text = ""; }
      let replyTo = replyingTo?.id ?? null;
      for (const outgoing of planOutgoingMessages(text, media)) {
        const result = await api<{ message: ChatMessage }>(messageEndpoint, { method: "POST", body: JSON.stringify({ ...outgoing, replyToMessageId: replyTo }) });
        replyTo = null;
        knownMessageIdsRef.current?.add(result.message.id);
        setMessages((current) => [...current.filter((item) => item.id !== result.message.id), result.message]);
        // enviado: o anexo sai da fila na hora (falha no meio deixa só o que faltou para tentar de novo)
        const sent = ready.find((item) => item.url === outgoing.mediaUrl);
        if (sent) removePendingAttachment(sent.id);
      }
      setMessage("");
      void api(typingEndpoint, { method: "DELETE" }).catch(() => undefined);
      setMentionQuery(null);
      setMentionCandidates([]);
      setReplyingTo(null);
      closeMediaPicker();
    } catch (caught) { setNotice({ kind: "error", title: caught instanceof Error && caught.message ? caught.message : "Não foi possível enviar a mensagem ao servidor." }); }
    finally { setSendingMessage(false); }
  }

  async function uploadChatFile(file: File) {
    const form = new FormData();
    form.append("file", file);
    const result = await api<{ media: { url: string; contentType: string; size: number } }>("/api/media/upload", { method: "POST", body: form });
    persistedMediaUrlsRef.current.add(result.media.url);
    return result.media.url;
  }

  /* Põe um arquivo na fila de anexos e já sobe ao R2; a miniatura aparece na hora com o carregando por cima. */
  function addPendingAttachment(file: File, kind: PendingAttachmentKind) {
    if (kind === "text" && file.size > MAX_TEXT_ATTACHMENT_BYTES) { setNotice({ kind: "error", title: "O texto passa de 1 MB.", description: "Divida em partes menores para enviar." }); return; }
    if (pendingAttachmentIdsRef.current.size >= MAX_PENDING_ATTACHMENTS) { setNotice({ kind: "error", title: `Dá para anexar até ${MAX_PENDING_ATTACHMENTS} arquivos por vez.` }); return; }
    const id = crypto.randomUUID();
    pendingAttachmentIdsRef.current.add(id);
    const previewUrl = kind === "image" ? createAttachmentPreview(file) : null;
    if (previewUrl) attachmentPreviewUrlsRef.current.add(previewUrl);
    setPendingAttachments((current) => [...current, { id, kind, name: file.name || (kind === "text" ? "mensagem.txt" : "imagem"), size: file.size, previewUrl, status: "uploading", url: null }]);
    void uploadChatFile(file).then(
      (url) => setPendingAttachments((current) => current.map((item) => item.id === id ? { ...item, status: "ready", url } : item)),
      (caught) => {
        setPendingAttachments((current) => current.map((item) => item.id === id ? { ...item, status: "failed" } : item));
        setNotice({ kind: "error", title: caught instanceof Error ? caught.message : "Não foi possível enviar o arquivo." });
      },
    );
  }

  function removePendingAttachment(id: string) {
    pendingAttachmentIdsRef.current.delete(id);
    setPendingAttachments((current) => {
      const removed = current.find((item) => item.id === id);
      if (removed?.previewUrl) { revokeAttachmentPreview(removed.previewUrl); attachmentPreviewUrlsRef.current.delete(removed.previewUrl); }
      return current.filter((item) => item.id !== id);
    });
  }

  function clearRecordingResources() {
    if (recordingTimerRef.current) window.clearInterval(recordingTimerRef.current);
    recordingTimerRef.current = null;
    recordingStreamRef.current?.getTracks().forEach((track) => track.stop());
    recordingStreamRef.current = null;
    recorderRef.current = null;
    setRecordingAudio(false);
  }

  async function persistAudioMessage(file: File) {
    setMediaUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const uploaded = await api<{ media: { url: string; contentType: string; size: number } }>("/api/media/upload", { method: "POST", body: form });
      const result = await api<{ message: ChatMessage }>(messageEndpoint, { method: "POST", body: JSON.stringify({ body: "", mediaUrl: uploaded.media.url, mediaKind: "audio", replyToMessageId: replyingTo?.id ?? null }) });
      knownMessageIdsRef.current?.add(result.message.id);
      setMessages((current) => [...current.filter((item) => item.id !== result.message.id), result.message]);
      setReplyingTo(null);
      setNotice(`Áudio enviado (${Math.max(1, Math.round(uploaded.media.size / 1024))} KB).`);
    } catch (caught) {
      setNotice({ kind: "error", title: caught instanceof Error ? caught.message : "Não foi possível enviar o áudio." });
    } finally { setMediaUploading(false); }
  }

  async function startAudioRecording() {
    if (recordingAudio || mediaUploading) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setNotice("Este navegador não oferece gravação de áudio compatível.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 }, video: false });
      const mimeType = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/webm"].find((type) => MediaRecorder.isTypeSupported(type)) ?? "";
      const recorder = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 24_000 });
      recordingStreamRef.current = stream;
      recorderRef.current = recorder;
      recordingChunksRef.current = [];
      cancelRecordingRef.current = false;
      setRecordingSeconds(0);
      setRecordingAudio(true);
      recorder.ondataavailable = (event) => { if (event.data.size) recordingChunksRef.current.push(event.data); };
      recorder.onstop = () => {
        const cancelled = cancelRecordingRef.current;
        const type = recorder.mimeType || mimeType || "audio/webm";
        const blob = new Blob(recordingChunksRef.current, { type });
        recordingChunksRef.current = [];
        clearRecordingResources();
        if (!cancelled && blob.size > 0) {
          const extension = type.includes("ogg") ? "ogg" : "webm";
          void persistAudioMessage(new File([blob], `voz-${Date.now()}.${extension}`, { type }));
        }
      };
      recorder.start(1000);
      recordingTimerRef.current = window.setInterval(() => setRecordingSeconds((current) => {
        const next = current + 1;
        if (next >= 120) window.setTimeout(() => stopAudioRecording(false), 0);
        return Math.min(120, next);
      }), 1000);
    } catch (caught) {
      clearRecordingResources();
      setNotice(caught instanceof Error && caught.name === "NotAllowedError" ? "Permissão do microfone negada para gravar a mensagem." : "Não foi possível iniciar a gravação.");
    }
  }

  function stopAudioRecording(cancel: boolean) {
    cancelRecordingRef.current = cancel;
    const recorder = recorderRef.current;
    if (recorder?.state === "recording") recorder.stop();
    else clearRecordingResources();
  }

  async function sendSticker(sticker: UserSticker) {
    try {
      const persistedUrl = await persistMediaUrl(sticker.url);
      const result = await api<{ message: ChatMessage }>(messageEndpoint, { method: "POST", body: JSON.stringify({ body: "", mediaUrl: persistedUrl, mediaKind: "sticker", replyToMessageId: replyingTo?.id ?? null }) });
      knownMessageIdsRef.current?.add(result.message.id);
      setMessages((current) => [...current.filter((item) => item.id !== result.message.id), result.message]);
      setReplyingTo(null);
      closeMediaPicker();
    } catch { setNotice("Não foi possível enviar a figurinha."); }
  }

  async function sendGif(gif: GifResult) {
    if (mediaUploading) return;
    setMediaUploading(true);
    try {
      const persistedUrl = await persistMediaUrl(gif.url);
      const result = await api<{ message: ChatMessage }>(messageEndpoint, { method: "POST", body: JSON.stringify({ body: "", mediaUrl: persistedUrl, mediaKind: "gif", replyToMessageId: replyingTo?.id ?? null }) });
      knownMessageIdsRef.current?.add(result.message.id);
      setMessages((current) => [...current.filter((item) => item.id !== result.message.id), result.message]);
      setReplyingTo(null);
      closeMediaPicker();
    } catch (caught) {
      setNotice({ kind: "error", title: caught instanceof Error ? caught.message : "Não foi possível enviar o GIF." });
    } finally { setMediaUploading(false); }
  }

  function isGifFavorite(id: string) { return gifFavorites.some((item) => item.id === id); }
  function toggleGifFavorite(gif: GifResult) { setGifFavorites((current) => current.some((item) => item.id === gif.id) ? current.filter((item) => item.id !== gif.id) : [gif, ...current]); }

  async function loadMoreGifs() {
    const query = gifQuery.trim();
    if (query.length < 2 || !gifNext || gifLoading) return;
    setGifLoading(true);
    setGifError("");
    try {
      const result = await api<{ results: GifResult[]; next?: string }>(`/api/gifs/search?q=${encodeURIComponent(query)}&pos=${encodeURIComponent(gifNext)}`);
      setGifResults((current) => [...current, ...result.results.filter((item) => !current.some((existing) => existing.id === item.id))]);
      setGifNext(result.next ?? "");
    } catch (caught) {
      setGifError(caught instanceof Error ? caught.message : "Não foi possível carregar mais GIFs.");
    } finally { setGifLoading(false); }
  }

  async function addSticker() {
    try {
      const persistedUrl = await persistMediaUrl(stickerUrl.trim());
      const result = await api<{ sticker: UserSticker }>("/api/stickers", { method: "POST", body: JSON.stringify({ name: stickerName, url: persistedUrl }) });
      setStickers((current) => [...current, result.sticker]);
      setStickerName("");
      setStickerUrl("");
      setStickerComposerOpen(false);
    } catch { setNotice("Use um nome e uma URL HTTPS válida para a figurinha."); }
  }

  async function uploadMedia(file: File, target: "message" | "sticker") {
    if (!file || mediaUploading) return;
    setMediaUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const result = await api<{ media: { url: string; contentType: string; size: number } }>("/api/media/upload", { method: "POST", body: form });
      persistedMediaUrlsRef.current.add(result.media.url);
      if (target === "sticker") setStickerUrl(result.media.url);
      setNotice("Arquivo salvo no armazenamento CDN do Dispeak.");
    } catch (caught) {
      setNotice({ kind: "error", title: caught instanceof Error ? caught.message : "Não foi possível enviar o arquivo." });
    } finally { setMediaUploading(false); }
  }

  /* Colar (Ctrl+V), arrastar ou escolher arquivos: todas as imagens (e .txt) entram na fila de anexos com prévia. */
  function attachDroppedFiles(files: FileList | File[] | null | undefined) {
    const list = Array.from(files ?? []);
    if (!list.length || recordingAudio) return;
    const accepted = list.filter((file) => isAttachableImage(file) || isTextFile(file));
    for (const file of accepted) addPendingAttachment(file, isAttachableImage(file) ? "image" : "text");
    if (accepted.length < list.length) setNotice({ kind: "error", title: "Só dá para anexar imagem PNG, JPG, GIF, WebP ou AVIF, ou texto .txt." });
  }

  function hasDraggedFiles(event: React.DragEvent) { return Array.from(event.dataTransfer?.types ?? []).includes("Files"); }

  function handleChatDragEnter(event: React.DragEvent) {
    if (!hasDraggedFiles(event)) return;
    attachDragDepthRef.current += 1;
    setAttachDragging(true);
  }

  function handleChatDragLeave(event: React.DragEvent) {
    if (!hasDraggedFiles(event)) return;
    attachDragDepthRef.current = Math.max(0, attachDragDepthRef.current - 1);
    if (attachDragDepthRef.current === 0) setAttachDragging(false);
  }

  function handleChatDrop(event: React.DragEvent) {
    if (!hasDraggedFiles(event)) return;
    event.preventDefault();
    attachDragDepthRef.current = 0;
    setAttachDragging(false);
    attachDroppedFiles(event.dataTransfer.files);
  }

  function handleComposerPaste(event: React.ClipboardEvent<HTMLInputElement>) {
    const pasted = event.clipboardData.getData("text/plain");
    // texto longo demais para o campo: vira mensagem.txt na fila (o campo cortaria e perderia as quebras de linha)
    if (pasted && pasteBecomesFile(message, pasted)) { event.preventDefault(); addPendingAttachment(textAttachmentFile(pasted), "text"); return; }
    // alguns apps (navegador "copiar imagem", recorte do Windows) só expõem a imagem em `items`, não em `files`
    const files = event.clipboardData.files.length > 0
      ? Array.from(event.clipboardData.files)
      : Array.from(event.clipboardData.items ?? []).filter((item) => item.kind === "file").map((item) => item.getAsFile()).filter((file): file is File => file !== null);
    if (files.length === 0 || pasted) return;
    event.preventDefault();
    attachDroppedFiles(files);
  }

  async function persistMediaUrl(url: string) {
    if (persistedMediaUrlsRef.current.has(url) || (mediaCdnUrl() && url.startsWith(`${mediaCdnUrl()}/`))) return url;
    const result = await api<{ media: { url: string; contentType: string; size: number } }>("/api/media/import", { method: "POST", body: JSON.stringify({ url }) });
    persistedMediaUrlsRef.current.add(result.media.url);
    return result.media.url;
  }

  return (
    <div className="chat-first-shell relative flex h-full min-h-0 flex-col overflow-hidden" onDragEnter={handleChatDragEnter} onDragLeave={handleChatDragLeave} onDragOver={(event) => { if (hasDraggedFiles(event)) event.preventDefault(); }} onDrop={handleChatDrop}>
      {attachDragging && <div className="pointer-events-none absolute inset-0 z-[500] grid place-items-center bg-white/90 p-6 dark:bg-stone-900/90" aria-hidden="true"><div className="grid w-full max-w-sm justify-items-center gap-2 rounded-2xl border-2 border-dashed border-brand-500 px-6 py-10 text-center"><RiAttachmentFill className="h-8 w-8 text-brand-600 dark:text-brand-300" /><b className="text-base font-semibold text-stone-900 dark:text-stone-50">Solte para anexar</b><small className="text-sm text-stone-500 dark:text-stone-400">Imagem PNG, JPG, GIF, WebP ou AVIF.</small></div></div>}
      {/* cabeçalho em 49px (48 + borda), padding 8 8 8 16 — mesma régua do cabeçalho da coluna de canais */}
      {messageScope === "direct" ? <section className="flex h-[49px] shrink-0 items-center gap-3 border-b border-stone-200 bg-white py-2 pl-4 pr-2 leading-5 shadow-sm dark:border-stone-900 dark:bg-stone-800" aria-label={`Cabeçalho da conversa com ${directPeerName ?? channel.name}`} hidden={broadcastActive}>
        {navigationSlot}
        <div className="flex min-w-0 flex-1 items-center gap-2"><PresenceRing status={directPeerPresence} dotClassName="!h-3 !w-3 dark:!ring-stone-800"><ProfileAvatar name={directPeerName ?? channel.name} url={directPeerId ? authorDirectory?.get(directPeerId)?.avatarUrl : undefined} accent={directPeerId ? authorDirectory?.get(directPeerId)?.accentColor : undefined} size="sm" /></PresenceRing><span className="min-w-0"><b className="block truncate text-sm leading-4">{directPeerName ?? channel.name}</b><small className="block text-xs leading-4 text-stone-500 dark:text-stone-400">{PRESENCE_LABELS[directPeerPresence]}</small></span></div>
        <nav className="flex shrink-0 items-center gap-2" aria-label={`Ações da conversa com ${directPeerName ?? channel.name}`}>
          {liveSourceTrigger}
          {callGridTrigger}
          {onStartPrivateCall && <IconButton onClick={onStartPrivateCall} aria-label={`Ligar para ${directPeerName ?? channel.name}`} title="Iniciar ligação privada" size="sm"><RiPhoneFill className="h-5 w-5" /></IconButton>}
          <IconButton className="profile-open-button" onClick={(event) => { if (!directPeerId) { setNotice(`Conversa privada com ${directPeerName ?? channel.name}.`); return; } const box = event.currentTarget.getBoundingClientRect(); onOpenProfile?.(directPeerId, { left: box.left, right: box.right, top: box.top, bottom: box.bottom }); }} aria-label="Ver informações do amigo" title="Informações do amigo" size="sm"><RiAccountCircleFill className="h-5 w-5" /></IconButton>
        </nav>
        <label className="relative hidden sm:block"><span className="visually-hidden">Buscar nesta conversa</span><RiSearchFill className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" /><input className="w-40 rounded-lg border border-stone-300 bg-white py-1.5 pl-8 pr-2.5 text-xs focus-visible:border-brand-500 dark:border-stone-700 dark:bg-stone-900" value={messageSearch} onChange={(event) => setMessageSearch(event.target.value)} placeholder={`Buscar ${directPeerName ?? channel.name}`} /></label>
        {headerActions}
      </section> : <section className="flex h-[49px] shrink-0 items-center gap-3 border-b border-stone-200 bg-white py-2 pl-4 pr-2 leading-5 shadow-sm dark:border-stone-900 dark:bg-stone-800" aria-label={`Cabeçalho de ${channel.kind === "text" ? "#" : ""}${channel.name}`} hidden={broadcastActive}>
        {navigationSlot}
        <div className="flex min-w-0 flex-1 items-center gap-2"><span aria-hidden="true" className="shrink-0 text-stone-400 dark:text-stone-500">{channel.kind === "text" ? <RiHashtag className="h-5 w-5" /> : <RiVolumeUpFill className="h-5 w-5" />}</span><h1 className="truncate text-base font-medium leading-5 text-stone-900 dark:text-stone-50">{channel.name}</h1>{channelTopic && <><span className="hidden h-5 w-px shrink-0 bg-stone-300 md:block dark:bg-stone-600" aria-hidden="true" /><p className="hidden min-w-0 truncate text-xs text-stone-500 md:block dark:text-stone-400" data-tooltip={channelTopic}>{channelTopic}</p></>}</div>
        <div className="flex shrink-0 items-center gap-2">
          {liveSourceTrigger}
          {callGridTrigger}
          {audioPlaybackBlocked && <Button size="sm" variant="primary" onClick={() => void playRemoteAudio()}>Ativar áudio</Button>}
          {onOpenMembers && <IconButton active={membersPanelOpen} onClick={onOpenMembers} aria-expanded={membersPanelOpen} aria-controls="server-members-panel" aria-label="Ver membros do servidor" title="Membros do servidor" size="sm"><RiGroupFill className="h-5 w-5" /></IconButton>}
          {headerActions}
        </div>
      </section>}
      {liveSourcePickerOpen && <aside className="live-source-picker absolute right-3 top-16 z-[600] animate-menu-in origin-top-right w-[min(340px,calc(100vw-20px))] overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-2xl dark:border-stone-700 dark:bg-stone-900" role="dialog" aria-label="Fontes ao vivo nesta sala">
        <header className="relative overflow-hidden bg-brand-700 px-4 py-3 text-white">
          <div className="absolute inset-0 bg-gradient-to-r from-black/5 via-black/20 to-black/45" />
          <span className="relative"><small className="block text-xs font-bold text-white/70">Ao vivo nesta sala</small><b className="text-sm">Escolha o que assistir</b></span>
        </header>
        <div className="thin-scroll grid max-h-[min(420px,calc(100dvh-96px))] gap-2 overflow-y-auto p-3">
          {syncSession && <section className="grid min-w-0 gap-2.5 rounded-xl border border-stone-200 p-2.5 dark:border-stone-700 dark:bg-white/[0.03]">
            <SourceTile className="w-full" label={syncSession.mediaTitle} selected={false} onSelect={() => { selectSyncView(); setLiveSourcePickerOpen(false); }} />
            <div className="flex min-w-0 items-center gap-2.5"><span className="min-w-0 flex-1"><b className="block truncate text-xs">{syncSession.mediaTitle}</b><small className="mt-0.5 block text-xs text-stone-500 dark:text-stone-400">Sessão sincronizada</small></span><Button className="shrink-0" size="sm" variant="primary" onClick={() => { selectSyncView(); setLiveSourcePickerOpen(false); }}><RiPlayFill className="h-3.5 w-3.5" /> Assistir</Button></div>
          </section>}
          {remoteBroadcasts.map((item) => <section className="grid min-w-0 gap-2.5 rounded-xl border border-stone-200 p-2.5 dark:border-stone-700 dark:bg-white/[0.03]" key={item.id}>
            <MediaTile className="w-full" stream={item.stream} label={item.displayName} kind={item.kind} selected={false} onSelect={() => { selectBroadcast(item); setLiveSourcePickerOpen(false); }} />
            <div className="flex min-w-0 items-center gap-2.5"><span className="min-w-0 flex-1"><b className="block truncate text-xs">{item.displayName}</b><small className="mt-0.5 block text-xs text-stone-500 dark:text-stone-400">{item.kind === "screen" ? "Transmissão de tela" : "Webcam ao vivo"}</small></span><Button className="shrink-0" size="sm" variant="primary" onClick={() => { selectBroadcast(item); setLiveSourcePickerOpen(false); }}><RiPlayFill className="h-3.5 w-3.5" /> Assistir</Button></div>
          </section>)}
          {unwatchedScreens.map((item) => <section className="grid min-w-0 gap-2.5 rounded-xl border border-stone-200 p-2.5 dark:border-stone-700 dark:bg-white/[0.03]" key={item.id}>
            <button type="button" className="relative grid aspect-video w-full place-content-center justify-items-center gap-1.5 overflow-hidden rounded-lg bg-stone-900 text-stone-300 hover:text-white" aria-label={`Assistir a tela de ${item.displayName}`} onClick={() => { requestLiveWatch(item.userId, "screen"); setLiveSourcePickerOpen(false); }}><RiCastFill className="h-6 w-6" /><span className="text-xs font-medium">Clique para assistir</span><span className="absolute left-2 top-2 rounded-md bg-danger-600 px-1.5 py-0.5 text-xs font-bold leading-4 text-white">Ao vivo</span></button>
            <div className="flex min-w-0 items-center gap-2.5"><span className="min-w-0 flex-1"><b className="block truncate text-xs">{item.displayName}</b><small className="mt-0.5 block text-xs text-stone-500 dark:text-stone-400">Transmissão de tela</small></span><Button className="shrink-0" size="sm" variant="primary" onClick={() => { requestLiveWatch(item.userId, "screen"); setLiveSourcePickerOpen(false); }}><RiPlayFill className="h-3.5 w-3.5" /> Assistir</Button></div>
          </section>)}
          {isConnectedToVoice && callTiles.length > 0 && <Button size="sm" variant="secondary" className="w-full" onClick={() => { setCallGrid(true); setLiveSourcePickerOpen(false); }}><RiLayoutGridFill className="h-3.5 w-3.5" /> Ver tudo em grade</Button>}
        </div>
      </aside>}
      <main className={`chat-first-content flex min-h-0 flex-1 flex-col overflow-hidden ${broadcastActive ? "has-broadcast" : ""} ${broadcastActive && chatOpenDuringBroadcast ? "md:grid md:grid-cols-[minmax(0,1fr)_360px] md:grid-rows-1" : ""}`} id="top" aria-label={messageScope === "direct" ? `Conversa com ${directPeerName ?? channel.name}` : `Sala ${channel.name}`}>
        {/* Palco da chamada: escuro nos dois temas (é superfície de vídeo), cabeçalho sobreposto no topo
            (ícone + nome da sala; à direita convidar, membros, chat como painel lateral de 360 e fechar), grade centralizada
            e a barra de controles embaixo. Com transmissão/webcam na tela, cabeçalho e barra somem após 3 s sem mexer o mouse. */}
        <section ref={stageRef} className={`broadcast-panel call-stage relative flex min-h-0 flex-col gap-2 bg-black px-2 pb-2 pt-14 ${broadcastActive && chatOpenDuringBroadcast ? "flex-none md:h-full md:min-h-0" : "flex-1"}`} hidden={!broadcastActive} onPointerMove={revealCallStage} onPointerLeave={hideCallStageOnLeave} onPointerDown={revealCallStage} onFocusCapture={revealCallStage} aria-label={messageScope === "direct" ? `Chamada com ${directPeerName ?? channel.name}` : `Chamada em ${channel.name}`}>
          <header className={`call-stage-header absolute inset-x-0 top-0 z-[8] flex h-12 items-center gap-2 bg-gradient-to-b from-black/75 via-black/40 to-transparent pl-4 pr-2 text-stone-100 ${STAGE_CHROME_MOTION} ${callStageHidden ? "pointer-events-none -translate-y-3 opacity-0" : "opacity-100"}`}>
            <span className={`flex shrink-0 items-center [&_button]:!text-stone-300 [&_button:hover]:!bg-white/10 [&_button:hover]:!text-white`}>{navigationSlot}</span>
            <span aria-hidden="true" className="shrink-0 text-stone-400">{messageScope === "direct" ? <RiPhoneFill className="h-5 w-5" /> : channel.kind === "text" ? <RiHashtag className="h-5 w-5" /> : <RiVolumeUpFill className="h-5 w-5" />}</span>
            <h2 className="min-w-0 truncate text-base font-semibold leading-5 text-white">{messageScope === "direct" ? directPeerName ?? channel.name : channel.name}</h2>
            <span className="hidden h-5 w-px shrink-0 bg-white/20 md:block" aria-hidden="true" />
            <p className="hidden min-w-0 truncate text-sm text-stone-400 md:block">{callGridActive && streamsOnly ? "Só transmissões" : callGridActive ? `${callParticipants.length} ${callParticipants.length === 1 ? "pessoa" : "pessoas"} na chamada` : pinnedTile ? (pinnedTile.kind === "participant" ? `${pinnedTile.participant.displayName} em destaque` : pinnedTile.kind === "stream" ? `${pinnedTile.source.displayName} — tela` : "Sessão sincronizada") : viewingSyncSession ? (syncSession?.conductor ? "Sessão sincronizada · você conduz" : "Sessão sincronizada") : selectedRemoteBroadcast ? `${selectedRemoteBroadcast.displayName} — ${selectedRemoteBroadcast.kind === "screen" ? "tela" : "webcam"}` : "Transmissão ao vivo"}</p>
            {!callGridActive && <StreamViewersBadge viewers={focusedScreenViewers} className="shrink-0" />}
            <div className="ml-auto flex shrink-0 items-center gap-2">
              {audioPlaybackBlocked && <Button size="sm" variant="primary" onClick={() => void playRemoteAudio()}>Ativar áudio</Button>}
              {(focusedBroadcast || pinnedTile) && callTiles.length > 1 && <IconButton size="sm" className={STAGE_HEADER_BUTTON_CLASS} onClick={showCallGrid} aria-label="Ver em grade" title="Ver em grade (Esc)"><RiLayoutGridFill className="h-5 w-5" /></IconButton>}
              {isConnectedToVoice && !liveWatchActive && (streamsOnly || splitView.screens.length > 0) && <IconButton size="sm" active={streamsOnly} className={STAGE_HEADER_BUTTON_CLASS} aria-pressed={streamsOnly} onClick={toggleStreamsOnly} aria-label="Só transmissões" title={streamsOnly ? "Mostrar todo mundo" : "Só transmissões: escolha quais ver lado a lado"}><RiLayoutColumnFill className="h-5 w-5" /></IconButton>}
              {callGridActive && callTiles.length > 1 && (!streamsOnly || gridTiles.length > 0) && <IconButton size="sm" className={STAGE_HEADER_BUTTON_CLASS} onClick={enterCallFocus} aria-label="Modo foco" title="Modo foco: um em destaque e os outros embaixo"><RiLayoutTop2Fill className="h-5 w-5" /></IconButton>}
              <IconButton size="sm" active={chatOpenDuringBroadcast} className={STAGE_HEADER_BUTTON_CLASS} aria-pressed={chatOpenDuringBroadcast} onClick={() => setChatOpenDuringBroadcast((open) => !open)} aria-label={chatOpenDuringBroadcast ? "Ocultar chat" : "Abrir chat"} title={chatOpenDuringBroadcast ? "Ocultar chat" : "Abrir chat"}><RiChat3Fill className="h-5 w-5" /></IconButton>
              <IconButton size="sm" className={STAGE_HEADER_BUTTON_CLASS} onClick={closeBroadcastPanel} aria-label={callGridActive || pinnedTile ? "Fechar grade da chamada" : "Fechar player ao vivo"} title={callGridActive || pinnedTile ? "Fechar painel" : "Fechar player"}><RiCollapseDiagonalFill className="h-5 w-5" /></IconButton>
              <StageMenu triggerClassName={STAGE_HEADER_BUTTON_CLASS} items={[
                ...(onInviteToCall ? [{ id: "invite", label: "Convidar para a sala de voz", icon: <RiUserAddFill />, onSelect: onInviteToCall }] : []),
                ...(onOpenMembers ? [{ id: "members", label: "Membros do servidor", icon: <RiGroupFill />, checked: membersPanelOpen, onSelect: onOpenMembers }] : []),
                ...(focusedStreamTrack !== null ? [{ id: "stream-debug", label: "Depuração da transmissão", icon: <RiPulseFill />, checked: streamDebug, onSelect: toggleStreamDebug }] : []),
                ...(stageMenuItems ?? []),
              ]} />
            </div>
          </header>
          <div ref={playerShellRef} className="player-shell relative min-h-[340px] flex-1 overflow-hidden rounded-xl bg-black" hidden={callGridActive}>
            <video
              ref={videoRef}
              autoPlay={false}
              playsInline
              muted={screenVolume === 0 || !viewingSyncSession}
              controls={false}
              className={`absolute inset-0 h-full w-full object-contain opacity-0 transition-opacity ${viewingSyncSession && syncSession?.kind !== "youtube" ? "opacity-100" : ""}`}
              onClick={unlockFollowerPlayback}
              onPlay={handleSyncPlay}
              onPause={handleSyncPause}
              onSeeked={handleSyncSeeked}
              onTimeUpdate={() => { if (syncSessionRef.current?.conductor) setSyncPosition(videoRef.current?.currentTime ?? 0); else correctSyncDrift(); }}
              onLoadedMetadata={handleSyncMetadata}
              onDurationChange={handleSyncMetadata}
              onCanPlay={handleSyncCanPlay}
              onEnded={handleSyncEnded}
              onError={handleSyncError}
            >
              {/* O conteúdo é tela compartilhada ou mídia remota, então não há legenda para embutir. */}
              <track kind="captions" label="Sem legendas disponíveis" />
            </video>
            <video ref={streamVideoRef} autoPlay playsInline muted controls={false} className={`absolute inset-0 h-full w-full object-contain opacity-0 transition-opacity ${selectedBroadcastId && selectedBroadcastId !== "sync" ? "opacity-100" : ""}`}><track kind="captions" label="Sem legendas disponíveis" /></video>
            {/* clicar na fonte em destaque solta e volta à grade (Foco do Fluxer); no toque não, o toque só mostra os controles */}
            {focusedBroadcast && selectedBroadcastId !== "sync" && callGridOpen && isConnectedToVoice && callTiles.length > 1 && <button type="button" className="call-focus-release absolute inset-0 cursor-default rounded-xl focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-400" aria-label={`Soltar ${selectedRemoteBroadcast?.displayName ?? user.displayName} e voltar à grade`} onClick={(event) => { if ((event.nativeEvent as PointerEvent).pointerType !== "touch") showCallGrid(); }} />}
            {selectedRemoteBroadcast?.kind === "screen" && <StreamStallIndicator videoRef={streamVideoRef} stream={callGridActive ? null : selectedRemoteBroadcast.stream} displayName={selectedRemoteBroadcast.displayName} sourceMinimized={minimizedScreenSessions.has(selectedRemoteBroadcast.sessionId)} />}
            <div ref={youtubeContainerRef} className={`absolute inset-0 h-full w-full opacity-0 transition-opacity ${viewingSyncSession && syncSession?.kind === "youtube" ? "pointer-events-auto opacity-100" : "pointer-events-none"}`} aria-label={syncSession?.kind === "youtube" ? `Player do YouTube — ${syncSession.mediaTitle}` : undefined} />
            {viewingSyncSession && syncSession && !syncMedia && <div className="absolute inset-0 grid place-items-center gap-2 p-5 text-center text-stone-300"><span className="text-3xl">▶</span><h1 className="text-base font-semibold text-stone-100">Player indisponível</h1><p className="text-xs">Não foi possível carregar <b>{syncSession.mediaTitle}</b>.</p><Button variant="primary" onClick={() => { setSyncUrl(syncSession.mediaUrl); setSyncModal(true); }}>Tentar novamente</Button></div>}
            {pinnedTile && <div className="call-spotlight absolute inset-0 z-[5] grid place-items-center bg-black p-2 [container-type:size]"><CallTile tile={pinnedTile} selected={pinnedTile.kind === "participant"} onSelect={selectCallTile} onStopWatching={stopWatchingBroadcast} controller={tileController(pinnedTile)} avatarSize="xl" className="w-[min(100cqw,calc(100cqh*16/9))]" onParticipantMenu={pinnedTile.kind === "participant" && pinnedTile.participant.userId !== user.id && onOpenParticipantMenu ? (participant, anchor) => onOpenParticipantMenu(participant.userId, participant.displayName, anchor) : undefined} /></div>}
            {!selectedBroadcastId && !liveWatchActive && !pinnedTile && <div className="absolute inset-0 grid place-items-center gap-2 p-5 text-center text-stone-400"><span className="text-3xl">▶</span><h1 className="text-base font-semibold text-stone-200">Escolha o que assistir</h1><p className="text-xs">A sessão e as transmissões continuam disponíveis abaixo.</p></div>}
            {liveWatchActive && <div className="live-watch-status absolute inset-0 z-[5] grid place-items-center p-5" role={liveWatch.phase === "failed" ? "alert" : "status"} aria-live="polite">
              <div className="grid max-w-sm justify-items-center gap-3 text-center">
                <span className={`grid h-14 w-14 place-items-center rounded-full ${liveWatch.phase === "failed" ? "bg-danger-500/15 text-danger-400" : "bg-white/10 text-brand-300"}`}>{liveWatch.phase === "failed" ? <RiErrorWarningFill className="h-7 w-7" /> : <RiLoader4Fill className="h-7 w-7 animate-spin" />}</span>
                <h2 className="text-base font-semibold text-stone-100">{liveWatchTitle(liveWatch)}</h2>
                <p className="text-sm text-stone-400">{liveWatchDescription(liveWatch, liveWatchName)}</p>
                {liveWatch.phase === "failed" && <div className="flex gap-2"><Button size="sm" variant="primary" onClick={retryLiveWatchNow}><RiRefreshFill className="h-4 w-4" /> Tentar de novo</Button><Button size="sm" className="bg-white/10 text-white hover:bg-white/20" onClick={closeBroadcastPanel}>Fechar</Button></div>}
              </div>
            </div>}
            {streamDebug && debugStreamTrack && <StreamDebugOverlay track={debugStreamTrack} getReport={getStreamTrackStats} getE2eeStats={() => sfuSessionRef.current?.e2eeStats ?? null} getScreenAudio={selectedRemoteBroadcast?.kind === "screen" ? readScreenAudioSnapshot : undefined} getSharedAudio={selectedBroadcastId === "local-screen" ? readSharedAudioSnapshot : undefined} bottleneck={selectedBroadcastId === "local-screen" ? screenBottleneck : undefined} ceiling={selectedBroadcastId === "local-screen" ? screenCeiling : undefined} />}
            {broadcastActive && <BrandMark className="pointer-events-none absolute bottom-16 right-4 z-[3] h-8 w-9 opacity-25" />}
            {selectedPoppedOut && <div className="stream-popped-out absolute inset-0 z-[5] grid place-items-center p-5 text-center"><div className="grid justify-items-center gap-3"><span className="grid h-14 w-14 place-items-center rounded-full bg-white/10 text-stone-100"><RiExternalLinkFill className="h-7 w-7" /></span><h2 className="text-base font-semibold text-stone-100">Assistindo em outra janela</h2><p className="max-w-xs text-sm text-stone-400">{playerLabel} está aberta numa janela separada — arraste para outro monitor ou deixe em tela cheia por lá.</p><Button size="sm" className="bg-white/10 text-white hover:bg-white/20" onClick={() => closeStreamPopout(selectedBroadcastId)}><RiPictureInPictureExitFill className="h-4 w-4" /> Trazer de volta</Button></div></div>}
            {/* Em tela cheia só o .player-shell fica visível — o painel do usuário (workspace-client.tsx)
                some junto com o resto. A barra repete os controles dele no rodapé, centralizada,
                chamando as mesmas ações (onToggleMic/onToggleOutput, toggles deste componente,
                onMobileVoiceHangup), nunca um segundo estado de mute. Os menus de dispositivo e o
                soundboard do workspace entram por portal no host abaixo, dentro da tela cheia:
                um portal para document.body ficaria por baixo dela. */}
            {viewingSyncSession && syncSession?.conductor && syncMedia && syncPlayerPaused && <button type="button" className="absolute left-1/2 top-1/2 z-[5] grid h-16 w-16 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-white/25 bg-black/70 text-white backdrop-blur hover:bg-brand-600" onClick={() => void toggleConductorPlayback()} aria-label="Reproduzir para todos" data-tooltip="Reproduzir para todos"><RiPlayFill className="h-6 w-6" /></button>}
            {viewingSyncSession && syncSession?.conductor && catalogResumeHint?.sessionId === syncSession.id && <div role="status" className="catalog-resume-hint absolute left-1/2 top-16 z-[6] flex max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-2 rounded-xl border border-white/10 bg-stone-950/85 py-1 pl-3 pr-1 text-xs text-stone-100 shadow-lg shadow-black/40"><RiHistoryFill className="h-4 w-4 shrink-0 text-brand-300" aria-hidden="true" /><span className="min-w-0 truncate">Continuando de <b className="font-semibold tabular-nums">{catalogResumeHint.label}</b></span><Button size="sm" className="shrink-0 bg-white/10 text-white hover:bg-white/20" onClick={restartCatalogPlayback}><RiRestartFill className="h-3.5 w-3.5" />Começar do início</Button><IconButton size="sm" className="!text-stone-100 hover:!bg-white/10" onClick={() => setCatalogResumeHint(null)} aria-label="Fechar aviso de retomada" title="Fechar"><RiCloseFill className="h-4 w-4" /></IconButton></div>}
            {viewingSyncSession && syncSession?.conductor && filmesJrQueue && hasFilmesJrEpisodeList && filmesJrEpisodesOpen && <div className="absolute inset-0 z-[6] flex justify-end bg-black/50" onPointerDown={(event) => { if (event.target === event.currentTarget) setFilmesJrEpisodesOpen(false); }}>
              <aside className="thin-scroll flex h-full w-full max-w-sm flex-col overflow-y-auto bg-stone-900 text-stone-100" id="filmesjr-player-episodes" aria-label={`Episódios de ${catalogTitleName(filmesJrQueue.title)}`}>
                <header className="flex items-center justify-between border-b border-white/10 p-3.5">
                  <span className="min-w-0"><small className="block text-xs text-stone-400">Episódios</small><strong className="block truncate text-sm">{catalogTitleName(filmesJrQueue.title)}</strong>{filmesJrCurrentPlayback && <em className="block text-xs not-italic text-stone-400">{catalogEpisodeCode(filmesJrCurrentPlayback)}</em>}</span>
                  <button type="button" className="text-stone-400 hover:text-white" onClick={() => setFilmesJrEpisodesOpen(false)} aria-label="Fechar episódios" data-tooltip="Fechar"><RiCloseFill className="h-4 w-4" /></button>
                </header>
                <div className="min-h-0 flex-1">
                  {filmesJrPlayerSeasons.map((season) => {
                    const expanded = season.seasonNumber === filmesJrPlayerActiveSeason;
                    return <section className="border-b border-white/10" key={season.seasonNumber}>
                      <button type="button" className="flex w-full items-center justify-between p-3.5 text-left text-sm font-medium hover:bg-white/5" onClick={() => setFilmesJrEpisodesSeason(expanded ? null : season.seasonNumber)} aria-expanded={expanded}>
                        <span>Temporada {season.seasonNumber}</span><span className="flex items-center gap-1.5 text-xs text-stone-400"><small>{season.playbacks.length} episódios</small><RiArrowDownSFill className={`h-3.5 w-3.5 transition-transform ${expanded ? "rotate-180" : ""}`} /></span>
                      </button>
                      {expanded && <div className="grid gap-1 p-2">{season.playbacks.map((playback, index) => {
                        const current = sameCatalogPlayback(playback, filmesJrCurrentPlayback);
                        return <button type="button" className={`flex items-center gap-2.5 rounded-lg p-2 text-left ${current ? "bg-brand-900/40" : "hover:bg-white/5"}`} key={`${playback.seasonNumber}-${playback.episodeNumber}-${playback.url}`} onClick={() => startFilmesJrPlayback(filmesJrQueue.title, playback)} aria-current={current ? "true" : undefined}>
                          <span className="w-5 shrink-0 text-center text-xs text-stone-400">{playback.episodeNumber ?? index + 1}</span>
                          <span className="relative h-12 w-20 shrink-0 overflow-hidden rounded-md"><CatalogArtwork className="h-full w-full object-cover" sources={[playback.imageUrl, filmesJrQueue.title.backdropUrl, filmesJrQueue.title.imageUrl]} />{current && <i className="absolute inset-0 grid place-items-center gap-0.5 bg-black/60 text-xs font-semibold not-italic text-brand-300"><RiPlayFill className="mx-auto h-3.5 w-3.5" /> Assistindo</i>}</span>
                          <span className="min-w-0 flex-1"><b className="block truncate text-xs">{catalogEpisodeName(playback, index)}</b><small className="text-xs text-stone-400">{catalogEpisodeCode(playback)}</small></span>
                        </button>;
                      })}</div>}
                    </section>;
                  })}
                </div>
              </aside>
            </div>}
            {/* Controlador ÚNICO do player ampliado (room-client/media-controller.tsx): nome, linha do condutor, votar pausa,
                volume (slider vertical), PiP, outra janela, tela cheia e parar de assistir. Em tela cheia só o .player-shell fica
                visível — o painel do usuário (workspace-client.tsx) some junto com o resto —, então o rodapé dele repete os
                controles da chamada, chamando as mesmas ações (onToggleMic/onToggleOutput, toggles deste componente,
                onMobileVoiceHangup), nunca um segundo estado de mute. Os menus de dispositivo e o soundboard do workspace entram
                por portal no host do rodapé, dentro da tela cheia: um portal para document.body ficaria por baixo dela. */}
            {broadcastActive && selectedBroadcastId && !selectedPoppedOut && <MediaController variant="player" label={playerLabel} kicker={playerKicker} autoHide={playerControlsAutoHide} revealKey={`${selectedBroadcastId}:${syncSession?.id ?? ""}`} isExternallyPinned={() => Boolean(fullscreenPopoverHostRef.current?.childElementCount)}
              bar={viewingSyncSession ? syncSession?.kind !== "youtube" : playerSourceKind !== "screen"}
              bottomButtons={!viewingSyncSession && playerSourceKind === "screen"}
              buttonsHost={isConnectedToVoice && !playerFullscreen ? streamButtonsHost : null}
              volume={viewingSyncSession && syncSession?.kind !== "youtube" && playerActions.volume ? { value: screenVolume, label: "o player sincronizado", onChange: changeScreenVolume, onToggleMute: toggleMediaAudio, onUnblock: audioPlaybackBlocked ? () => void playRemoteAudio() : null } : null}
              pictureInPicture={playerActions.pictureInPicture ? { active: pictureInPicture, supported: pictureInPictureSupported, onToggle: () => void togglePictureInPicture() } : null}
              onPopOut={playerActions.popOut ? () => openStreamPopout(selectedBroadcastId) : undefined}
              fullscreen={{ active: playerFullscreen, onToggle: () => void togglePlayerFullscreen() }}
              onStopWatching={playerActions.stopWatching ? () => stopWatchingBroadcast(selectedBroadcastId) : undefined}
              leading={viewingSyncSession && syncSession?.conductor ? <>
                <IconButton size="sm" className="text-stone-100 hover:bg-white/10" onClick={() => void toggleConductorPlayback()} aria-label={syncPlayerPaused ? "Reproduzir para todos" : "Pausar para todos"} title={syncPlayerPaused ? "Reproduzir para todos" : "Pausar para todos"}>{syncPlayerPaused ? <RiPlayFill className="h-3.5 w-3.5" /> : <RiPauseFill className="h-3.5 w-3.5" />}</IconButton>
                <input className="range-slider min-w-0 flex-1 text-brand-400" type="range" min="0" max={Math.max(0, effectiveSyncDuration)} step="0.1" value={Math.min(syncPosition, Math.max(0, effectiveSyncDuration))} disabled={!effectiveSyncDuration} onChange={(event) => seekConductor(Number(event.target.value))} aria-label="Posição sincronizada do filme" />
                <time className="shrink-0 text-xs tabular-nums text-stone-300">{formatPosition(syncPosition)} <span className="text-stone-500">/ {effectiveSyncDuration > 0 ? formatPosition(effectiveSyncDuration) : "--:--"}</span></time>
                {hasFilmesJrEpisodeList && <IconButton size="sm" active={filmesJrEpisodesOpen} className="text-stone-100 hover:bg-white/10" onClick={toggleFilmesJrEpisodes} aria-label="Mostrar episódios" title="Episódios" aria-expanded={filmesJrEpisodesOpen} aria-controls="filmesjr-player-episodes"><RiPlayListFill className="h-3.5 w-3.5" /></IconButton>}
                {hasNextFilmesJrEpisode && <IconButton size="sm" className="text-stone-100 hover:bg-white/10" onClick={playNextFilmesJrEpisode} aria-label="Ir para o próximo episódio" title="Próximo episódio"><RiSkipForwardFill className="h-3.5 w-3.5" /></IconButton>}
              </> : undefined}
              actions={viewingSyncSession && syncSession && !syncSession.conductor && !syncPlayerPaused && <Button size="sm" className="bg-white/10 text-white hover:bg-white/20" disabled={!connected} onClick={requestVote} aria-label="Votar para pausar a sessão" title={connected ? "Votar para pausar para todos" : "Aguardando conexão com os participantes"}><RiPauseFill className="h-3.5 w-3.5" /><span>Votar pausa</span></Button>}
              footer={fullscreenCallBar ? (visible) => <div className="fullscreen-call-bar pointer-events-none absolute inset-x-0 bottom-0 z-[7] flex justify-center bg-gradient-to-t from-black/85 via-black/45 to-transparent px-4 pb-4 pt-16">
                <div className={`relative flex items-center gap-2 ${visible ? "pointer-events-auto" : "pointer-events-none"}`} role="toolbar" aria-label="Controles da chamada em tela cheia">
                  <div ref={bindFullscreenPopoverHost} className="fullscreen-popover-host absolute bottom-full left-1/2 mb-2 h-0 w-80 max-w-[calc(100vw-2rem)] -translate-x-1/2" />
                  {renderCallControls()}
                </div>
              </div> : undefined} />}
            {/* Áudio da tela de outra pessoa e do YouTube de quem não conduz: pílula com alto-falante + slider (botão direito na
                tela abre o menu de áudio), no lugar do volume da barra — ver room-client/stream-audio-control.tsx. */}
            {broadcastActive && showViewerControls && selectedRemoteBroadcast?.kind === "screen" && !selectedPoppedOut && (isConnectedToVoice && !playerFullscreen && streamButtonsHost
              ? createPortal(<StreamAudioControl key={`audio:${selectedRemoteBroadcast.id}`} volume={streamVolumeControl({ ...selectedRemoteBroadcast, local: false })} className="order-first" contextMenu alwaysVisible inline />, streamButtonsHost)
              : <StreamAudioControl key={`audio:${selectedRemoteBroadcast.id}`} volume={streamVolumeControl({ ...selectedRemoteBroadcast, local: false })} className={fullscreenCallBar ? "bottom-[100px] left-4" : "bottom-4 left-4"} contextMenu />)}
            {broadcastActive && viewingSyncSession && syncSession?.kind === "youtube" && playerActions.volume && <StreamAudioControl key={`audio:youtube:${syncSession.id}`} volume={youtubeVolumeControl()} className={fullscreenCallBar ? "bottom-[100px] left-4" : "bottom-4 left-4"} alwaysVisible />}
          </div>
          <div className="flex min-h-[30px] items-center justify-between gap-3.5 rounded-lg bg-stone-900 px-3 py-1.5 text-xs text-stone-400" hidden={callGridActive || Boolean(pinnedTile)}>
            <div className="truncate">{viewingSyncSession && syncSession ? <>{syncSession.kind === "youtube" ? "Player oficial do YouTube" : "URL direta"} • mídia não passa pelo Dispeak{syncSession.conductor && ` • ${Object.keys(syncReady).length} ${Object.keys(syncReady).length === 1 ? "conectado" : "conectados"}`}</> : selectedBroadcastId === "local-screen" ? <>Transmissão local • até Full HD/{screenTargetFpsRef.current} fps • áudio {screenHasAudio ? "ligado" : "indisponível/desligado"}{screenBottleneck && <span className="text-warn-300"> • gargalo: {SCREEN_BOTTLENECK_LABELS[screenBottleneck]}</span>}</> : "Transmissão selecionada"}</div>
          </div>
          {callGridActive && (!streamsOnly || gridTiles.length > 0) && <CallGrid tiles={gridTiles} streamsOnly={streamsOnly} connectingUserId={splitConnectingUserId} onSelect={selectGridTile} onStopWatching={stopWatchingBroadcast} controllerFor={tileController} onShowOverflow={enterCallFocus} localUserId={user.id} onParticipantMenu={onOpenParticipantMenu ? (participant, anchor) => onOpenParticipantMenu(participant.userId, participant.displayName, anchor) : undefined} />}
          {callGridActive && streamsOnly && gridTiles.length === 0 && splitView.screens.length > 0 && <p className="grid min-h-[340px] flex-1 place-items-center text-sm text-stone-400">Escolha abaixo uma transmissão para ver na grade.</p>}
          {callGridActive && streamsOnly && <StreamPicker screens={splitView.screens} shownIds={new Set(gridTiles.map((tile) => tile.id))} connectingUserId={splitConnectingUserId} failure={liveWatch.phase === "failed" && liveWatch.request.inGrid ? { title: liveWatchTitle(liveWatch), description: liveWatchDescription(liveWatch, liveWatchName), onRetry: liveWatch.reason === "ended" ? undefined : retryLiveWatchNow } : null} onToggle={toggleSplitStream} onShowEveryone={toggleStreamsOnly} />}
          {/* sozinho na chamada: dois botões pequenos logo acima da barra, no lugar do cartão de convite */}
          {aloneInCall && (onInviteToCall || (isCurrentVoiceChannel && !syncSession)) && <div className={`call-empty-actions flex shrink-0 flex-wrap items-center justify-center gap-2 ${STAGE_CHROME_MOTION} ${callStageHidden ? "pointer-events-none translate-y-3 opacity-0" : ""}`}>
            {onInviteToCall && <button type="button" className={CALL_PILL_BUTTON_CLASS} onClick={onInviteToCall}><RiUserAddFill className="h-4 w-4" />Convidar</button>}
            {isCurrentVoiceChannel && !syncSession && <button type="button" className={CALL_PILL_BUTTON_CLASS} onClick={() => void runOutsidePlayerFullscreen(requestSyncSessionToggle)}><RiMovieFill className="h-4 w-4" />Escolher atividade</button>}
          </div>}
          {!callGridActive && callStripTiles.length > 0 && <CallMembersRow tiles={callStripTiles} onSelect={selectCallTile} onStopWatching={stopWatchingBroadcast} controllerFor={tileController} localUserId={user.id} onParticipantMenu={onOpenParticipantMenu ? (participant, anchor) => onOpenParticipantMenu(participant.userId, participant.displayName, anchor) : undefined} />}
          {/* Host centralizado acima da barra: menus de mic/fone e soundboard abertos POR ESTA barra
              entram aqui por portal (workspace-client.tsx, origin "call"), não no painel da sidebar. */}
          {isConnectedToVoice && !playerFullscreen && <div className={`call-controls-wrap relative shrink-0 ${STAGE_CHROME_MOTION} ${callStageHidden ? "pointer-events-none translate-y-3 opacity-0" : ""}`}><div ref={onCallBarPopoverHost} className="call-bar-popover-host absolute bottom-full left-1/2 z-[600] h-0 w-0" /><div className="call-controls-bar flex flex-wrap items-center justify-center gap-2 pt-1" role="toolbar" aria-label="Controles da chamada">{renderCallControls()}</div><div ref={setStreamButtonsHost} className="call-stream-buttons flex items-center justify-center gap-2 pt-2 empty:hidden md:absolute md:bottom-0 md:right-3 md:top-1 md:pt-0" /></div>}
        </section>
        <section className={`chat-terminal primary-chat flex min-h-0 flex-1 flex-col min-w-0 ${broadcastActive && chatOpenDuringBroadcast ? "md:h-full md:min-h-0 md:border-l md:border-stone-800" : ""}`} hidden={broadcastActive && !chatOpenDuringBroadcast}>
          <div className={`thin-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden min-w-0 bg-white pb-3 pt-1 [overflow-anchor:none] dark:bg-stone-800`} ref={chatLogRef} onScroll={handleChatScroll}>{!historyComplete && loadedMessagesEndpoint === messageEndpoint && !messageSearch.trim() && <div className="flex justify-center pt-3"><Button size="sm" variant="ghost" disabled={loadingOlder} onClick={() => void loadOlderMessages()}>{loadingOlder ? "Carregando…" : "Carregar mensagens anteriores"}</Button></div>}{visibleMessages.length === 0 && loadedMessagesEndpoint !== messageEndpoint ? <DeferredSkeleton><MessageSkeleton rows={8} /></DeferredSkeleton> : visibleMessages.length === 0 ? <div className="grid h-full place-content-center text-center text-xs text-stone-400">{messageSearch.trim() ? "Nenhuma mensagem encontrada nesta conversa." : <><b className="block text-sm font-semibold text-stone-700 dark:text-stone-200">{messageScope === "direct" ? channel.name : `#${channel.name}`} ainda não tem mensagens</b>Escreva a primeira no campo abaixo.</>}</div> :
            // a lista rola por teclado: precisa entrar na ordem de Tab mesmo sem ser um widget interativo
            // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
            <ol className="grid grid-cols-[minmax(0,1fr)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-500" tabIndex={0} aria-label={messageScope === "direct" ? `Mensagens com ${directPeerName ?? channel.name}` : `Mensagens em ${channel.name}`}>{visibleMessages.map((item, index) => {
            const newGroup = startsMessageGroup(visibleMessages[index - 1], item);
            const author = authorDirectory?.get(item.userId) ?? (item.userId === user.id ? { avatarUrl: user.avatarUrl, accentColor: user.accentColor } : undefined);
            const openAuthor = (target: HTMLElement) => { const box = target.getBoundingClientRect(); onOpenProfile?.(item.userId, { left: box.left, right: box.right, top: box.top, bottom: box.bottom }); };
            return <li key={item.id}>
            {(index === 0 || messageDayKey(visibleMessages[index - 1].createdAt) !== messageDayKey(item.createdAt)) && <div className="mx-4 mb-1 mt-6 flex items-center gap-3 text-xs font-semibold text-stone-500 dark:text-stone-400" role="separator"><span className="h-px flex-1 bg-stone-200 dark:bg-stone-700" />{formatMessageDay(item.createdAt)}<span className="h-px flex-1 bg-stone-200 dark:bg-stone-700" /></div>}
            <article id={`message-${item.id}`} className={`group relative border-l-2 py-0.5 pl-[70px] pr-6 ${newGroup ? "mt-[17px]" : ""} ${messageMentionsUsername(item.body, user.username) ? "border-warn-500 bg-warn-50 dark:bg-warn-950/20" : "border-transparent hover:bg-stone-50 dark:hover:bg-stone-900/40"}`} style={newGroup && preferences.messageGroupSpacing !== 17 ? { marginTop: preferences.messageGroupSpacing } : undefined}>
              <nav className="absolute -top-3.5 right-2 z-10 hidden items-center gap-0.5 rounded-lg border border-stone-200 bg-white p-0.5 shadow-md group-hover:flex dark:border-stone-700 dark:bg-stone-800" aria-label={`Ações da mensagem de ${item.displayName}`}>
                {QUICK_REACTIONS.map((emoji) => <button type="button" className="rounded-md px-1.5 py-1 text-sm hover:bg-stone-100 dark:hover:bg-white/10" key={emoji} onClick={() => void toggleMessageReaction(item.id, "emoji", emoji)} aria-label={`Reagir com ${emoji}`}>{emoji}</button>)}
                <IconButton size="sm" onClick={(event) => openReactionPicker(item.id, event.currentTarget)} aria-label="Mais reações" title="Mais reações"><RiEmotionFill className="h-3.5 w-3.5" /></IconButton>
                <IconButton size="sm" onClick={() => startReply(item)} aria-label="Responder" title="Responder"><RiReplyFill className="h-3.5 w-3.5" /></IconButton>
                {item.userId === user.id && Boolean(item.body) && <IconButton size="sm" onClick={() => startEditing(item)} aria-label="Editar mensagem" title="Editar mensagem"><RiPencilFill className="h-3.5 w-3.5" /></IconButton>}
                {(item.userId === user.id || canModerateMessages) && <IconButton size="sm" className="hover:text-danger-600 dark:hover:text-danger-400" onClick={() => setPendingRemoval({ kind: "message", message: item })} aria-label="Apagar mensagem" title="Apagar mensagem"><RiDeleteBinFill className="h-3.5 w-3.5" /></IconButton>}
                {preferences.developerMode && <IconButton size="sm" onClick={() => void navigator.clipboard.writeText(item.id).then(() => setNotice("ID da mensagem copiado."), () => setNotice("Não foi possível copiar o ID da mensagem."))} aria-label="Copiar ID da mensagem" title="Copiar ID da mensagem"><RiFileCopyFill className="h-3.5 w-3.5" /></IconButton>}
              </nav>
              {/* faixa de 72px (2 de borda + 70): avatar 40 a 16 da borda, ou o horário no hover nas continuações; no modo compacto não há avatar e o horário da primeira do grupo fica sempre visível */}
              {newGroup && !compactMessages ? <button type="button" className={`absolute left-[14px] block rounded-full ${item.replyTo ? "top-7" : "top-1"}`} onClick={(event) => openAuthor(event.currentTarget)} aria-label={`Ver perfil de ${item.displayName}`}><Avatar name={item.displayName} url={author?.avatarUrl ? displayedMediaUrl(author.avatarUrl) : null} accent={author?.accentColor} className="!ring-0" /></button> : <time dateTime={item.createdAt} className={`${newGroup ? "" : "invisible"} absolute left-0 top-0.5 w-[70px] text-center text-xs leading-[22px] text-stone-400 group-hover:visible group-focus-within:visible dark:text-stone-500`} data-tooltip={new Date(item.createdAt).toLocaleString("pt-BR")}>{formatClockTime(item.createdAt, preferences.use24HourClock)}</time>}
              <div className="min-w-0">
              {item.replyTo && <button type="button" className="relative mb-1 ml-1 flex max-w-[calc(100%-0.25rem)] items-center gap-1.5 overflow-hidden py-0.5 pl-6 text-left text-xs text-stone-500 before:absolute before:left-0 before:top-1/2 before:h-[calc(100%+0.35rem)] before:w-4 before:rounded-tl-md before:border-l-2 before:border-t-2 before:border-stone-300 hover:text-stone-700 hover:before:border-brand-500 dark:text-stone-400 dark:before:border-stone-600 dark:hover:text-stone-200" onClick={() => focusReferencedMessage(item.replyTo!.id)}><b className="shrink-0 font-semibold text-stone-700 dark:text-stone-200">{item.replyTo.displayName}</b><span className="truncate">{item.replyTo.body || mediaKindLabel(item.replyTo.mediaKind)}</span></button>}
              {newGroup && <header className={`flex items-baseline gap-2 ${compactMessages && item.body && editingMessage?.id !== item.id ? "float-left mr-1.5" : ""}`}>
                <button type="button" className="chat-message-author text-base font-semibold leading-[22px] hover:underline" style={author?.roleColor ? { color: author.roleColor } : undefined} onClick={(event) => openAuthor(event.currentTarget)}>{item.displayName}</button>
                <span className="flex items-center gap-1.5 text-xs text-stone-400 dark:text-stone-500">{!compactMessages && <time dateTime={item.createdAt} data-tooltip={new Date(item.createdAt).toLocaleString("pt-BR")}>{formatClockTime(item.createdAt, preferences.use24HourClock)}</time>}{item.editedAt && <small data-tooltip={new Date(item.editedAt).toLocaleString("pt-BR")}>(editada)</small>}</span>
              </header>}
              {editingMessage?.id === item.id ? <form className="flex items-center gap-2" onSubmit={saveEditedMessage}><TextInput className="min-w-0 flex-1" value={editBody} onChange={(event) => setEditBody(event.target.value)} maxLength={1000} onKeyDown={(event) => { if (event.key === "Escape") cancelEditing(); }} aria-label="Editar mensagem" /><span className="flex shrink-0 items-center gap-1.5 text-xs text-stone-400"><button type="button" onClick={cancelEditing}>Cancelar</button><Button size="sm" variant="primary" type="submit" disabled={!editBody.trim()}>Salvar</Button></span></form> : item.body && <p className="whitespace-pre-wrap break-words text-base leading-[22px] text-stone-800 dark:text-stone-100" style={preferences.chatFontSize !== 16 ? { fontSize: preferences.chatFontSize, lineHeight: 1.375 } : undefined}>{renderMessageBody(item.body, user.username, preferences.underlineLinks)}{!newGroup && item.editedAt && <small className="ml-1 text-xs text-stone-400" data-tooltip={new Date(item.editedAt).toLocaleString("pt-BR")}>(editada)</small>}</p>}
              {preferences.showEmbeds && editingMessage?.id !== item.id && item.body && extractInviteLink(item.body) && (() => { const invite = extractInviteLink(item.body)!; return <InviteMessageEmbed key={invite.token} url={invite.url} token={invite.token} channelId={invite.channelId} />; })()}
              {item.mediaUrl && (item.mediaKind === "file" ? <TextAttachmentCard url={displayedMediaUrl(item.mediaUrl)} label={`mensagem.txt de ${item.displayName}`} onOpen={() => setViewerMedia({ kind: "text", url: displayedMediaUrl(item.mediaUrl!), name: "mensagem.txt" })} /> : item.mediaKind === "audio" ? <div className="mt-1.5 flex items-center gap-2"><RiMicFill className="h-4 w-4 text-stone-400" /><ChatVoiceNote url={displayedMediaUrl(item.mediaUrl)} label={`Mensagem de voz de ${item.displayName}`} /></div> : !preferences.showInlineMedia ? <button type="button" className="mt-1 inline-flex items-center gap-1.5 text-sm font-medium text-brand-600 underline-offset-2 hover:underline dark:text-brand-300" onClick={() => setViewerMedia(chatImageViewerMedia(item.mediaKind, displayedMediaUrl(item.mediaUrl!)))}><ImageIcon className="h-4 w-4" />{item.mediaKind === "sticker" ? "Abrir figurinha" : item.mediaKind === "gif" ? "Abrir GIF" : "Abrir imagem"}</button> : <button type="button" className="mt-1.5 block w-fit max-w-[min(460px,85%)] cursor-zoom-in overflow-hidden rounded-lg border border-stone-200 focus-visible:outline-2 focus-visible:outline-brand-500 dark:border-stone-700" onClick={() => setViewerMedia(chatImageViewerMedia(item.mediaKind, displayedMediaUrl(item.mediaUrl!)))} aria-label={item.mediaKind === "sticker" ? "Ampliar figurinha" : item.mediaKind === "gif" ? "Ampliar GIF" : "Ampliar imagem"}><AnimatedImage className={item.mediaKind === "sticker" ? "h-32 w-32 object-contain" : "max-h-[330px] max-w-full object-contain"} src={displayedMediaUrl(item.mediaUrl)} alt={item.mediaKind === "sticker" ? "Figurinha enviada" : "Imagem enviada no chat"} loading="lazy" animation={item.mediaKind === "gif" ? (preferences.gifAutoplay ? "always" : "hover") : item.mediaKind === "sticker" ? preferences.stickerAnimation : "always"} badge={item.mediaKind === "gif" ? "GIF" : undefined} /></button>)}
              {preferences.showReactions && Boolean(item.reactions?.length) && <div className="mt-1.5 flex flex-wrap gap-1" aria-label="Reações à mensagem">{item.reactions?.map((reaction) => <button type="button" key={`${reaction.kind}-${reaction.value}`} className={`flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs ${reaction.reactedByMe ? "border-brand-400 bg-brand-100 dark:bg-brand-900/40" : "border-stone-200 hover:bg-stone-100 dark:border-stone-700 dark:hover:bg-white/5"}`} onClick={() => void toggleMessageReaction(item.id, reaction.kind, reaction.value)} data-tooltip={reaction.reactedByMe ? "Remover sua reação" : "Adicionar esta reação"}>{reaction.kind === "sticker" ? <img className="h-4 w-4 object-contain" src={displayedMediaUrl(reaction.value)} alt="Figurinha" /> : <span>{reaction.value}</span>}<b>{reaction.count}</b></button>)}</div>}
              </div>
            </article>
          </li>; })}</ol>}</div>
          <MediaViewer media={viewerMedia} onClose={closeViewer} />
          <Dialog open={Boolean(pendingRemoval)} onClose={() => { if (!removing) setPendingRemoval(null); }} closeDisabled={removing} title={pendingRemoval?.kind === "sticker" ? "Apagar figurinha?" : "Apagar mensagem?"} description={pendingRemoval?.kind === "sticker" ? "Ela sai da sua lista. As que você já enviou continuam nas conversas." : "Ela some para todo mundo e não dá para desfazer."} footer={<><Button disabled={removing} onClick={() => setPendingRemoval(null)}>Cancelar</Button><Button variant="danger" disabled={removing} onClick={() => void confirmRemoval()}>{removing ? "Apagando…" : "Apagar"}</Button></>}>
            {pendingRemoval?.kind === "sticker" ? <img className="mx-auto h-24 w-24 object-contain" src={displayedMediaUrl(pendingRemoval.sticker.url)} alt={pendingRemoval.sticker.name} /> : pendingRemoval && <blockquote className="rounded-lg bg-stone-100 px-3 py-2 text-sm dark:bg-white/5"><b className="block font-semibold">{pendingRemoval.message.displayName}</b><span className="line-clamp-4 whitespace-pre-wrap break-words text-stone-600 dark:text-stone-300">{pendingRemoval.message.body || mediaKindLabel(pendingRemoval.message.mediaKind)}</span></blockquote>}
          </Dialog>
          {reactionPicker && <aside className="message-reaction-picker fixed z-[600] animate-menu-in origin-bottom-left w-72 overflow-hidden rounded-xl border border-stone-200 bg-white shadow-2xl dark:border-stone-700 dark:bg-stone-900" role="dialog" aria-label="Escolher reação" style={{ left: reactionPicker.left, top: reactionPicker.top }}>
            <header className="flex items-center border-b border-stone-200 dark:border-stone-800"><button type="button" className={`flex-1 px-3 py-2 text-xs font-medium ${reactionTab === "emoji" ? "border-b-2 border-brand-500 text-brand-700 dark:text-brand-300" : "text-stone-500"}`} onClick={() => setReactionTab("emoji")}>Emoji</button><button type="button" className={`flex-1 px-3 py-2 text-xs font-medium ${reactionTab === "sticker" ? "border-b-2 border-brand-500 text-brand-700 dark:text-brand-300" : "text-stone-500"}`} onClick={() => setReactionTab("sticker")}>Figurinhas</button><IconButton size="sm" className="mr-1" onClick={closeReactionPicker} aria-label="Fechar"><RiCloseFill className="h-3.5 w-3.5" /></IconButton></header>
            {reactionTab === "emoji" ? <div className="h-72"><Suspense fallback={<EmojiGridSkeleton />}><CompleteEmojiPicker onSelect={(emoji) => void toggleMessageReaction(reactionPicker.messageId, "emoji", emoji.emoji, true)} onClose={closeReactionPicker} /></Suspense></div> : <div className="grid max-h-72 grid-cols-4 gap-1 overflow-y-auto p-2">{stickers.map((sticker) => <button type="button" className="aspect-square rounded-lg p-1.5 hover:bg-stone-100 dark:hover:bg-white/5" key={sticker.id} onClick={() => void toggleMessageReaction(reactionPicker.messageId, "sticker", sticker.url, true)}><img className="h-full w-full object-contain" src={displayedMediaUrl(sticker.url)} alt={sticker.name} /></button>)}{stickers.length === 0 && <p className="col-span-4 p-3 text-center text-xs text-stone-400">Crie uma figurinha no botão de mídia para reagir com ela.</p>}</div>}
          </aside>}
          {activeVoiceChannelId && <div className="mobile-voice-status flex items-center gap-2 border-t border-stone-200 bg-brand-50 px-3 py-2 dark:border-stone-800 dark:bg-brand-950/20">
            <RiPhoneFill className="h-4 w-4 text-brand-600" />
            <span className="min-w-0 flex-1 truncate text-sm font-semibold text-stone-800 dark:text-stone-100">{mobileVoiceLabel}</span>
            <IconButton size="sm" className="text-danger-600 hover:bg-danger-100 dark:hover:bg-danger-950/40" aria-label={mobileVoiceHangupTitle ?? "Desconectar"} title={mobileVoiceHangupTitle ?? "Desconectar"} onClick={onMobileVoiceHangup}><RiPhoneFill className="h-4 w-4 rotate-[135deg]" /></IconButton>
          </div>}
          {/* composer: fundo opaco e sem margem negativa — sobrepor o fim da lista deixava a barra de rolagem dela aparecer ao lado da caixa */}
          <form className={`relative shrink-0 bg-white px-2 pb-2 dark:bg-stone-800 ${activeVoiceChannelId ? "pt-2" : ""}`} onSubmit={sendMessage}>
            {chatToolsOpen && <div className="media-picker absolute bottom-full right-2.5 z-[400] mb-2 flex h-[min(690px,calc(100dvh-180px))] w-[min(592px,calc(100%-20px))] min-h-[360px] flex-col overflow-hidden rounded-xl border border-stone-200 bg-white shadow-2xl dark:border-stone-700 dark:bg-stone-900" role="dialog" aria-label="Adicionar mídia à mensagem">
              <nav className="flex shrink-0 border-b border-stone-200 dark:border-stone-800" aria-label="Tipo de mídia">
                <button type="button" className={`flex-1 py-2 text-xs font-medium ${chatMediaTab === "gifs" ? "border-b-2 border-brand-500 text-brand-700 dark:text-brand-300" : "text-stone-500"}`} onClick={() => setChatMediaTab("gifs")}>GIFs</button>
                <button type="button" className={`flex-1 py-2 text-xs font-medium ${chatMediaTab === "stickers" ? "border-b-2 border-brand-500 text-brand-700 dark:text-brand-300" : "text-stone-500"}`} onClick={() => setChatMediaTab("stickers")}>Figurinhas</button>
                <button type="button" className={`flex-1 py-2 text-xs font-medium ${chatMediaTab === "emoji" ? "border-b-2 border-brand-500 text-brand-700 dark:text-brand-300" : "text-stone-500"}`} onClick={() => setChatMediaTab("emoji")}>Emoji</button>
              </nav>
              {chatMediaTab === "stickers" && <label className="relative m-2 shrink-0"><RiSearchFill className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" /><span className="visually-hidden">Buscar</span><TextInput className="pl-8" value={mediaSearch} onChange={(event) => setMediaSearch(event.target.value)} placeholder="Buscar figurinha" /></label>}
              {chatMediaTab === "emoji" && <div className="min-h-0 flex-1" aria-label="Emojis"><Suspense fallback={<EmojiGridSkeleton />}><CompleteEmojiPicker onSelect={addEmoji} onClose={() => setChatToolsOpen(false)} /></Suspense></div>}
              {chatMediaTab === "stickers" && <div className="flex min-h-0 flex-1 flex-col">
                <header className="flex items-center justify-between px-2.5 pb-1.5 text-xs"><b>Suas figurinhas</b><button type="button" className="font-medium text-brand-600 dark:text-brand-300" onClick={() => setStickerComposerOpen((open) => !open)}>{stickerComposerOpen ? "Cancelar" : "+ Criar figurinha"}</button></header>
                {stickerComposerOpen && <div className="grid gap-2 px-2.5 pb-2.5">
                  <TextInput value={stickerName} onChange={(event) => setStickerName(event.target.value)} placeholder="Nome (ex.: reação)" maxLength={60} />
                  <TextInput value={stickerUrl} onChange={(event) => setStickerUrl(event.target.value)} placeholder="Endereço da imagem https://…" inputMode="url" />
                  <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-stone-300 px-3 py-2 text-xs dark:border-stone-700"><ImageIcon className="h-3.5 w-3.5" /><span>{mediaUploading ? "Enviando…" : "Escolher arquivo"}</span><input className="visually-hidden" type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/avif" disabled={mediaUploading} onChange={(event) => { const file = event.target.files?.[0]; if (file) void uploadMedia(file, "sticker"); event.currentTarget.value = ""; }} /></label>
                  <Button variant="primary" size="sm" disabled={!stickerName.trim() || !stickerUrl.trim() || mediaUploading} onClick={() => void addSticker()}>Salvar figurinha</Button>
                </div>}
                <div className="thin-scroll grid min-h-0 flex-1 grid-cols-4 gap-1 overflow-y-auto px-2 pb-2">
                  {stickers.filter((sticker) => sticker.name.toLocaleLowerCase("pt-BR").includes(mediaSearch.trim().toLocaleLowerCase("pt-BR"))).map((sticker) => <div className="group/sticker relative aspect-square" key={sticker.id}><button type="button" className="h-full w-full overflow-hidden rounded-lg p-1.5 hover:bg-stone-100 dark:hover:bg-white/5" onClick={() => void sendSticker(sticker)}><img className="h-full w-full object-contain" src={displayedMediaUrl(sticker.url)} alt={sticker.name} /></button><button type="button" className="absolute right-1 top-1 grid h-6 w-6 place-items-center rounded-md bg-white text-stone-500 opacity-0 shadow transition-opacity hover:text-danger-600 focus-visible:opacity-100 group-hover/sticker:opacity-100 dark:bg-stone-800 dark:text-stone-300 dark:hover:text-danger-400" onClick={() => setPendingRemoval({ kind: "sticker", sticker })} aria-label={`Apagar figurinha ${sticker.name}`} data-tooltip="Apagar figurinha"><RiDeleteBinFill className="h-3.5 w-3.5" /></button></div>)}
                  {stickers.length === 0 && !stickerComposerOpen && <p className="col-span-4 p-3 text-center text-xs text-stone-400">Você ainda não criou nenhuma figurinha.</p>}
                </div>
              </div>}
              {chatMediaTab === "gifs" && <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                <label className="relative m-2 shrink-0"><RiSearchFill className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" /><span className="visually-hidden">Buscar GIF</span><TextInput className="pl-8" value={gifQuery} onChange={(event) => setGifQuery(event.target.value)} placeholder="Buscar no Giphy" /></label>
                {gifQuery.trim().length < 2 && <nav className="flex shrink-0 gap-1.5 px-2.5 pb-1.5" aria-label="Modo de exibição de GIFs">
                  <button type="button" className={`rounded-full px-2.5 py-1 text-xs font-medium ${gifSubTab === "discover" ? "bg-brand-500 text-white" : "bg-stone-100 text-stone-600 dark:bg-white/5 dark:text-stone-300"}`} onClick={() => setGifSubTab("discover")}>Descobrir</button>
                  <button type="button" className={`rounded-full px-2.5 py-1 text-xs font-medium ${gifSubTab === "favorites" ? "bg-brand-500 text-white" : "bg-stone-100 text-stone-600 dark:bg-white/5 dark:text-stone-300"}`} onClick={() => setGifSubTab("favorites")}>Favoritos</button>
                </nav>}
                <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-2">
                {gifQuery.trim().length < 2 && gifSubTab === "discover" && <div className="grid grid-cols-2 gap-1.5">{GIF_DISCOVERY_TERMS.map((term, index) => <button type="button" className="relative aspect-video overflow-hidden rounded-lg bg-stone-100 text-xs font-medium dark:bg-white/5" key={term} onClick={() => setGifQuery(term === "GIFs em alta" ? "em alta" : term.toLocaleLowerCase("pt-BR"))}>{gifFeatured[index] && <img className="absolute inset-0 h-full w-full object-cover" src={gifFeatured[index].previewUrl} alt="" loading="lazy" />}<span className="absolute inset-x-0 bottom-0 bg-black/60 px-1.5 py-1 text-white">{term}</span></button>)}</div>}
                {gifQuery.trim().length < 2 && gifSubTab === "favorites" && (gifFavorites.length === 0 ? <div className="grid place-items-center gap-1 p-6 text-center text-xs text-stone-400"><b className="text-stone-600 dark:text-stone-300">Nenhum favorito ainda</b><span>Toque na estrela de um GIF para guardá-lo aqui.</span></div> : <div className="grid grid-cols-2 gap-1.5">{gifFavorites.map((gif) => <div className="relative aspect-video overflow-hidden rounded-lg" key={gif.id}><button type="button" className="h-full w-full" disabled={mediaUploading} onClick={() => void sendGif(gif)}><img className="h-full w-full object-cover" src={gif.previewUrl} alt={gif.description} loading="lazy" /></button><button type="button" className="absolute right-1 top-1 rounded-full bg-black/60 p-1 text-warn-400" onClick={() => toggleGifFavorite(gif)} aria-label="Remover dos favoritos" data-tooltip="Remover dos favoritos"><RiStarFill className="h-3 w-3 fill-current" /></button></div>)}</div>)}
                {gifLoading && gifResults.length === 0 && <TileGridSkeleton label="Buscando GIFs" columns="grid-cols-2" tiles={8} tileClassName="aspect-video !rounded-lg" />}
                {gifError && <div className="m-2 rounded-lg bg-danger-50 p-2 text-xs text-danger-700 dark:bg-danger-950/30 dark:text-danger-300">{gifError}</div>}
                {gifResults.length > 0 && <div className="grid grid-cols-2 gap-1.5">{gifResults.map((gif) => <div className="relative aspect-video overflow-hidden rounded-lg" key={gif.id}><button type="button" className="h-full w-full" disabled={mediaUploading} onClick={() => void sendGif(gif)}><img className="h-full w-full object-cover" src={gif.previewUrl} alt={gif.description} loading="lazy" /></button><button type="button" className={`absolute right-1 top-1 rounded-full bg-black/60 p-1 ${isGifFavorite(gif.id) ? "text-warn-400" : "text-white"}`} onClick={() => toggleGifFavorite(gif)} aria-label={isGifFavorite(gif.id) ? "Remover dos favoritos" : "Adicionar aos favoritos"} data-tooltip={isGifFavorite(gif.id) ? "Remover dos favoritos" : "Adicionar aos favoritos"}><RiStarFill className={`h-3 w-3 ${isGifFavorite(gif.id) ? "fill-current" : ""}`} /></button></div>)}</div>}
                </div>
                <footer className="flex shrink-0 items-center justify-between border-t border-stone-200 px-2.5 py-1.5 text-xs text-stone-400 dark:border-stone-800"><small>Powered by GIPHY</small>{gifResults.length > 0 && gifNext && <button type="button" className="font-medium text-brand-600 dark:text-brand-300" disabled={gifLoading} onClick={() => void loadMoreGifs()}>{gifLoading ? "Carregando…" : "Mais GIFs"}</button>}</footer>
              </div>}
              {mediaUploading && <small className="border-t border-stone-200 px-2.5 py-1.5 text-xs text-stone-400 dark:border-stone-800">Salvando no armazenamento privado do Dispeak…</small>}
            </div>}
            {replyingTo && <div className="mb-1.5 flex items-center gap-2 rounded-lg bg-stone-100 px-2.5 py-1.5 text-xs dark:bg-white/5"><RiReplyFill className="h-3.5 w-3.5 shrink-0 text-stone-400" /><span className="min-w-0 flex-1"><small className="block text-stone-400">Respondendo a</small><b>{replyingTo.displayName}</b> <em className="not-italic text-stone-500">{replyingTo.body || mediaKindLabel(replyingTo.mediaKind)}</em></span><IconButton size="sm" onClick={() => setReplyingTo(null)} aria-label="Cancelar resposta" title="Cancelar resposta"><RiCloseFill className="h-3.5 w-3.5" /></IconButton></div>}
            {pendingAttachments.length > 0 && <ul className="composer-attachments thin-scroll mb-1.5 flex gap-2.5 overflow-x-auto rounded-lg bg-stone-100 p-2.5 pt-3 dark:bg-white/5" aria-label="Anexos prontos para enviar">
              {pendingAttachments.map((item) => <li key={item.id} className="relative shrink-0">
                {item.kind === "image" && item.previewUrl ? <img className="h-24 w-24 rounded-md border border-stone-200 object-cover dark:border-stone-700" src={item.previewUrl} alt={`Prévia de ${item.name}`} /> : <div className="grid h-24 w-40 content-center gap-1 rounded-md border border-stone-200 bg-white p-2.5 dark:border-stone-700 dark:bg-stone-800"><RiFileTextFill className="h-6 w-6 text-brand-600 dark:text-brand-300" aria-hidden="true" /><b className="truncate text-xs font-semibold text-stone-800 dark:text-stone-100">{item.name}</b><small className="text-xs text-stone-500 dark:text-stone-400">Texto · {formatAttachmentSize(item.size)}</small></div>}
                {item.status === "uploading" && <span className="absolute inset-0 grid place-items-center rounded-md bg-stone-950/45 text-white" role="status" aria-label={`Carregando ${item.name}`}><RiLoader4Fill className="h-6 w-6 animate-spin" /></span>}
                {item.status === "failed" && <span className="absolute inset-x-0 bottom-0 rounded-b-md bg-danger-600 px-1.5 py-0.5 text-center text-xs font-semibold text-white" role="alert">Falhou</span>}
                <button type="button" className="absolute -right-2 -top-2 grid h-6 w-6 place-items-center rounded-full border border-stone-200 bg-white text-stone-600 shadow-sm hover:bg-danger-600 hover:text-white focus-visible:outline-2 focus-visible:outline-brand-500 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-300 dark:hover:bg-danger-600 dark:hover:text-white" onClick={() => removePendingAttachment(item.id)} aria-label={`Remover ${item.name}`} data-tooltip="Remover"><RiCloseFill className="h-3.5 w-3.5" /></button>
              </li>)}
            </ul>}
            {remainingChars(message) !== null && <small className={`mb-1 block text-right text-xs tabular-nums ${messageBecomesFile(message) ? "text-warn-700 dark:text-warn-300" : "text-stone-500 dark:text-stone-400"}`} aria-live="polite">{messageBecomesFile(message) ? `Passou ${-(remainingChars(message) ?? 0)} caracteres do limite: vai como mensagem.txt` : `${remainingChars(message)} caracteres restantes`}</small>}
            {mentionQuery !== null && <div className="mention-suggestions absolute inset-x-2.5 bottom-full z-[400] mb-2 max-h-56 overflow-y-auto rounded-xl border border-stone-200 bg-white shadow-2xl dark:border-stone-700 dark:bg-stone-900" role="listbox" aria-label="Pessoas para mencionar">{mentionCandidates.length > 0 ? mentionCandidates.map((candidate) => <button type="button" className="flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-stone-100 dark:hover:bg-white/5" role="option" aria-selected="false" key={candidate.id} onClick={() => insertMention(candidate)}><span className="grid h-7 w-7 shrink-0 place-items-center overflow-hidden rounded-full bg-brand-500 text-xs font-semibold text-white">{candidate.avatarUrl ? <img className="h-full w-full object-cover" src={displayedMediaUrl(candidate.avatarUrl)} alt="" /> : candidate.displayName.slice(0, 2).toUpperCase()}</span><span><b className="block text-xs">{candidate.displayName}</b><small className="text-xs text-stone-400">@{candidate.username}</small></span></button>) : <small className="block px-3 py-2 text-xs text-stone-400">Nenhuma pessoa encontrada com @{mentionQuery}</small>}</div>}
            {preferences.showTypingIndicator && typingUsers.length > 0 && <div className="mb-1 flex w-fit items-center gap-1.5 rounded-md bg-white/90 px-1.5 text-xs text-stone-400 dark:bg-stone-800/90"><i className="flex gap-0.5"><span className="h-1 w-1 animate-typing-dot rounded-full bg-stone-400" /><span className="h-1 w-1 animate-typing-dot rounded-full bg-stone-400 [animation-delay:.1s]" /><span className="h-1 w-1 animate-typing-dot rounded-full bg-stone-400 [animation-delay:.2s]" /></i><b className="text-stone-600 dark:text-stone-300">{typingUsers.length === 1 ? typingUsers[0].displayName : `${typingUsers.slice(0, 2).map((person) => person.displayName).join(" e ")}${typingUsers.length > 2 ? ` e mais ${typingUsers.length - 2}` : ""}`}</b> {typingUsers.length === 1 ? "está digitando" : "estão digitando"}</div>}
            {recordingAudio && <div className="mb-1.5 flex items-center gap-2 rounded-lg bg-danger-50 px-2.5 py-1.5 text-xs dark:bg-danger-950/30"><i className="h-2 w-2 animate-pulse rounded-full bg-danger-500" /><b>Gravando voz</b><time className="tabular-nums">{Math.floor(recordingSeconds / 60)}:{String(recordingSeconds % 60).padStart(2, "0")}</time><small className="text-stone-400">Opus 24 kbps</small><button type="button" className="ml-auto" onClick={() => stopAudioRecording(true)}>Cancelar</button><Button size="sm" variant="danger" onClick={() => stopAudioRecording(false)}><RiStopFill className="h-3 w-3" /> Enviar</Button></div>}
            <div className="flex min-h-14 items-center rounded-lg bg-stone-100 pr-[13px] dark:bg-stone-900/70"><label className="ml-3 grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-lg text-stone-500 hover:bg-stone-200 hover:text-stone-700 dark:text-stone-400 dark:hover:bg-white/10 dark:hover:text-stone-200" aria-label="Anexar imagem" data-tooltip="Anexar imagem"><RiAttachmentFill className="h-5 w-5" /><input className="visually-hidden" type="file" multiple accept="image/png,image/jpeg,image/gif,image/webp,image/avif,text/plain,.txt" disabled={recordingAudio} onChange={(event) => { attachDroppedFiles(event.target.files); event.currentTarget.value = ""; }} /></label><TextInput className="min-w-0 flex-1 !border-0 !bg-transparent !py-[17px] !pl-5 !pr-1.5 !text-base !leading-[22px] !outline-none" ref={messageInputRef} id="chat-input" value={message} onChange={(event) => changeMessage(event.target.value)} onPaste={handleComposerPaste} placeholder={messageScope === "direct" ? `Conversar com ${channel.name}` : `Conversar em #${channel.name}`} aria-label={messageScope === "direct" ? `Mensagem para ${channel.name}` : `Mensagem em #${channel.name}`} disabled={recordingAudio} /><span className="composer-actions flex shrink-0 items-center gap-2"><IconButton active={chatToolsOpen} aria-expanded={chatToolsOpen} aria-label="Abrir GIFs, figurinhas e emojis" title="GIFs, figurinhas e emojis" onClick={toggleMediaPicker} size="sm">{chatToolsOpen ? <RiCloseFill className="h-5 w-5" /> : <RiEmotionFill className="h-5 w-5" />}</IconButton><IconButton active={recordingAudio} className={recordingAudio ? "text-danger-600" : ""} disabled={mediaUploading} onClick={() => recordingAudio ? stopAudioRecording(false) : void startAudioRecording()} aria-label={recordingAudio ? "Parar e enviar gravação" : "Gravar mensagem de voz"} title={recordingAudio ? "Parar e enviar" : "Gravar mensagem de voz"} size="sm">{recordingAudio ? <RiStopFill className="h-5 w-5" /> : <RiMicFill className="h-5 w-5" />}</IconButton></span></div>
          </form>
        </section>
      </main>

      <Dialog open={Boolean(vote)} onClose={() => setVote(null)} title="Pausar a sessão sincronizada?" description="A maioria dos participantes da chamada precisa aprovar." footer={vote && <><Button onClick={() => castVote("no")} disabled={Boolean(vote.choice)}>Não</Button><Button variant="primary" onClick={() => castVote("yes")} disabled={Boolean(vote.choice)}>Sim, pausar</Button></>}>
        {vote && <div className="grid justify-items-center gap-2.5 text-center">
          <div className="h-2 w-full overflow-hidden rounded-full bg-stone-200 dark:bg-stone-800"><span className="block h-full origin-left bg-brand-500 transition-transform duration-220 ease-out" style={{ transform: `scaleX(${Math.min(1, vote.yes / Math.max(1, vote.total))})` }} /></div>
          <small className="text-sm text-stone-500 dark:text-stone-400">Sim: {vote.yes} &nbsp;|&nbsp; Não: {vote.no} &nbsp;|&nbsp; Participantes: {vote.total}</small>
        </div>}
      </Dialog>
      {streamPopouts.map(({ id, win }) => {
        const source = callSources.find((item) => item.id === id && item.stream);
        if (!source?.stream) return null;
        const label = `${source.displayName} — ${source.kind === "screen" ? "tela" : "webcam"}`;
        return <StreamPopoutWindow key={id} win={win} title={label} onClosed={() => closeStreamPopout(id, false)}>
          <div className="stream-popout relative h-full w-full bg-black" role="region" aria-label={label}>
            <CallStreamVideo stream={source.stream} fit="contain" stallName={source.kind === "screen" && !source.local ? source.displayName : undefined} sourceMinimized={source.sourceMinimized} />
            <MediaController variant="popout" label={source.displayName} kicker={source.kind === "screen" ? "Transmissão ao vivo" : "Webcam ao vivo"} bar={source.kind !== "screen"} bottomButtons={source.kind === "screen"} onFullscreenError={notifyFullscreenFailure}
              onStopWatching={source.kind === "screen" && !source.local && announcedScreens.some((item) => item.id === id) ? () => stopWatchingBroadcast(id) : undefined}
              actions={<IconButton size="sm" className="!text-stone-100 hover:!bg-white/10" onClick={() => closeStreamPopout(id)} aria-label={`Trazer ${source.displayName} de volta para a chamada`} title="Trazer de volta para a chamada"><RiPictureInPictureExitFill className="h-4 w-4" /></IconButton>} />
            <StreamAudioControl volume={streamVolumeControl(source)} className="bottom-4 left-4" contextMenu />
          </div>
        </StreamPopoutWindow>;
      })}
      {miniplayerAvailable && <Miniplayer
        label={miniplayerSource ? miniplayerSource.displayName : syncSession?.mediaTitle ?? "Sessão sincronizada"}
        kicker={miniplayerSource ? (miniplayerSource.kind === "screen" ? "Transmissão ao vivo" : "Webcam ao vivo") : "Sessão sincronizada"}
        stream={miniplayerSource?.stream ?? null}
        stallName={miniplayerSource?.kind === "screen" && !miniplayerSource.local ? miniplayerSource.displayName : undefined}
        sourceMinimized={miniplayerSource?.sourceMinimized}
        syncTitle={syncSession?.mediaTitle}
        volume={miniplayerSource ? streamVolumeControl(miniplayerSource) : syncSession?.kind === "youtube" ? (syncSession.conductor ? null : youtubeVolumeControl()) : { value: screenVolume, label: "o player sincronizado", onChange: changeScreenVolume, onToggleMute: toggleMediaAudio, onUnblock: audioPlaybackBlocked ? () => void playRemoteAudio() : null }}
        onPopOut={miniplayerSource ? () => openStreamPopout(miniplayerSource.id) : undefined}
        onReturn={() => onReturnToCall?.()}
        onClose={closeMiniplayer} />}
      <ScreenShareDialog open={shareModal} onClose={() => { setShareCaptureError(""); setShareModal(false); }} channelName={channel.name} error={shareCaptureError} desktop={isConcordDesktop() ? { sources: desktopFilteredSources, tab: desktopTab, onTabChange: (tab) => { setDesktopTab(tab); setDesktopSelectedKey(null); }, loading: desktopSourcesLoading, onRefresh: () => void refreshDesktopCaptureSources(), diagnostic: desktopDiagnostic, selectedKey: desktopSelectedKey, selectedSource: desktopSelectedSource, sourceKey: desktopSourceKey, onSelect: setDesktopSelectedKey, quality: desktopQuality, onQuality: setDesktopQuality, fps: desktopFps, onFps: setDesktopFps, captureState: desktopCaptureState, starting: desktopCaptureStarting, onStart: () => { if (desktopSelectedSource) void startDesktopGameCapture(desktopSelectedSource, desktopQuality, desktopFps); }, onStop: () => void stopCurrentScreen(true), onBrowserFallback: () => void shareScreen() } : null} web={{ profile: shareProfile, onProfile: (profile) => { setShareCaptureError(""); changeShareProfile(profile); }, fps: browserCaptureFps, onFps: setBrowserCaptureFps, audio: shareAudio, onAudio: (audio) => { setShareCaptureError(""); setShareAudio(audio); }, onShare: () => void shareScreen() }} />
      {syncModal && typeof document !== "undefined" && createPortal(<Dialog open onClose={closeSyncModal} size="lg" labelledBy={filmesJrSelected ? "filmesjr-title" : undefined} title={syncSession && !syncSession.conductor ? "Recarregar player sincronizado" : filmesJrSelected ? catalogTitleName(filmesJrSelected) : "Escolher o que assistir"} description={syncSession && !syncSession.conductor ? <>O condutor compartilhou <b className="font-semibold text-stone-800 dark:text-stone-100">{syncSession.mediaTitle}</b>. {syncSession.kind === "youtube" ? "O Dispeak reabre o player oficial do YouTube e sincroniza posição, play e pausa." : "O Dispeak carrega esse endereço diretamente no seu navegador e sincroniza somente posição, play e pausa."}</> : filmesJrSelected ? undefined : "Escolha um filme, uma série, um vídeo do YouTube ou um link direto para assistir com a sala."} footer={syncSession && !syncSession.conductor ? <Button className="w-full" variant="primary" type="submit" form="sync-reload-form">Recarregar player</Button> : undefined}>
            {syncSession && !syncSession.conductor ? null : <>
              {!filmesJrSelected && <div className="mb-4 flex gap-1.5" role="tablist" aria-label="Fonte da sessão sincronizada">
                <button type="button" role="tab" aria-selected={syncSourceTab === "catalog"} className={`flex-1 rounded-lg py-2 text-xs font-medium ${syncSourceTab === "catalog" ? "bg-brand-500 text-white" : "bg-stone-100 dark:bg-white/5"}`} onClick={() => setSyncSourceTab("catalog")}>Catálogo</button>
                <button type="button" role="tab" aria-selected={syncSourceTab === "youtube"} className={`flex-1 rounded-lg py-2 text-xs font-medium ${syncSourceTab === "youtube" ? "bg-brand-500 text-white" : "bg-stone-100 dark:bg-white/5"}`} onClick={() => setSyncSourceTab("youtube")}>YouTube</button>
                <button type="button" role="tab" aria-selected={syncSourceTab === "url"} className={`flex-1 rounded-lg py-2 text-xs font-medium ${syncSourceTab === "url" ? "bg-brand-500 text-white" : "bg-stone-100 dark:bg-white/5"}`} onClick={() => setSyncSourceTab("url")}>Link direto</button>
              </div>}

              {(syncSourceTab === "catalog" || filmesJrSelected) && <section aria-labelledby="filmesjr-title">
                {filmesJrSelected ? <article className="grid gap-4">
                <div className="relative aspect-video overflow-hidden rounded-xl">
                  <CatalogArtwork className="h-full w-full object-cover" sources={[filmesJrSelected.backdropUrl, filmesJrSelected.imageUrl]} alt="" eager />
                  <button type="button" className="absolute left-3 top-3 rounded-lg bg-black/60 px-3 py-1.5 text-xs font-medium text-white hover:bg-black/75" onClick={() => { setFilmesJrSelected(null); setFilmesJrSelectedSeason(null); }} aria-label="Voltar ao catálogo">← Catálogo</button>
                </div>
                <div className="grid gap-3">
                  <div className="flex flex-wrap gap-1.5 text-xs text-stone-500 dark:text-stone-400">
                    <span className="rounded-full bg-stone-100 px-2 py-0.5 dark:bg-white/5">{filmesJrSelected.isSeries ? "Série" : "Filme"}</span>
                    {filmesJrSelectedYear && <span className="rounded-full bg-stone-100 px-2 py-0.5 dark:bg-white/5">{filmesJrSelectedYear}</span>}
                    {filmesJrSelectedTags.map((tag) => <span className="rounded-full bg-stone-100 px-2 py-0.5 dark:bg-white/5" key={tag}>{tag}</span>)}
                  </div>
                  {filmesJrLeadPlayback && <div className="flex flex-wrap items-center gap-3">
                    {filmesJrResumePlan && filmesJrResumePlan.reason !== "start" ? <>
                      <Button variant="primary" onClick={() => startFilmesJrPlayback(filmesJrSelected, filmesJrResumePlan.playback, false, filmesJrResumePlan.positionSeconds)}><RiPlayFill className="h-4 w-4" /> {filmesJrResumePlan.resumed ? `Continuar ${catalogResumeLabel(filmesJrResumePlan.playback, filmesJrResumePlan.positionSeconds, filmesJrSelected.isSeries)}` : filmesJrResumePlan.reason === "next-episode" ? `Próximo: T${filmesJrResumePlan.playback.seasonNumber ?? 1}E${filmesJrResumePlan.playback.episodeNumber ?? 1}` : "Assistir de novo"}</Button>
                      {filmesJrResumePlan.resumed && <Button onClick={() => startFilmesJrPlayback(filmesJrSelected, filmesJrResumePlan.playback, false, 0)}><RiRestartFill className="h-4 w-4" /> Começar do início</Button>}
                      <span className="text-xs text-stone-500 dark:text-stone-400"><b className="mr-1 text-stone-700 dark:text-stone-200">{filmesJrResumePlan.resumed ? "Continua de onde a sala parou." : filmesJrResumePlan.reason === "next-episode" ? "O episódio anterior terminou." : "Vocês já terminaram."}</b>{filmesJrSelected.isSeries ? "O próximo episódio começa automaticamente." : ""}</span>
                    </> : <>
                      <Button variant="primary" onClick={() => startFilmesJrPlayback(filmesJrSelected, filmesJrResumePlan?.playback ?? filmesJrLeadPlayback, false, 0)}><RiPlayFill className="h-4 w-4" /> {filmesJrSelected.isSeries ? `Assistir T${(filmesJrResumePlan?.playback ?? filmesJrLeadPlayback).seasonNumber ?? 1}E${(filmesJrResumePlan?.playback ?? filmesJrLeadPlayback).episodeNumber ?? 1}` : "Assistir agora"}</Button>
                      <span className="text-xs text-stone-500 dark:text-stone-400"><b className="mr-1 text-stone-700 dark:text-stone-200">Reprodução contínua</b>O próximo episódio começa automaticamente.</span>
                    </>}
                  </div>}
                  {filmesJrSelected.description && <p className="text-sm text-stone-600 dark:text-stone-300">{filmesJrSelected.description}</p>}
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold">{filmesJrSelected.isSeries ? "Episódios" : "Reprodução"}</h3>
                    {filmesJrSeasons.length > 0 && <label><span className="visually-hidden">Temporada</span><Select className="w-auto" value={filmesJrActiveSeason ?? ""} onChange={(event) => setFilmesJrSelectedSeason(Number(event.target.value))}>{filmesJrSeasons.map((season) => <option key={season} value={season}>Temporada {season}</option>)}</Select></label>}
                  </div>
                  {filmesJrVisiblePlaybacks.length > 0 ? <div className="grid gap-1.5">{filmesJrVisiblePlaybacks.map((playback, index) => <div className="flex items-center gap-2" key={`${playback.seasonNumber ?? 0}-${playback.episodeNumber ?? 0}-${playback.url}`}>
                    <button type="button" className="flex flex-1 items-center gap-2.5 rounded-lg p-1.5 text-left hover:bg-stone-100 dark:hover:bg-white/5" onClick={() => startFilmesJrPlayback(filmesJrSelected, playback)}>
                      <span className="w-5 shrink-0 text-center text-xs text-stone-400">{playback.episodeNumber ?? index + 1}</span>
                      <CatalogArtwork className="h-12 w-20 shrink-0 rounded-md object-cover" sources={[playback.imageUrl, filmesJrSelected.backdropUrl, filmesJrSelected.imageUrl]} />
                      <span className="min-w-0 flex-1"><b className="block truncate text-xs">{catalogEpisodeName(playback, index)}</b><small className="text-xs text-stone-400">{catalogEpisodeCode(playback)}</small></span>
                      {catalogDurationSeconds(playback.durationMinutes) > 0 && <time className="shrink-0 text-xs text-stone-400">{Math.ceil(catalogDurationSeconds(playback.durationMinutes) / 60)} min</time>}
                    </button>
                    {playback.backupUrl && <button type="button" className="shrink-0 text-xs font-medium text-brand-600 dark:text-brand-300" onClick={() => startFilmesJrPlayback(filmesJrSelected, playback, true)}>Fonte alternativa</button>}
                  </div>)}</div> : <p className="text-xs text-stone-400">Esse título não trouxe uma URL de reprodução compatível.</p>}
                </div>
              </article> : <>
                <header className="mb-3 flex items-center justify-between"><div><b className="text-sm" id="filmesjr-title">Catálogo privado</b><small className="block text-xs text-stone-400">Filmes e séries disponíveis na sua biblioteca</small></div><span className="text-xs text-stone-400">Conta protegida pelo backend</span></header>
                <label className="relative mb-3 block" htmlFor="filmesjr-search-input"><RiSearchFill className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" /><span className="visually-hidden">Buscar filme ou série no catálogo privado</span><TextInput className="pl-9" id="filmesjr-search-input" value={filmesJrQuery} onChange={(event) => setFilmesJrQuery(event.target.value)} placeholder="Buscar filme ou série" autoComplete="off" /></label>
                {filmesJrSearching && filmesJrVisibleTitles.length === 0 && <TileGridSkeleton label="Consultando catálogo" columns="grid-cols-2 sm:grid-cols-3" tiles={6} tileClassName="aspect-[2/3] !rounded-lg" />}
                <FormError>{filmesJrSearchError}</FormError>
                {!filmesJrSearching && !filmesJrSearchError && filmesJrVisibleTitles.length === 0 && <p className="text-xs text-stone-400">Nenhum título apareceu por aqui. Use a busca para encontrar um filme ou uma série.</p>}
                {filmesJrVisibleTitles.length > 0 && <><div className="mb-2 flex items-center justify-between text-xs"><b>{filmesJrQuery.trim().length >= 2 ? "Resultados" : "Destaques"}</b><span className="text-stone-400">{filmesJrVisibleTitles.length} {filmesJrVisibleTitles.length === 1 ? "título" : "títulos"}</span></div><div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{filmesJrVisibleTitles.map((title) => <button type="button" className="group grid gap-1.5 text-left" key={title.id} onClick={() => void selectFilmesJrTitle(title)}><span className="relative aspect-[2/3] overflow-hidden rounded-lg"><CatalogArtwork className="h-full w-full object-cover" sources={[title.imageUrl, title.backdropUrl]} /><i className="absolute inset-0 grid place-items-center bg-black/0 text-white opacity-0 transition-opacity group-hover:bg-black/40 group-hover:opacity-100" aria-hidden="true"><RiPlayFill className="h-6 w-6" /></i></span><span className="min-w-0"><b className="block truncate text-xs">{catalogTitleName(title)}</b><small className="block truncate text-xs text-stone-400">{[title.isSeries ? "Série" : "Filme", catalogTitleYear(title)].filter(Boolean).join(" • ")}</small></span></button>)}</div></>}
              </>}
              </section>}

              {syncSourceTab === "youtube" && !filmesJrSelected && <section aria-labelledby="youtube-source-title">
                <header className="mb-3"><b className="text-sm" id="youtube-source-title">YouTube</b><small className="block text-xs text-stone-400">Pesquise e sincronize pelo player oficial.</small></header>
                <label className="relative mb-3 block" htmlFor="youtube-search-input"><RiSearchFill className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" /><span className="visually-hidden">Buscar vídeo no YouTube</span><TextInput className="pl-9" id="youtube-search-input" value={youtubeQuery} onChange={(event) => setYoutubeQuery(event.target.value)} placeholder="Buscar no YouTube" autoComplete="off" /></label>
                {youtubeSearching && <TileGridSkeleton label="Buscando vídeos" columns="grid-cols-1" tiles={4} tileClassName="h-14 !rounded-lg" />}
                <FormError>{youtubeSearchError}</FormError>
                {youtubeResults.length > 0 && <div className="grid gap-1.5">{youtubeResults.map((video) => <button type="button" className="flex items-center gap-2.5 rounded-lg p-1.5 text-left hover:bg-stone-100 dark:hover:bg-white/5" key={video.videoId} onClick={() => startYoutubeSync(`https://www.youtube.com/watch?v=${video.videoId}`)}><img className="h-12 w-20 shrink-0 rounded-md object-cover" src={video.thumbnailUrl} alt="" loading="lazy" /><span className="min-w-0"><b className="block truncate text-xs">{video.title}</b><small className="text-xs text-stone-400">{video.channelTitle}</small></span></button>)}</div>}
              </section>}

              {syncSourceTab === "url" && !filmesJrSelected && <section><header className="mb-3"><b className="text-sm">Link direto</b><small className="block text-xs text-stone-400">Use um arquivo MP4 ou WebM acessível por HTTPS.</small></header><form className="grid gap-3" onSubmit={(event) => {
                event.preventDefault();
                const youtubeId = extractYouTubeVideoId(syncUrl);
                if (youtubeId) startYoutubeSync(syncUrl);
                else startSyncSession(syncUrl);
              }}>
                <label className="grid gap-1.5 text-xs font-semibold text-stone-600 dark:text-stone-300" htmlFor="sync-url">Endereço do vídeo
                  <TextInput id="sync-url" name="sync-url" type="url" inputMode="url" placeholder="https://cdn.exemplo.com/video.mp4" value={syncUrl} onChange={(event) => setSyncUrl(event.target.value)} autoComplete="off" required />
                </label>
                <Button variant="primary" type="submit">Iniciar sessão</Button>
              </form></section>}
            </>}

            {syncSession && !syncSession.conductor && <form id="sync-reload-form" className="grid gap-3" onSubmit={(event) => {
              event.preventDefault();
              const youtubeId = extractYouTubeVideoId(syncUrl);
              if (syncSession.kind === "youtube" && youtubeId) { void createYoutubePlayer(youtubeId, false); setSyncModal(false); }
              else loadSyncMedia(syncUrl);
            }}>
              <label className="grid gap-1.5 text-xs font-semibold text-stone-600 dark:text-stone-300" htmlFor="sync-url">URL compartilhada pelo condutor
                <TextInput id="sync-url" name="sync-url" type="url" inputMode="url" placeholder="https://cdn.exemplo.com/video.mp4" value={syncUrl} onChange={(event) => setSyncUrl(event.target.value)} autoComplete="off" required />
              </label>
            </form>}
      </Dialog>, document.body)}
      <Toast notice={notice} onDismiss={dismissNotice} />
    </div>
  );
});

export default RoomClient;
