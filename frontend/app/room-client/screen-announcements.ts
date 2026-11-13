// Anúncios de tela e webcam que chegam a quem assiste (datachannel `media_state`, WebSocket `sfu_media_state` e o
// snapshot de `signal_ready`/`peer_joined`). Antes eram dois mapas paralelos no room-client (todos os anúncios e só
// as telas assináveis pelo SFU) que dessincronizavam: uma parada apagava de um e a capa "Assistir" ficava no outro —
// a "transmissão fantasma" que, ao clicar, esperava 24 s e dava "A mídia não chegou". Agora é uma estrutura só,
// chave `${sessionId}:${streamId}`, e o backend é a fonte da verdade (o snapshot substitui o que sobrou).
// Pura (sem DOM nem React) para o teste executar (tests/screen-announcements.test.mjs).
import type { SfuTrackDescriptor } from "../cloudflare-sfu";

export type AnnouncedKind = "screen" | "camera";
export type MediaAnnouncement = {
  id: string;
  sessionId: string;
  userId: string;
  streamId: string;
  kind: AnnouncedKind;
  displayName: string;
  transport: "mesh" | "sfu";
  /** Faixas para assinar no SFU (vazio na malha). */
  tracks: SfuTrackDescriptor[];
  /** Assinar exigindo quadro cifrado (ADR 0004). */
  requireEncrypted: boolean;
};
/** Anúncio guardado pelo backend no registro da sessão (`signal_ready.peers[].media`, `peer_joined.media`). */
export type SnapshotMedia = { kind: AnnouncedKind; streamId: string; sfuSessionId: string; sfuTracks: SfuTrackDescriptor[]; e2ee?: boolean | null };
export type SnapshotPeer = { sessionId: string; screenSharing?: boolean | null; media?: readonly SnapshotMedia[] | null };

export function announcementId(sessionId: string, streamId: string) { return `${sessionId}:${streamId}`; }

/** ADR 0004: só um `e2ee: false` explícito (cliente antigo que anunciou em claro) assina sem exigir cifra. Campo
 * ausente ou perdido no caminho = exige cifrado — nunca assistir em claro pelo SFU por falta de informação. */
export function requiresEncryption(e2ee: boolean | null | undefined) { return e2ee !== false; }

/** Só faixas da própria sessão SFU anunciada, de tipo conhecido e com nome. */
export function safeSfuTracks(sfuSessionId: string | null | undefined, tracks: readonly SfuTrackDescriptor[] | null | undefined): SfuTrackDescriptor[] {
  if (!sfuSessionId || !tracks?.length) return [];
  return tracks
    .filter((track) => track.sessionId === sfuSessionId && (track.kind === "audio" || track.kind === "video") && typeof track.trackName === "string" && track.trackName.length > 0)
    .map((track) => ({ sessionId: track.sessionId, trackName: track.trackName, kind: track.kind, ...(track.simulcast === true ? { simulcast: true } : {}) }));
}

/** Tela que dá para assinar sob demanda (a capa "Assistir transmissão"). */
export function isWatchableScreen(item: MediaAnnouncement | undefined): item is MediaAnnouncement {
  return Boolean(item && item.kind === "screen" && item.transport === "sfu" && item.tracks.length > 0);
}

export type SfuMediaStateSignal = { kind: AnnouncedKind; active: boolean; streamId: string; displayName: string; sfuSessionId?: string | null; sfuTracks?: SfuTrackDescriptor[] | null; e2ee?: boolean | null };
export type SfuMediaStateWire = { type: "media_state"; kind: AnnouncedKind; active: boolean; streamId: string; displayName: string; transport: "sfu"; sfuSessionId?: string; sfuTracks?: SfuTrackDescriptor[]; e2ee: boolean };

/** `sfu_media_state` do WebSocket vira o `media_state` do datachannel SEM perder a flag de E2EE (antes ela era
 * descartada aqui e o anúncio só por WebSocket assinava aceitando quadro em claro). */
export function wireFromSfuMediaState(data: SfuMediaStateSignal): SfuMediaStateWire {
  return { type: "media_state", kind: data.kind, active: data.active, streamId: data.streamId, displayName: data.displayName, transport: "sfu", sfuSessionId: data.sfuSessionId ?? undefined, sfuTracks: data.sfuTracks ?? undefined, e2ee: requiresEncryption(data.e2ee) };
}

/** O anúncio guardado pelo backend, no mesmo formato de um `sfu_media_state` ativo. */
export function wireFromSnapshotMedia(media: SnapshotMedia, displayName: string): SfuMediaStateWire {
  return wireFromSfuMediaState({ kind: media.kind, active: true, streamId: media.streamId, displayName, sfuSessionId: media.sfuSessionId, sfuTracks: media.sfuTracks, e2ee: media.e2ee });
}

/** Quem transmite recebeu um pedido (republicação no SFU, cópia P2P) sobre um streamId: é a tela atual, a webcam
 * atual ou uma transmissão que já acabou — e então responde com `media_stop` em vez de ficar calado. */
