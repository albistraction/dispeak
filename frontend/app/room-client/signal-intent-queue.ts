// Fila de INTENÇÕES de sinalização (não de mensagens brutas) para quando o
// envio pelo WebSocket falha por causa do socket estar fechado — ver uso em
// sendSignal/flushPendingSignalIntents em room-client.tsx. Só serve para
// anúncios de ESTADO (presence, tela compartilhada via SFU, sessão
// sincronizada) — nunca para offer/answer/ice_candidate, que são
// inerentemente amarrados a UMA negociação específica: se a sinalização caiu
// no meio de uma, a reconciliação de signal_ready já refaz a negociação do
// zero (ver connection-recovery.ts), então reenfileirar um SDP/candidato
// velho seria pior que simplesmente descartar.
//
// Cada chave guarda só a intenção MAIS RECENTE (coalescida) — chamar
// `queue()" duas vezes com a mesma chave substitui, nunca acumula. No flush,
// nunca faz replay cego de um payload congelado do instante em que a
// primeira tentativa falhou: chama `rebuild()` de novo para recalcular o
// estado ATUAL a partir do app na hora do reenvio (ex.: uma pausa seguida de
// um play antes de reconectar não pode fazer a pausa "vencer" só porque foi
// ela quem ficou na fila primeiro).
export type SignalIntentKey = "presence" | "screen_media" | "camera_media" | "sync_state";

export type SignalIntentQueueOptions = {
  /** Intenções mais velhas que isso são descartadas no flush em vez de reenviadas (default 60s). */
  maxAgeMs?: number;
  /** Teto defensivo de chaves distintas simultâneas — hoje só existem 4 possíveis (default 8). */
  maxPending?: number;
};

type PendingIntent = { queuedAt: number; rebuild: () => object | null };

export class SignalIntentQueue {
  private readonly pending = new Map<SignalIntentKey, PendingIntent>();
  private readonly maxAgeMs: number;
  private readonly maxPending: number;

  constructor(options: SignalIntentQueueOptions = {}) {
    this.maxAgeMs = options.maxAgeMs ?? 60_000;
    this.maxPending = options.maxPending ?? 8;
  }

  get size(): number {
    return this.pending.size;
  }

  has(key: SignalIntentKey): boolean {
    return this.pending.has(key);
  }

  /** Enfileira (substituindo qualquer intenção anterior da MESMA chave — coalescing). */
  queue(key: SignalIntentKey, rebuild: () => object | null, now = Date.now()): void {
    this.pending.set(key, { queuedAt: now, rebuild });
    if (this.pending.size <= this.maxPending) return;
    // Nunca deveria acontecer (só 4 chaves possíveis hoje) — rede de
    // segurança contra um uso futuro que adicione chaves novas sem cuidado.
    const oldestKey = [...this.pending.entries()].sort((a, b) => a[1].queuedAt - b[1].queuedAt)[0]?.[0];
    if (oldestKey !== undefined) this.pending.delete(oldestKey);
  }

  /** Uma intenção foi enviada com sucesso agora — não precisa mais ser reenviada. */
  resolve(key: SignalIntentKey): void {
    this.pending.delete(key);
  }

  /**
   * Drena tudo de uma vez. Para cada chave pendente (que ainda não expirou),
   * chama `rebuild()` de novo e só invoca `send` se ele devolver uma
   * mensagem — `rebuild` devolvendo `null` significa "o estado atual não
   * precisa mais ser anunciado" (ex.: parou de compartilhar a tela antes de
   * reconectar), e a intenção é descartada em silêncio, não reenviada.
   */
  flush(send: (message: object, key: SignalIntentKey, rebuild: () => object | null) => void, now = Date.now()): void {
    if (!this.pending.size) return;
    const entries = [...this.pending.entries()];
    this.pending.clear();
    for (const [key, entry] of entries) {
      if (now - entry.queuedAt > this.maxAgeMs) continue;
      const message = entry.rebuild();
      if (message) send(message, key, entry.rebuild);
    }
  }

  clear(): void {
    this.pending.clear();
  }
}
