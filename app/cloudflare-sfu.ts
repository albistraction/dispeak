import { api } from "./api-client";

export type SfuTrackDescriptor = {
  sessionId: string;
  trackName: string;
  kind: "audio" | "video";
};

export type SfuPublication = {
  sessionId: string;
  tracks: SfuTrackDescriptor[];
};

export type SfuPublishOptions = {
  maxBitrate?: number;
  maxFramerate?: number;
  degradationPreference?: RTCDegradationPreference;
};

type CloudflareTrack = {
  mid?: string;
  trackName?: string;
  sessionId?: string;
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

  private constructor(roomId: string, sessionId: string) {
    this.roomId = roomId;
    this.sessionId = sessionId;
    this.peer = new RTCPeerConnection({
      iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }],
      bundlePolicy: "max-bundle",
    });
    this.peer.addEventListener("track", (event) => {
      const mid = event.transceiver.mid;
      if (!mid) return;
      this.trackWaiters.get(mid)?.(event.track);
      this.trackWaiters.delete(mid);
    });
  }

  static async create(roomId: string): Promise<CloudflareSfuSession | null> {
    const result = await api<{ configured: boolean; sessionId?: string }>(`/api/calls/${roomId}/sfu/sessions`, { method: "POST" });
    return result.configured && result.sessionId ? new CloudflareSfuSession(roomId, result.sessionId) : null;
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
      const additions = stream.getTracks().filter((track) => !this.published.has(track.id)).map((track) => {
        const transceiver = this.peer.addTransceiver(track, {
          direction: "sendonly",
          streams: [stream],
          // A captura de jogo pode entregar 60 fps. Fixar 30 aqui anulava a
          // preferência escolhida antes mesmo de o fluxo chegar ao SFU: menus
          // estáticos pareciam fluidos, mas gameplay em movimento engasgava.
          sendEncodings: track.kind === "video" ? [{ maxBitrate, maxFramerate, scaleResolutionDownBy: 1 }] : undefined,
        });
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
        return { sessionId: this.sessionId, tracks: [...this.published.values()].map((item) => item.descriptor) };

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
        await this.peer.setRemoteDescription(response.sessionDescription);

        for (const { track, transceiver } of additions) {
          const descriptor: SfuTrackDescriptor = { sessionId: this.sessionId, trackName: track.id, kind: track.kind as "audio" | "video" };
          this.published.set(track.id, { descriptor, transceiver });
        }
        return { sessionId: this.sessionId, tracks: additions.map(({ track }) => this.published.get(track.id)!.descriptor) };
      } catch (error) {
        for (const { transceiver } of additions) transceiver.stop();
        throw error;
      }
    });
  }

  subscribe(tracks: SfuTrackDescriptor[]): Promise<MediaStream> {
    return this.enqueue(async () => {
      this.assertOpen();
      const requested = tracks.filter((track) => !this.subscribed.has(sfuTrackKey(track)));
      const stream = new MediaStream(tracks.map((track) => this.subscribed.get(sfuTrackKey(track))).filter((track): track is MediaStreamTrack => Boolean(track)));
      if (requested.length === 0) return stream;

      const response = await this.request<CloudflareNegotiationResponse>("tracks", "POST", {
        tracks: requested.map((track) => ({ location: "remote", sessionId: track.sessionId, trackName: track.trackName })),
      });
      this.throwIfSfuError(response);
      if (!response.sessionDescription || !response.requiresImmediateRenegotiation)
        throw new Error("O SFU não iniciou a assinatura das tracks.");

      const responseTracks = response.tracks ?? [];
      const pending = requested.map((descriptor, index) => {
        const mid = responseTracks[index]?.mid;
        if (!mid) throw new Error("O SFU respondeu sem identificar uma track remota.");
        return this.waitForTrack(mid).then((track) => ({ descriptor, track }));
      });

      await this.peer.setRemoteDescription(response.sessionDescription);
      const answer = await this.peer.createAnswer();
      await this.peer.setLocalDescription(answer);
      const renegotiated = await this.request<CloudflareNegotiationResponse>("renegotiate", "PUT", {
        sessionDescription: { type: "answer", sdp: answer.sdp },
      });
      this.throwIfSfuError(renegotiated);

      for (const { descriptor, track } of await Promise.all(pending)) {
        this.subscribed.set(sfuTrackKey(descriptor), track);
        stream.addTrack(track);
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

  forgetSubscription(tracks: SfuTrackDescriptor[]) {
    for (const descriptor of tracks) {
      const key = sfuTrackKey(descriptor);
      this.subscribed.get(key)?.stop();
      this.subscribed.delete(key);
    }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.published.clear();
    for (const track of this.subscribed.values()) track.stop();
    this.subscribed.clear();
    this.trackWaiters.clear();
    this.peer.close();
  }

  private async answerServerOffer(response: CloudflareNegotiationResponse) {
    if (!response.requiresImmediateRenegotiation || !response.sessionDescription) return;
    await this.peer.setRemoteDescription(response.sessionDescription);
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

  private request<T>(operation: "tracks" | "tracks/close" | "renegotiate", method: "POST" | "PUT", body: object) {
    return api<T>(`/api/calls/${this.roomId}/sfu/sessions/${encodeURIComponent(this.sessionId)}/${operation}`, {
      method,
      body: JSON.stringify(body),
    });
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
