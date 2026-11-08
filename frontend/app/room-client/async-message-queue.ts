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

export type AsyncSerialQueueOptions = {
  /** Máximo de itens aguardando processamento. Além disso, itens novos são descartados (fail-safe contra um pico de mensagens). */
  maxPending?: number;
  onDropped?(item: unknown): void;
  onError?(error: unknown, item: unknown): void;
};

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
        try {
          await this.handler(item);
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
