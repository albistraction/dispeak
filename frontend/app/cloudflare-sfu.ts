import { ApiError, api } from "./api-client";
import { SfuProxyError, classifySfuProxyError, rejectedRemoteTrack, classifyTransportState, evaluateFreezeSample, stillDownAfterGracePeriod, type FreezeSample } from "./room-client/sfu-recovery";
import { offersBaselineH264, withSfuVideoTuning } from "./room-client/sfu-sdp";
import { KEYFRAME_RESCUE_POLL_MS, stepKeyframeRescue, type KeyframeRescueState } from "./room-client/keyframe-rescue";
import { sfuLayerIdle, stepSfuLayer, type SfuLayerRid, type SfuLayerState } from "./room-client/sfu-layer";
import { publicStunServers } from "./room-client/rtc-config";
import { FrameCryptor, SFU_E2EE_ENABLED, detectE2eeSupport, type E2eeKeyStore, type E2eeSupport } from "./room-client/e2ee";
import type { SimulcastLowLayer } from "./screen-quality";

export type SfuTrackDescriptor = {
  sessionId: string;
  trackName: string;
  kind: "audio" | "video";
  /** A faixa foi publicada com camadas de simulcast (ADR 0003): quem assiste pede a camada pelo SFU. */
  simulcast?: boolean;
};

export type SfuPublication = {
  sessionId: string;
  tracks: SfuTrackDescriptor[];
  /** Os quadros saem cifrados ponta a ponta (ADR 0004). */
  e2ee?: boolean;
};

export type SfuPublishOptions = {
  maxBitrate?: number;
  maxFramerate?: number;
  degradationPreference?: RTCDegradationPreference;
  /** Camada de reserva do simulcast (simulcastLowLayer: resolução cheia e poucos fps para texto, metade da
   *  resolução para movimento). Ausente = uma camada só. */
  simulcastLow?: SimulcastLowLayer;
};

export type SfuSubscribeOptions = {
  /** sessionId de voz de quem transmite: escolhe a chave de E2EE dele. */
  senderSessionId?: string;
  /** Atraso de reprodução das faixas recebidas; null = padrão do navegador (conversa, não live). */
  jitterBufferMs?: number | null;
  /** Quem transmite anunciou E2EE: quadro em claro nessa faixa é descartado desde o primeiro. */
  requireEncrypted?: boolean;
};

/** Camadas de simulcast do SFU. A primeira é a qualidade de sempre; a outra existe só para quem não aguenta a cheia. */
export const SFU_SIMULCAST_RIDS = ["f", "h"] as const;
// Adendo de 2026-11-11 ao ADR 0003: priorityOrdering "none" — o SFU não desce de camada pela própria estimativa de banda
// (com "asciibetical" quem assistia ficou 142 s na "h" com a "f" chegando estável ao SFU). Quem desce é o espectador, com
// histerese (room-client/sfu-layer.ts, setPreferredLayer). ridNotAvailable "asciibetical": se a "f" sumir, cai na "h".
const SIMULCAST_PULL = { preferredRid: SFU_SIMULCAST_RIDS[0], priorityOrdering: "none", ridNotAvailable: "asciibetical" } as const;
/** Leitura da escolha de camada (room-client/sfu-layer.ts): uma por segundo. */
const LAYER_POLL_MS = 1_000;

// `connecting`/`connected` espelham o RTCPeerConnection cru. `recovering`
// aparece enquanto o transporte está `disconnected` — pode voltar sozinho,
// então ainda não é uma falha visível. `failed` é definitivo para esta
// sessão: quem escuta (RoomClient) deve fechar e recriar. `closed` é só
// informativo (encerramento local, não dispara recuperação).
export type SfuConnectionPhase = "connecting" | "connected" | "recovering" | "failed" | "closed";
export type SfuFreezeEvent = { trackId: string; kind: "audio" | "video"; stalledForMs: number };

// Um `disconnected` isolado (troca de rede, GC de UDP do roteador) costuma se
// resolver sozinho em 1-2s; só depois desta janela sem voltar a `connected`
// é que promovemos para `failed` e disparamos recriação de sessão.
const DISCONNECT_GRACE_MS = 4_000;
// Intervalo do watchdog de quadro congelado. O limite de tempo parado é
// deliberadamente generoso (15s, não 7s) e exige duas leituras seguidas
// confirmando (ver evaluateFreezeSample/minConsecutiveStalls) — uma tela
// estática legítima (apresentação, jogo em menu) já reduz `framesDecoded`
// sozinha; sem essa folga e essa confirmação, isso virava reconstrução
// sucessiva do SFU por um "problema" que não existe.
const FREEZE_POLL_MS = 3_000;
const FREEZE_STALL_MS = 15_000;
const FREEZE_MIN_CONSECUTIVE_STALLS = 2;
// Como numa live da Twitch, quem assiste segura um pouco de imagem antes de exibir: com o buffer padrão do WebRTC
// (dezenas de ms, feito para videochamada) qualquer variação da rede ou retransmissão atrasada virava congelamento.
// 1 s absorve isso e dá tempo da retransmissão chegar; a voz da chamada vai pela malha P2P e não é atrasada.
export const SFU_SCREEN_JITTER_BUFFER_MS = 1_000;

