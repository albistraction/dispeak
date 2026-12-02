// Fila assíncrona serializada e genérica, usada para processar mensagens do
// WebSocket de sinalização (e, no futuro, qualquer outro fluxo de eventos
// assíncronos que precise de ordem garantida sem duas execuções concorrentes).
//
// Corrige um problema real do código anterior: `nextSocket.onmessage` chamava
// `void handleSignalMessage(JSON.parse(...))` sem aguardar — múltiplas
// mensagens chegando em sequência rápida (comum logo após `signal_ready`,
// quando vários `ice_candidate` chegam quase juntos) disparavam chamadas
// concorrentes de `handleSignalMessage`, cada uma podendo criar/mexer no
// mesmo `RTCPeerConnection` antes da anterior terminar. O `try/catch` também
// só cobria o `JSON.parse` — uma rejeição da promise de `handleSignalMessage`
// (ex.: `setRemoteDescription` falhando) virava uma rejeição não tratada.
//
// Prazo por item (2026-12-02, "preso em Reconectando, só F5 resolve"): fechar
// um RTCPeerConnection com createOffer/setLocalDescription/setRemoteDescription
// pendente deixa a promise pendente PARA SEMPRE. Sem prazo, o `await` da
// drenagem nunca voltava: a fila morria em silêncio, o próximo `signal_ready`
// nunca era processado e a sinalização entrava num laço de "abre, espera 8 s,
// fecha". Com `itemTimeoutMs`, um item que não termina no prazo é abandonado
// (avisado por `onTimeout`) e a fila segue; o handler dele continua rodando
// por conta própria, sem bloquear ninguém. `isStale` descarta, sem processar,
// itens que deixaram de valer enquanto esperavam (época de conexão antiga).

export type AsyncSerialQueueOptions = {
  /** Máximo de itens aguardando processamento. Além disso, itens novos são descartados (fail-safe contra um pico de mensagens). */
  maxPending?: number;
  onDropped?(item: unknown): void;
  onError?(error: unknown, item: unknown): void;
  /** Prazo de cada item, em ms. Omitido = sem prazo (comportamento antigo). */
  itemTimeoutMs?: number;
  /** O item passou do prazo: a fila já seguiu para o próximo. */
  onTimeout?(item: unknown): void;
  /** true = o item ficou obsoleto enquanto esperava e é descartado sem processar. */
  isStale?(item: unknown): boolean;
  /** Timers injetáveis (testes com relógio falso). Padrão: os globais. */
  setTimeout?(fn: () => void, ms: number): unknown;
  clearTimeout?(handle: unknown): void;
};

const ITEM_TIMED_OUT = Symbol("item-timed-out");

export class AsyncSerialQueue<T> {
  private readonly handler: (item: T) => Promise<void>;
  private readonly options: AsyncSerialQueueOptions;
  private readonly pending: T[] = [];
  private draining = false;
  private disposed = false;

  constructor(handler: (item: T) => Promise<void>, options: AsyncSerialQueueOptions = {}) {
    this.handler = handler;
    this.options = options;
  }

  get length(): number {
    return this.pending.length;
  }

  /** Enfileira um item. Devolve false se a fila estiver descartada ou cheia (item não entrou). */
  push(item: T): boolean {
    if (this.disposed) return false;
    const max = this.options.maxPending ?? 200;
    if (this.pending.length >= max) {
      this.options.onDropped?.(item);
      return false;
    }
    this.pending.push(item);
    void this.drain();
    return true;
  }

  private async drain(): Promise<void> {
    if (this.draining) return; // um único loop de drenagem por vez — processamento nunca é concorrente
    this.draining = true;
    try {
      while (!this.disposed && this.pending.length > 0) {
        const item = this.pending.shift() as T;
        if (this.options.isStale?.(item)) continue;
        try {
          if (await this.runWithDeadline(item) === ITEM_TIMED_OUT) this.options.onTimeout?.(item);
        } catch (error) {
          // Uma mensagem inválida (ou uma renegociação que falhou) nunca pode
          // travar as próximas — a fila continua depois de registrar o erro.
          this.options.onError?.(error, item);
        }
      }
    } finally {
      this.draining = false;
    }
  }

  private runWithDeadline(item: T): Promise<unknown> {
    const work = this.handler(item);
    const timeoutMs = this.options.itemTimeoutMs;
    if (!timeoutMs || timeoutMs <= 0) return work;
    const setTimer = this.options.setTimeout ?? ((fn: () => void, ms: number) => globalThis.setTimeout(fn, ms));
    const clearTimer = this.options.clearTimeout ?? ((handle: unknown) => globalThis.clearTimeout(handle as ReturnType<typeof globalThis.setTimeout>));
    let handle: unknown = null;
    const deadline = new Promise<typeof ITEM_TIMED_OUT>((resolve) => { handle = setTimer(() => resolve(ITEM_TIMED_OUT), timeoutMs); });
    let settled = false;
    // O handler abandonado pode rejeitar depois: a rejeição vai para onError, nunca fica sem tratamento.
    work.catch((error: unknown) => { if (settled) this.options.onError?.(error, item); });
    return Promise.race([work, deadline]).finally(() => { settled = true; clearTimer(handle); });
  }

  /** Descarta itens pendentes sem processar (ex.: trocando de sessão) — o item em processamento no momento ainda termina. */
  clear(): void {
    this.pending.length = 0;
  }

  /** Descarta tudo e impede novos itens — usado ao sair da call/desmontar. */
  dispose(): void {
    this.disposed = true;
    this.pending.length = 0;
  }
}