export function streamRequestAnswer(input: { streamId: string; screenStreamId: string | null; screenSharing: boolean; cameraStreamId: string | null }): "screen" | "camera" | "ended" {
  if (input.screenSharing && input.screenStreamId === input.streamId) return "screen";
  if (input.cameraStreamId === input.streamId) return "camera";
  return "ended";
}

/** Ordem de reprodução do snapshot (`signal_ready`): a sessão MAIS NOVA de cada pessoa por último. `announce` troca o
 * anúncio de outra sessão da mesma pessoa, então quem vem depois vence. Na ordem do backend (sem garantia), uma sessão
 * antiga ainda no registro (F5, aba velha, socket meio aberto) podia vencer a viva; quando ela saía, o anúncio ia junto
 * e o Assistir ficava sem tela (2026-11-13, relatório "sem-anuncio"). Sem horário = mais antiga. Não muda a entrada. */
export function snapshotReplayOrder<T extends { joinedAt?: string | null }>(peers: readonly T[]): T[] {
  const at = (peer: T) => { const value = peer.joinedAt ? Date.parse(peer.joinedAt) : Number.NaN; return Number.isFinite(value) ? value : Number.NEGATIVE_INFINITY; };
  return peers.map((peer, index) => ({ peer, index })).sort((a, b) => at(a.peer) - at(b.peer) || a.index - b.index).map((item) => item.peer);
}

export class MediaAnnouncements {
  #items = new Map<string, MediaAnnouncement>();

  get size() { return this.#items.size; }
  get(id: string) { return this.#items.get(id); }
  has(id: string) { return this.#items.has(id); }
  values() { return [...this.#items.values()]; }
  watchableScreens() { return this.values().filter(isWatchableScreen); }
  ofSession(sessionId: string, kind?: AnnouncedKind) { return this.values().filter((item) => item.sessionId === sessionId && (!kind || item.kind === kind)); }
  ofUser(userId: string, kind?: AnnouncedKind) { return this.values().filter((item) => item.userId === userId && (!kind || item.kind === kind)); }
  /** Há outro anúncio do mesmo tipo desta sessão (a parada de um ID antigo não pode levar a transmissão nova junto). */
  hasOther(sessionId: string, kind: AnnouncedKind, exceptId: string) { return this.values().some((item) => item.id !== exceptId && item.sessionId === sessionId && item.kind === kind); }

  /** Anuncia (ou atualiza) e devolve o que foi SUBSTITUÍDO: outro anúncio do mesmo tipo da mesma pessoa ou da mesma
   * sessão (troca de fonte, republicação com outro stream). Um reanúncio pela malha de uma TELA já anunciada no SFU
   * (ponte P2P de quem transmite) mantém as faixas do SFU: a capa continua assinável. */
  announce(incoming: MediaAnnouncement): MediaAnnouncement[] {
    const replaced = this.values().filter((item) => item.id !== incoming.id && item.kind === incoming.kind && (item.userId === incoming.userId || item.sessionId === incoming.sessionId));
    for (const item of replaced) this.#items.delete(item.id);
    const previous = this.#items.get(incoming.id);
    const keepSfu = incoming.kind === "screen" && incoming.transport === "mesh" && previous?.transport === "sfu" && previous.tracks.length > 0;
    this.#items.set(incoming.id, keepSfu ? { ...incoming, transport: "sfu", tracks: previous.tracks, requireEncrypted: previous.requireEncrypted } : incoming);
    return replaced;
  }

  stop(id: string) { const item = this.#items.get(id); this.#items.delete(id); return item; }

  removeWhere(matches: (item: MediaAnnouncement) => boolean): MediaAnnouncement[] {
    const removed = this.values().filter(matches);
    for (const item of removed) this.#items.delete(item.id);
    return removed;
  }

  /** RT-01: só a sessão informada (outra aba/dispositivo do mesmo usuário continua com o anúncio dela). */
  removeSession(sessionId: string, kind?: AnnouncedKind) { return this.removeWhere((item) => item.sessionId === sessionId && (!kind || item.kind === kind)); }

  clear() { this.#items.clear(); }

  /** O que o snapshot do backend (`signal_ready`) desmente, sem remover: sessão que não está mais na sala, anúncio
   * do SFU que o backend não tem (parada perdida, streamId trocado) e tela pela malha de quem já diz não
   * transmitir. Backend antigo (sem `media`) só desmente a sessão ausente e a presença. */
  staleAfterSnapshot(peers: readonly SnapshotPeer[]): MediaAnnouncement[] {
    const bySession = new Map(peers.map((peer) => [peer.sessionId, peer]));
    return this.values().filter((item) => {
      const peer = bySession.get(item.sessionId);
      if (!peer) return true;
      if (item.transport === "sfu" && Array.isArray(peer.media)) return !peer.media.some((media) => media.kind === item.kind && media.streamId === item.streamId);
      return item.kind === "screen" && peer.screenSharing === false && !(peer.media ?? []).some((media) => media.kind === "screen" && media.streamId === item.streamId);
    });
  }
}