type CloudflareTrack = {
  mid?: string;
  trackName?: string;
  sessionId?: string;
  /** Erro por track da Cloudflare (ex.: a track remota pedida não existe mais na sessão de quem publicou). */
  errorCode?: string;
  errorDescription?: string;
};

type CloudflareNegotiationResponse = {
  sessionDescription?: RTCSessionDescriptionInit;
  requiresImmediateRenegotiation?: boolean;
  tracks?: CloudflareTrack[];
  errorCode?: string;
  errorDescription?: string;
};

type PublishedTrack = {
  descriptor: SfuTrackDescriptor;
  transceiver: RTCRtpTransceiver;
};

export function sfuTrackKey(track: SfuTrackDescriptor) {
  return `${track.sessionId}:${track.trackName}`;
}

/**
 * Uma única RTCPeerConnection do navegador para o PoP mais próximo da
 * Cloudflare. O backend só faz o proxy autenticado da negociação; mídia não
 * passa por ASP.NET/Railway e o App Secret nunca chega ao bundle.
 */
export class CloudflareSfuSession {
  private readonly roomId: string;
  readonly sessionId: string;
  private readonly peer: RTCPeerConnection;
  private readonly published = new Map<string, PublishedTrack>();
  private readonly subscribed = new Map<string, MediaStreamTrack>();
  private readonly trackWaiters = new Map<string, (track: MediaStreamTrack) => void>();
  private operationQueue: Promise<unknown> = Promise.resolve();
  private closed = false;
  private phase: SfuConnectionPhase = "connecting";
  private readonly stateListeners = new Set<(phase: SfuConnectionPhase) => void>();
  private readonly freezeListeners = new Set<(event: SfuFreezeEvent) => void>();
  private disconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly cryptor: FrameCryptor | null = null;
  private detachKeys: (() => void) | null = null;
  private freezeInterval: ReturnType<typeof setInterval> | null = null;
  private readonly freezeState = new Map<string, FreezeSample>();
  private rescueInterval: ReturnType<typeof setInterval> | null = null;
  private readonly rescueState = new Map<string, KeyframeRescueState>();
  private layerInterval: ReturnType<typeof setInterval> | null = null;
  // Assinaturas de vídeo com simulcast, pela id da faixa recebida: camada pedida (com histerese) e pedidos de quadro-chave do resgate.
  private readonly layerSelection = new Map<string, { descriptor: SfuTrackDescriptor; state: SfuLayerState; rescues: number; busy: boolean }>();
  // Ver withHardwareH264 (room-client/sfu-sdp.ts): o perfil H.264 que usa a placa de vídeo.
  private readonly hardwareH264 = typeof RTCRtpSender !== "undefined" && typeof RTCRtpSender.getCapabilities === "function" && offersBaselineH264(RTCRtpSender.getCapabilities("video")?.codecs);

  private constructor(roomId: string, sessionId: string, iceServers: RTCIceServer[], keys: E2eeKeyStore | null, support: E2eeSupport) {
    this.roomId = roomId;
    this.sessionId = sessionId;
    this.peer = new RTCPeerConnection({
      // createEncodedStreams (Chromium antigo) só existe com esta opção; RTCRtpScriptTransform não precisa dela.
      ...(keys && support === "legacy" ? { encodedInsertableStreams: true } : {}),
      // STUN do backend (ICE_STUN_URLS) e o TURN efêmero da malha (sfuIceServers em rtc-config.ts); o STUN local
      // é só o último recurso (ADR 0002).
      iceServers: iceServers.length ? iceServers : publicStunServers.slice(0, 1),
      bundlePolicy: "max-bundle",
    });
    this.peer.addEventListener("track", (event) => {
      const mid = event.transceiver.mid;
      if (!mid) return;
      this.trackWaiters.get(mid)?.(event.track);
      this.trackWaiters.delete(mid);
    });
    this.peer.addEventListener("connectionstatechange", () => this.handleConnectionStateChange());
    this.peer.addEventListener("iceconnectionstatechange", () => this.handleConnectionStateChange());
    if (keys && support) {
      this.cryptor = new FrameCryptor(support, (sender) => keys.reportMissing(sender));
      this.detachKeys = keys.attach(this.cryptor);
    }
    this.startFreezeWatchdog();
    if (this.cryptor) this.rescueInterval = setInterval(() => void this.pollKeyframeRescue(), KEYFRAME_RESCUE_POLL_MS);
    this.layerInterval = setInterval(() => void this.pollLayerSelection(), LAYER_POLL_MS);
  }

  // Escolha da camada do simulcast (room-client/sfu-layer.ts): uma leitura por segundo de cada assinatura com camadas.
  // A troca só sai com problema sustentado na "f" ou calma longa na "h"; se o pedido falhar, o estado anterior fica.
  private async pollLayerSelection() {
    if (this.closed || this.layerSelection.size === 0 || this.phase !== "connected") return;
    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      // aba escondida não decodifica de verdade: recomeça a referência para o intervalo não virar "problema"
      for (const entry of this.layerSelection.values()) entry.state = { ...entry.state, last: null };
      return;
    }
    let report: RTCStatsReport;
    try { report = await this.peer.getStats(); }
    catch { return; }
    const now = Date.now();
    for (const stat of report.values()) {
      if (stat.type !== "inbound-rtp" || stat.kind !== "video") continue;
      const entry = this.layerSelection.get(String(stat.trackIdentifier ?? ""));
      if (!entry || entry.busy) continue;
      const previous = entry.state;
      const step = stepSfuLayer(previous, {
        at: now, framesReceived: Number(stat.framesReceived ?? 0), bytesReceived: Number(stat.bytesReceived ?? 0), packetsReceived: Number(stat.packetsReceived ?? 0),
        packetsLost: Number(stat.packetsLost ?? 0), nackCount: Number(stat.nackCount ?? 0), freezeCount: Number(stat.freezeCount ?? 0), pliCount: Number(stat.pliCount ?? 0), keyframeRescues: entry.rescues,
        frameWidth: typeof stat.frameWidth === "number" ? stat.frameWidth : null,
      });
      entry.state = step.state;
      if (!step.request) continue;
      const rid = step.request;
      entry.busy = true;
      console.warn(`Dispeak: pedindo a camada "${rid}" da transmissão ao SFU`, step.reason);
      void this.setPreferredLayer(entry.descriptor, rid)
        .catch((error) => { entry.state = { ...previous, last: step.state.last }; console.warn("Dispeak: o SFU recusou a troca de camada", error); })
        .finally(() => { entry.busy = false; });
    }
  }

  /** Pede ao SFU outra camada do simulcast de uma assinatura (tracks/update, pelo proxy do backend); o SFU manda um
   *  quadro-chave da camada nova. Sem efeito em assinatura sem camadas ou que já saiu. */
  setPreferredLayer(descriptor: SfuTrackDescriptor, rid: SfuLayerRid): Promise<void> {
    return this.enqueue(async () => {
      if (this.closed || !descriptor.simulcast) return;
      const track = this.subscribed.get(sfuTrackKey(descriptor));
      const mid = track ? this.peer.getTransceivers().find((transceiver) => transceiver.receiver.track === track)?.mid ?? null : null;
      if (!mid) return;
      const response = await this.request<CloudflareNegotiationResponse>("tracks/update", "PUT", {
        tracks: [{ location: "remote", sessionId: descriptor.sessionId, trackName: descriptor.trackName, mid, simulcast: { ...SIMULCAST_PULL, preferredRid: rid } }],
      });
      this.throwIfSfuError(response);
      const failed = response.tracks?.find((item) => item.errorCode);
      if (failed) throw new Error(failed.errorDescription || `Falha SFU: ${failed.errorCode}`);
      await this.answerServerOffer(response);
    });
  }

  // Resgate de quadro-chave (room-client/keyframe-rescue.ts): pacote perdido que o SFU não retransmite trava a imagem
  // até o navegador pedir quadro-chave sozinho (~2,5 s); aqui o pedido sai em ~0,6 s. Só com E2EE: o pedido vai pela
  // transformação de quadros (RTCRtpScriptTransformer.sendKeyFrameRequest).
  private async pollKeyframeRescue() {
    if (this.closed || !this.cryptor || this.subscribed.size === 0 || this.phase !== "connected") return;
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    let report: RTCStatsReport;
    try { report = await this.peer.getStats(); }
    catch { return; }
    const now = Date.now();
    const seen = new Set<string>();
    for (const stat of report.values()) {
      if (stat.type !== "inbound-rtp" || stat.kind !== "video") continue;
      const trackId = String(stat.trackIdentifier ?? stat.id);
      seen.add(trackId);
      const { state, request } = stepKeyframeRescue(this.rescueState.get(trackId), { framesReceived: Number(stat.framesReceived ?? 0), bytesReceived: Number(stat.bytesReceived ?? 0), nackCount: Number(stat.nackCount ?? 0) }, now);
      this.rescueState.set(trackId, state);
      if (!request) continue;
      const receiver = this.peer.getReceivers().find((candidate) => candidate.track?.id === trackId);
      const sent = receiver ? this.cryptor.requestKeyFrame(receiver) : false;
      const layer = this.layerSelection.get(trackId);
      if (layer) layer.rescues += 1;
      console.warn("Dispeak: imagem travada esperando retransmissão; pedindo quadro-chave", sent ? "pedido enviado" : "sem como pedir neste navegador");
    }
    for (const trackId of [...this.rescueState.keys()]) if (!seen.has(trackId)) this.rescueState.delete(trackId);
  }

  /** Os quadros desta sessão são cifrados ponta a ponta (ADR 0004). */
  get e2ee(): boolean { return this.cryptor !== null; }

  /** Contadores do worker de criptografia (painel de depuração e relatório de diagnóstico). */
  get e2eeStats() { return this.cryptor?.stats ?? null; }

  /** Assina mudanças de fase (`connecting|connected|recovering|failed|closed`). Devolve a função para cancelar. */
  onStateChange(listener: (phase: SfuConnectionPhase) => void): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  /** Assina detecção de track travada (getStats sem avanço de quadro por FREEZE_STALL_MS). */
  onFreeze(listener: (event: SfuFreezeEvent) => void): () => void {
    this.freezeListeners.add(listener);
    return () => this.freezeListeners.delete(listener);
  }

  get connectionPhase(): SfuConnectionPhase {
    return this.phase;
  }

  /** getStats() de uma faixa publicada ou assinada por esta sessão (painel de depuração de admin); null se a faixa não é daqui. */
  async getTrackStats(track: MediaStreamTrack): Promise<RTCStatsReport | null> {
    try { return await this.peer.getStats(track); } catch { return null; }
  }

  /** getStats() da conexão inteira (par de candidatos: RTT ao SFU e upload estimado) para o popover "Conexão de voz" e o teste de conexão. */
  async getConnectionReport(): Promise<RTCStatsReport | null> {
    if (this.closed) return null;
    try { return await this.peer.getStats(); } catch { return null; }
  }

  /** Se esta sessão está publicando (transmitindo) e/ou assinando (assistindo) alguma faixa. */
  get activity(): { publishing: boolean; watching: boolean } {
    return { publishing: this.published.size > 0, watching: this.subscribed.size > 0 };
  }

  private setPhase(next: SfuConnectionPhase) {
    if (this.phase === next) return;
    this.phase = next;
    for (const listener of this.stateListeners) {
      try { listener(next); } catch { /* um assinante quebrado não pode derrubar os demais */ }
    }
  }

  private clearDisconnectTimer() {
    if (this.disconnectTimer === null) return;
    clearTimeout(this.disconnectTimer);
    this.disconnectTimer = null;
  }

  private handleConnectionStateChange() {
    if (this.closed) return;
    const transport = classifyTransportState(this.peer.connectionState, this.peer.iceConnectionState);
    if (transport === "connected") { this.clearDisconnectTimer(); this.setPhase("connected"); return; }
    if (transport === "failed") { this.clearDisconnectTimer(); this.setPhase("failed"); return; }
    if (transport === "disconnected") {
      // Não promove a `failed` na hora — dá uma janela para o transporte se
      // recompor sozinho (troca de rede rápida, GC de porta NAT) antes de
      // avisar o RoomClient que precisa recriar a sessão inteira.
      this.setPhase("recovering");
      if (this.disconnectTimer === null) {
        this.disconnectTimer = setTimeout(() => {
          this.disconnectTimer = null;
          if (this.closed) return;
          if (stillDownAfterGracePeriod(this.peer.connectionState, this.peer.iceConnectionState)) this.setPhase("failed");
        }, DISCONNECT_GRACE_MS);
      }
      return;
    }
    if (transport === "connecting") this.setPhase("connecting");
  }

  private startFreezeWatchdog() {
    this.freezeInterval = setInterval(() => void this.pollFreezeWatchdog(), FREEZE_POLL_MS);
  }

  private async pollFreezeWatchdog() {
    if (this.closed || this.subscribed.size === 0) return;
    // Aba em segundo plano/suspensa: navegadores throttlam ou param de
    // decodificar vídeo de propósito nesse estado — não é uma trava real, e
    // reagir aqui só ia disparar reconstrução do SFU assim que a aba
    // voltasse a ficar visível (quando o freeze "aparecer" de repente).
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    // Conexão já sabidamente ruim tem seu próprio caminho de recuperação
    // (connectionstatechange/iceconnectionstatechange) — não duplica aviso.
    if (this.phase !== "connected") return;
    let report: RTCStatsReport;
    try { report = await this.peer.getStats(); }
    catch { return; }
    const now = Date.now();
    const subscribedTracks = [...this.subscribed.values()];
    for (const stat of report.values()) {
      if (stat.type !== "inbound-rtp") continue;
      const kind = stat.kind as "audio" | "video" | undefined;
      if (kind !== "video") continue; // "congelado" só faz sentido para vídeo; áudio silencioso não é o mesmo sintoma
      const trackId = String(stat.trackIdentifier ?? stat.id);
      const track = subscribedTracks.find((candidate) => candidate.id === trackId);
      // Track já encerrada/mutada pelo navegador não é uma trava que recriar
      // a sessão SFU resolve — `attachRemoteTrack`/o listener de "ended" já
      // cuida da remoção quando for o caso.
      if (track && (track.readyState === "ended" || track.muted)) { this.freezeState.delete(trackId); continue; }
      const framesDecoded = Number(stat.framesDecoded ?? stat.framesReceived ?? 0);
      const bytesReceived = Number(stat.bytesReceived ?? 0);
      const { sample, shouldNotify } = evaluateFreezeSample(this.freezeState.get(trackId), { framesDecoded, bytesReceived }, now, { stallThresholdMs: FREEZE_STALL_MS, minConsecutiveStalls: FREEZE_MIN_CONSECUTIVE_STALLS });
      this.freezeState.set(trackId, sample);
      if (shouldNotify) {
        const stalledForMs = now - sample.lastAdvanceAt;
        for (const listener of this.freezeListeners) {
          try { listener({ trackId, kind: "video", stalledForMs }); }
          catch { /* um assinante quebrado não pode derrubar os demais */ }
        }
      }
    }
    for (const trackId of [...this.freezeState.keys()])
      if (!subscribedTracks.some((track) => track.id === trackId)) this.freezeState.delete(trackId);
  }

  /**
   * `keys` liga a criptografia ponta a ponta. Navegador sem Encoded Transform devolve null sem nem chamar o
   * backend: este cliente se comporta como num deploy sem SFU (a tela e a webcam vão pela malha, que já é ponta a
   * ponta, e como espectador pede a transmissão por P2P). Nunca publica nem assiste pelo SFU em claro.
   */
  static async create(roomId: string, iceServers: RTCIceServer[] = [], keys: E2eeKeyStore | null = null): Promise<CloudflareSfuSession | null> {
    const encrypt = Boolean(keys) && SFU_E2EE_ENABLED;
    const support = encrypt ? detectE2eeSupport() : null;
    if (encrypt && !support) {
      console.warn("Dispeak: este navegador não cifra quadros (Encoded Transform); o SFU fica de fora e a mídia vai por P2P");
      return null;
    }
    const result = await api<{ configured: boolean; sessionId?: string }>(`/api/calls/${roomId}/sfu/sessions`, { method: "POST" });
    return result.configured && result.sessionId ? new CloudflareSfuSession(roomId, result.sessionId, iceServers, encrypt ? keys : null, support) : null;
  }

  /** Credenciais TURN renovadas (scheduleTurnRefresh): sem isto, uma transmissão relayada por mais de uma hora
   *  perdia a alocação quando a credencial usada na criação expirava. Não mexe na rota em uso. */
  updateIceServers(iceServers: RTCIceServer[]) {
    if (this.closed || !iceServers.length) return;
    try { this.peer.setConfiguration({ ...this.peer.getConfiguration(), iceServers }); }
    catch (error) { console.warn("Dispeak: o navegador recusou renovar os servidores ICE do SFU", error); }
  }

  publish(stream: MediaStream, options: SfuPublishOptions = {}): Promise<SfuPublication> {
    return this.enqueue(async () => {
      this.assertOpen();
      const maxBitrate = Number.isFinite(options.maxBitrate)
        ? Math.max(300_000, Math.min(20_000_000, Math.round(options.maxBitrate!)))
        : 8_000_000;
      const maxFramerate = Number.isFinite(options.maxFramerate)
        ? Math.max(1, Math.min(60, Math.round(options.maxFramerate!)))
        : 30;
      const low = options.simulcastLow && Number.isFinite(options.simulcastLow.maxBitrate)
        ? {
            maxBitrate: Math.max(150_000, Math.min(maxBitrate, Math.round(options.simulcastLow.maxBitrate))),
            maxFramerate: Math.max(1, Math.min(maxFramerate, Math.round(options.simulcastLow.maxFramerate))),
            scaleResolutionDownBy: Math.max(1, options.simulcastLow.scaleResolutionDownBy),
          }
        : null;
      const additions = stream.getTracks().filter((track) => !this.published.has(track.id)).map((track) => {
        const transceiver = this.peer.addTransceiver(track, {
          direction: "sendonly",
          streams: [stream],
          // A captura de jogo pode entregar 60 fps. Fixar 30 aqui anulava a
          // preferência escolhida antes mesmo de o fluxo chegar ao SFU: menus
          // estáticos pareciam fluidos, mas gameplay em movimento engasgava.
          // Simulcast (ADR 0003): "f" é a mesma codificação de antes; "h" (a reserva) só existe para o espectador
          // cujo download não aguenta a cheia — o SFU escolhe por espectador.
          sendEncodings: track.kind !== "video" ? undefined : low === null
            ? [{ maxBitrate, maxFramerate, scaleResolutionDownBy: 1 }]
            : [
                { rid: SFU_SIMULCAST_RIDS[0], maxBitrate, maxFramerate, scaleResolutionDownBy: 1 },
                { rid: SFU_SIMULCAST_RIDS[1], ...low },
              ],
        });
        // Cifra antes de qualquer quadro sair (a transformação precisa existir antes da negociação).
        this.cryptor?.attach(transceiver.sender, { mode: "send", kind: track.kind });
        if (track.kind === "video" && typeof RTCRtpSender.getCapabilities === "function") {
          const capabilities = RTCRtpSender.getCapabilities("video");
          const h264 = capabilities?.codecs.filter((codec) => codec.mimeType.toLowerCase() === "video/h264") ?? [];
          if (h264.length) {
            try { transceiver.setCodecPreferences([...h264, ...(capabilities?.codecs.filter((codec) => codec.mimeType.toLowerCase() !== "video/h264") ?? [])]); }
            catch { /* navegador antigo: deixa a seleção WebRTC padrão */ }
          }
        }
        return { track, transceiver };
      });
      if (additions.length === 0)
        return { sessionId: this.sessionId, tracks: [...this.published.values()].map((item) => item.descriptor), e2ee: this.e2ee };

      try {
        // `sendEncodings` define os tetos; a preferência abaixo impede o
        // Chromium de preservar resolução à custa de derrubar a cadência em
        // gameplay. Nem todo navegador aceita isso antes da negociação, por
        // isso a configuração é oportunista e não bloqueia a transmissão.
        await Promise.all(additions.filter(({ track }) => track.kind === "video").map(async ({ transceiver }) => {
          if (!options.degradationPreference) return;
          try {
            const parameters = transceiver.sender.getParameters();
            parameters.degradationPreference = options.degradationPreference;
            await transceiver.sender.setParameters(parameters);
          } catch { /* segue com a política padrão do navegador */ }
        }));
        const offer = await this.peer.createOffer();
        await this.peer.setLocalDescription(offer);
        if (additions.some(({ transceiver }) => !transceiver.mid)) throw new Error("O navegador não identificou as tracks da publicação.");
        const response = await this.request<CloudflareNegotiationResponse>("tracks", "POST", {
          sessionDescription: { type: "offer", sdp: offer.sdp },
          tracks: additions.map(({ track, transceiver }) => ({
            location: "local",
            mid: transceiver.mid,
            trackName: track.id,
            kind: track.kind,
          })),
        });
        this.throwIfSfuError(response);
        if (!response.sessionDescription) throw new Error("O SFU não devolveu a resposta da publicação.");
        await this.peer.setRemoteDescription(withSfuVideoTuning(response.sessionDescription, this.hardwareH264));

        for (const { track, transceiver } of additions) {
          const descriptor: SfuTrackDescriptor = { sessionId: this.sessionId, trackName: track.id, kind: track.kind as "audio" | "video" };
          // O navegador que não aceita duas camadas negocia uma só, sem erro: só anuncia simulcast se ficou.
          if (track.kind === "video" && (transceiver.sender.getParameters().encodings?.length ?? 0) > 1) descriptor.simulcast = true;
          this.published.set(track.id, { descriptor, transceiver });
        }
        return { sessionId: this.sessionId, tracks: additions.map(({ track }) => this.published.get(track.id)!.descriptor), e2ee: this.e2ee };
      } catch (error) {
        for (const { transceiver } of additions) transceiver.stop();
        throw error;
      }
    });
  }

  // Devolve o RTCRtpSender de vídeo de uma publicação para quem precisa
  // reajustar bitrate/resolução depois (warmup, perda de pacote — ver
  // tuneScreenSenders em room-client.tsx). `publish()` só fixa o teto inicial
  // uma vez; sem este acesso, a publicação via SFU nunca era retunada depois
  // do primeiro quadro, diferente do que já acontecia na malha P2P.
  videoSenderFor(publication: SfuPublication): RTCRtpSender | null {
    const track = publication.tracks.find((item) => item.kind === "video");
    if (!track) return null;
    return this.published.get(track.trackName)?.transceiver.sender ?? null;
  }

  subscribe(tracks: SfuTrackDescriptor[], options: SfuSubscribeOptions = {}): Promise<MediaStream> {
    return this.enqueue(async () => {
      this.assertOpen();
      const requested = tracks.filter((track) => !this.subscribed.has(sfuTrackKey(track)));
      const stream = new MediaStream(tracks.map((track) => this.subscribed.get(sfuTrackKey(track))).filter((track): track is MediaStreamTrack => Boolean(track)));
      if (requested.length === 0) return stream;

      const response = await this.request<CloudflareNegotiationResponse>("tracks", "POST", {
        tracks: requested.map((track) => ({
          location: "remote",
          sessionId: track.sessionId,
          trackName: track.trackName,
          // Só a quem anunciou camadas: publicador antigo (uma camada) continua funcionando.
          ...(track.kind === "video" && track.simulcast ? { simulcast: SIMULCAST_PULL } : {}),
        })),
      });
      this.throwIfSfuError(response);
      // A Cloudflare não tem a track de quem transmite (a sessão dele caiu lá, mas o app dele ainda anuncia a publicação):
      // vira o mesmo sinal tipado do registro perdido no proxy, para quem assiste pedir a republicação em vez de só
      // repetir a assinatura (medido em 2026-11-10: 20 min no P2P repetindo "respondeu sem identificar uma track remota").
      const rejected = rejectedRemoteTrack(requested.length, response.tracks);
      if (rejected) throw new SfuProxyError(`A transmissão não está mais no servidor de transmissão${rejected.description ? ` (${rejected.description})` : ""}.`, "remote-track-unavailable");
      if (!response.sessionDescription || !response.requiresImmediateRenegotiation)
        throw new Error("O SFU não iniciou a assinatura das tracks.");

      const responseTracks = response.tracks ?? [];
      const pending = requested.map((descriptor, index) => {
        const mid = responseTracks[index]?.mid;
        if (!mid) throw new Error("O SFU respondeu sem identificar uma track remota.");
        const waiter = this.waitForTrack(mid).then((track) => ({ descriptor, track }));
        // waitForTrack() já arma o timeout de 10s aqui, mas só ganhamos um
        // catch de verdade mais abaixo, em `Promise.all(pending)` — depois de
        // vários awaits de rede (setRemoteDescription/createAnswer/
        // setLocalDescription/renegotiate). Se o timeout disparar antes
        // disso (mais fácil agora, com a latência maior até o backend), o
        // navegador já registra a rejeição como "uncaught (in promise)"
        // nesse instante, mesmo o catch de quem chamou subscribe() acabando
        // pegando o erro segundos depois. Este catch vazio só marca a
        // promise como "tratada" cedo — a rejeição real continua fluindo
        // normalmente por `Promise.all(pending)`, sem ser engolida aqui.
        waiter.catch(() => {});
        return waiter;
      });

      await this.peer.setRemoteDescription(withSfuVideoTuning(response.sessionDescription, this.hardwareH264));
      // Decifra desde o primeiro quadro: a transformação entra antes da resposta, quando a mídia ainda não flui.
      if (this.cryptor) {
        for (const [index, descriptor] of requested.entries()) {
          const receiver = this.peer.getTransceivers().find((transceiver) => transceiver.mid === responseTracks[index]?.mid)?.receiver;
          if (receiver) this.cryptor.attach(receiver, { mode: "recv", kind: descriptor.kind, sender: options.senderSessionId ?? descriptor.sessionId, requireEncrypted: Boolean(options.requireEncrypted) });
        }
      }
      try {
        const answer = await this.peer.createAnswer();
        await this.peer.setLocalDescription(answer);
        const renegotiated = await this.request<CloudflareNegotiationResponse>("renegotiate", "PUT", {
          sessionDescription: { type: "answer", sdp: answer.sdp },
        });
        this.throwIfSfuError(renegotiated);
      } catch (error) {
        // Sem isto, uma resposta que falhou no meio deixava a PeerConnection em
        // "have-remote-offer": toda operação seguinte desta sessão (inclusive
        // as outras transmissões assistidas) falhava até recriar a sessão.
        if (this.peer.signalingState === "have-remote-offer") await this.peer.setLocalDescription({ type: "rollback" }).catch(() => undefined);
        throw error;
      }

      for (const { descriptor, track } of await Promise.all(pending)) {
        this.subscribed.set(sfuTrackKey(descriptor), track);
        stream.addTrack(track);
        // Vídeo e áudio da tela com o mesmo atraso para continuarem sincronizados.
        const receiver = this.peer.getTransceivers().find((transceiver) => transceiver.receiver.track === track)?.receiver;
        const jitterBufferMs = options.jitterBufferMs === undefined ? SFU_SCREEN_JITTER_BUFFER_MS : options.jitterBufferMs;
        if (receiver && jitterBufferMs !== null && "jitterBufferTarget" in receiver) receiver.jitterBufferTarget = jitterBufferMs;
        // assinatura com camadas: começa na "f" e a escolha da camada (pollLayerSelection) passa a acompanhar
        if (descriptor.kind === "video" && descriptor.simulcast) this.layerSelection.set(track.id, { descriptor, state: sfuLayerIdle(Date.now()), rescues: 0, busy: false });
      }
      return stream;
    });
  }

  unpublish(publication: SfuPublication): Promise<void> {
    return this.enqueue(async () => {
      const closing = publication.tracks.map((track) => this.published.get(track.trackName)).filter((item): item is PublishedTrack => Boolean(item));
      if (closing.length === 0 || this.closed) return;
      const response = await this.request<CloudflareNegotiationResponse>("tracks/close", "PUT", {
        tracks: closing.map((item) => ({
          location: "local",
          mid: item.transceiver.mid,
          trackName: item.descriptor.trackName,
        })),
      });
      this.throwIfSfuError(response);
      for (const item of closing) {
        item.transceiver.stop();
        this.published.delete(item.descriptor.trackName);
      }
      await this.answerServerOffer(response);
    });
  }

  /** Para de receber as tracks no próprio SFU, não só localmente: sem isso o PoP continua mandando o vídeo para quem nem está assistindo.
   *  `force: true` fecha sem renegociar — o Cloudflare recusa o fechamento sem uma oferta nova quando ele é falso (medido em 2026-10-30). */
  unsubscribe(tracks: SfuTrackDescriptor[]): Promise<void> {
    return this.enqueue(async () => {
      const closing = tracks.map((descriptor) => {
        const track = this.subscribed.get(sfuTrackKey(descriptor));
        const mid = track ? this.peer.getTransceivers().find((transceiver) => transceiver.receiver.track === track)?.mid ?? null : null;
        return { descriptor, mid };
      });
      this.forgetSubscription(tracks);
      const open = closing.filter((item): item is { descriptor: SfuTrackDescriptor; mid: string } => item.mid !== null);
      if (open.length === 0 || this.closed) return;
      const response = await this.request<CloudflareNegotiationResponse>("tracks/close", "PUT", {
        tracks: open.map(({ descriptor, mid }) => ({ location: "remote", mid, trackName: descriptor.trackName, sessionId: descriptor.sessionId })),
        force: true,
      });
      this.throwIfSfuError(response);
    });
  }

  forgetSubscription(tracks: SfuTrackDescriptor[]) {
    for (const descriptor of tracks) {
      const key = sfuTrackKey(descriptor);
      const track = this.subscribed.get(key);
      if (track) this.layerSelection.delete(track.id);
      track?.stop();
      this.subscribed.delete(key);
    }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.clearDisconnectTimer();
    if (this.freezeInterval !== null) { clearInterval(this.freezeInterval); this.freezeInterval = null; }
    if (this.rescueInterval !== null) { clearInterval(this.rescueInterval); this.rescueInterval = null; }
    if (this.layerInterval !== null) { clearInterval(this.layerInterval); this.layerInterval = null; }
    this.layerSelection.clear();
    this.freezeState.clear();
    this.published.clear();
    for (const track of this.subscribed.values()) track.stop();
    this.subscribed.clear();
    this.trackWaiters.clear();
    this.stateListeners.clear();
    this.freezeListeners.clear();
    this.peer.close();
    this.detachKeys?.();
    this.detachKeys = null;
    this.cryptor?.close();
    // Melhor esforço: apaga o registro de autorização no backend (backplane) em vez de deixá-lo
    // vivo até o TTL. Falhar aqui não importa — o TTL limpa de qualquer jeito.
    void api<void>(`/api/calls/${this.roomId}/sfu/sessions/${encodeURIComponent(this.sessionId)}`, { method: "DELETE", keepalive: true }).catch(() => undefined);
    // Encerramento explícito nunca precisa de aviso: quem chamou close() já
    // sabe que está descartando esta sessão (por isso os listeners já foram
    // limpos acima, sem disparar "closed" para ninguém).
    this.phase = "closed";
  }

  private async answerServerOffer(response: CloudflareNegotiationResponse) {
    if (!response.requiresImmediateRenegotiation || !response.sessionDescription) return;
    await this.peer.setRemoteDescription(withSfuVideoTuning(response.sessionDescription, this.hardwareH264));
    const answer = await this.peer.createAnswer();
    await this.peer.setLocalDescription(answer);
    const result = await this.request<CloudflareNegotiationResponse>("renegotiate", "PUT", {
      sessionDescription: { type: "answer", sdp: answer.sdp },
    });
    this.throwIfSfuError(result);
  }

  private waitForTrack(mid: string): Promise<MediaStreamTrack> {
    return new Promise((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        this.trackWaiters.delete(mid);
        reject(new Error("A track do SFU não chegou a tempo."));
      }, 10_000);
      this.trackWaiters.set(mid, (track) => {
        window.clearTimeout(timeout);
        resolve(track);
      });
    });
  }

  private async request<T>(operation: "tracks" | "tracks/close" | "tracks/update" | "renegotiate", method: "POST" | "PUT", body: object) {
    try {
      return await api<T>(`/api/calls/${this.roomId}/sfu/sessions/${encodeURIComponent(this.sessionId)}/${operation}`, {
        method,
        body: JSON.stringify(body),
      });
    } catch (error) {
      // Registro do proxy perdido (restart do backend sem Redis, TTL) vira um
      // sinal tipado: o RoomClient decide republicar ou pedir republicação,
      // em vez de só mostrar um toast e deixar a transmissão "ao vivo" morta.
      const failure = error instanceof ApiError ? classifySfuProxyError(error.status, error.code, error.message) : null;
      if (failure) throw new SfuProxyError(error instanceof Error ? error.message : "Sessão SFU inválida.", failure);
      throw error;
    }
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const run = this.operationQueue.then(operation, operation);
    this.operationQueue = run.then(() => undefined, () => undefined);
    return run;
  }

  private assertOpen() {
    if (this.closed) throw new Error("A sessão SFU já foi encerrada.");
  }

  private throwIfSfuError(response: CloudflareNegotiationResponse) {
    if (response.errorCode) throw new Error(response.errorDescription || `Falha SFU: ${response.errorCode}`);
  }
}
