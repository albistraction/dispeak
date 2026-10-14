// VoiceEnhanceConnection — transporte do aprimoramento de voz no backend
// (perfil "Forte"). Round-trip 1:1: o cliente manda frames do PRÓPRIO
// microfone e recebe de volta o mesmo áudio já aprimorado (DeepFilterNet3 +
// Silero VAD, backend/VoiceEnhance*.cs). Nenhum outro participante vê esse
// socket — a malha de voz continua 100% P2P (ver .claude/docs/arquitetura.md,
// seção "Aprimoramento de voz no backend").
//
// Extraído pra ser testável sem WebSocket/AudioWorklet reais (mesmo espírito
// de voice-signal-connection.ts/connection-recovery.ts) — ver
// tests/voice-enhance-connection.test.mjs.
//
// Protocolo (fixo, ver plano aprovado): cabeçalho de 8 bytes LE
// (uint32 sequence, uint32 timestampMs) + 1920 bytes PCM16LE mono 48kHz
// (960 amostras = 20ms), nos dois sentidos. O servidor ecoa sequence/
// timestampMs pro cliente medir RTT. `sequence === 0xFFFFFFFF` é o sinal de
// controle "degradando" (servidor drenando/saindo), sem payload de áudio
// relevante — tratado como queda de conexão.

export type EnhanceSocketLike = {
  readyState: number;
  binaryType?: string;
  send(data: ArrayBuffer): void;
  close(code?: number, reason?: string): void;
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onerror: (() => void) | null;
  onclose: ((event: { code: number; reason?: string }) => void) | null;
};

// Espelha WebSocket.CONNECTING/OPEN/CLOSING/CLOSED sem depender do global
// `WebSocket` (indisponível em `node --test`).
export const ENHANCE_SOCKET_CONNECTING = 0;
export const ENHANCE_SOCKET_OPEN = 1;
export const ENHANCE_SOCKET_CLOSING = 2;
export const ENHANCE_SOCKET_CLOSED = 3;

export const VOICE_ENHANCE_FRAME_HEADER_BYTES = 8;
export const VOICE_ENHANCE_FRAME_SAMPLES = 960; // 20ms a 48kHz mono
export const VOICE_ENHANCE_FRAME_BYTES = VOICE_ENHANCE_FRAME_HEADER_BYTES + VOICE_ENHANCE_FRAME_SAMPLES * 2;
export const VOICE_ENHANCE_CONTROL_DEGRADING_SEQUENCE = 0xffffffff;
const TIMESTAMP_MODULO = 0x100000000;

export type VoiceEnhanceTicket = { ticket: string; expiresInMs: number };

export type EnhanceConnectionStats = {
  /** Esta CHAMADA já recebeu alguma vez um frame aprimorado de volta — decide se uma falha é "nunca conectou" (fallback imediato, sem retry) ou "caiu depois de funcionar" (até 1 tentativa de reconexão). */
  everConnected: boolean;
  /** Falhas/quedas consecutivas desde o último frame recebido com sucesso (RTT dentro do limite). */
  consecutiveFailures: number;
  /** RTT da amostra mais recente (frame enviado → eco recebido), ou null antes da primeira amostra. */
  lastRttMs: number | null;
  /** Underruns consecutivos reportados pelo jitter buffer de playback (0 quando o buffer está saudável). */
  consecutiveUnderruns: number;
};

const INITIAL_STATS: EnhanceConnectionStats = { everConnected: false, consecutiveFailures: 0, lastRttMs: null, consecutiveUnderruns: 0 };

export const VOICE_ENHANCE_MAX_RECONNECT_ATTEMPTS = 1;
export const VOICE_ENHANCE_MAX_RTT_MS = 400;
export const VOICE_ENHANCE_MAX_CONSECUTIVE_UNDERRUNS = 6;

/**
 * Decisão pura de degradar pro processamento local (sem WebSocket/DOM —
 * testável isolada, ver tests/voice-enhance-connection.test.mjs). Regras do
 * plano aprovado ("Aprimoramento de voz no backend — perfil Forte"): nunca
 * ter conectado nesta chamada e falhar é definitivo (sem retry, `!everConnected`
 * já basta); já ter conectado e cair/degradar (queda de socket, latência
 * excessiva ou jitter buffer faminto) permite até
 * VOICE_ENHANCE_MAX_RECONNECT_ATTEMPTS tentativas antes de degradar
 * PERMANENTEMENTE. O chamador (VoiceEnhanceConnection abaixo) incrementa
 * `consecutiveFailures` a CADA sinal de problema (não só queda de socket) e
 * só chama esta função depois — nunca invoca a conexão de novo depois de um
 * `true` aqui, pra nunca oscilar entre servidor e local no meio da mesma
 * chamada.
 */
export function shouldDegradeToLocal(stats: EnhanceConnectionStats): boolean {
  const failing = stats.consecutiveFailures > 0
    || (stats.lastRttMs !== null && stats.lastRttMs > VOICE_ENHANCE_MAX_RTT_MS)
    || stats.consecutiveUnderruns > VOICE_ENHANCE_MAX_CONSECUTIVE_UNDERRUNS;
  if (!failing) return false;
  if (!stats.everConnected) return true;
  return stats.consecutiveFailures > VOICE_ENHANCE_MAX_RECONNECT_ATTEMPTS;
}

export type VoiceEnhanceConnectionOptions = {
  /** Faz o POST de ticket (já fechado sobre roomId/sessionId pelo chamador) — nunca `fetch`/URL concretos aqui, pra o módulo ficar testável sem rede real. */
  fetchTicket(): Promise<VoiceEnhanceTicket>;
  /** Cria o WebSocket binário já com a URL/base resolvida pelo chamador (mesmo `webSocketBase` da sinalização de voz). */
  createSocket(ticket: VoiceEnhanceTicket): EnhanceSocketLike;
  /** Prazo pra receber o primeiro frame aprimorado depois do socket abrir — nunca deixa a chamada "esperando áudio atrasado" indefinidamente (ver riscos no plano). */
  connectTimeoutMs?: number;
  now?(): number;
  setTimeout?(fn: () => void, ms: number): number;
  clearTimeout?(handle: number): void;
};

type VoidCallback = () => void;

export class VoiceEnhanceConnection {
  private readonly options: VoiceEnhanceConnectionOptions;
  private socket: EnhanceSocketLike | null = null;
  private stats: EnhanceConnectionStats = { ...INITIAL_STATS };
  private degraded = false;
  private disposed = false;
  private attempting = false;
  private connectTimer: number | null = null;
  private enhancedFrameCb: ((frame: ArrayBuffer) => void) | null = null;
  private degradedCb: VoidCallback | null = null;

  constructor(options: VoiceEnhanceConnectionOptions) {
    this.options = options;
  }

  get connectionStats(): EnhanceConnectionStats { return this.stats; }
  get isDegraded(): boolean { return this.degraded; }

  onEnhancedFrame(cb: (frame: ArrayBuffer) => void): void { this.enhancedFrameCb = cb; }
  onDegraded(cb: VoidCallback): void { this.degradedCb = cb; }

  /** Idempotente: uma tentativa/socket já em voo faz uma 2ª chamada virar no-op; depois de degradar permanentemente ou de close(), vira no-op pro resto da chamada. */
  connect(): void {
    if (this.disposed || this.degraded || this.attempting || this.socket) return;
    void this.attempt();
  }

  /** Repassa um frame já pronto (cabeçalho + payload, ver voice-enhance-capture-worklet.ts) pro socket. Nunca enfileira: sem conexão aberta, o frame é descartado silenciosamente — enfileirar faria a fila crescer sem limite numa queda prolongada (ver riscos no plano). */
  sendFrame(frame: ArrayBuffer): void {
    if (this.degraded || !this.socket || this.socket.readyState !== ENHANCE_SOCKET_OPEN) return;
    this.socket.send(frame);
  }

  /** Alimentado pelo jitter buffer de playback (porta do AudioWorklet) — nunca pelo próprio socket, já que underrun é um fenômeno local ao cliente. */
  reportUnderrun(consecutiveUnderruns: number): void {
    if (this.disposed || this.degraded) return;
    this.stats = { ...this.stats, consecutiveUnderruns };
    if (consecutiveUnderruns > VOICE_ENHANCE_MAX_CONSECUTIVE_UNDERRUNS) this.onProblem();
  }

  /** Fechamento deliberado (saída da sala, troca de perfil, dispose do supressor) — nunca dispara onDegraded nem conta como falha. */
  close(): void {
    this.disposed = true;
    this.teardownSocket();
  }

  private async attempt(): Promise<void> {
    this.attempting = true;
    let ticket: VoiceEnhanceTicket;
    try {
      ticket = await this.options.fetchTicket();
    } catch {
      this.attempting = false;
      if (this.disposed) return;
      this.onProblem();
      return;
    }
    this.attempting = false;
    if (this.disposed || this.degraded) return;
    const socket = this.options.createSocket(ticket);
    socket.binaryType = "arraybuffer";
    this.socket = socket;
    this.armConnectTimeout(socket);
    socket.onopen = () => { /* só confirma o upgrade HTTP — "conectado" de verdade só no 1º frame aprimorado, ver handleFrame */ };
    socket.onmessage = (event) => this.handleFrame(socket, event.data);
    socket.onerror = () => {};
    socket.onclose = () => {
      if (this.socket !== socket) return; // tentativa já substituída/descartada
      this.socket = null;
      this.clearConnectTimeout();
      if (this.disposed) return;
      this.onProblem();
    };
  }

  private armConnectTimeout(socket: EnhanceSocketLike): void {
    const scheduleTimeout = this.options.setTimeout ?? ((fn: () => void, ms: number) => setTimeout(fn, ms) as unknown as number);
    const connectTimeoutMs = this.options.connectTimeoutMs ?? 3000;
    this.connectTimer = scheduleTimeout(() => {
      this.connectTimer = null;
      if (this.socket !== socket || this.stats.everConnected) return; // já recebeu ao menos 1 frame — não é mais "nunca conectou"
      socket.close();
    }, connectTimeoutMs);
  }

  private clearConnectTimeout(): void {
    if (this.connectTimer === null) return;
    const clear = this.options.clearTimeout ?? ((handle: number) => clearTimeout(handle));
    clear(this.connectTimer);
    this.connectTimer = null;
  }

  private handleFrame(socket: EnhanceSocketLike, data: unknown): void {
    if (this.socket !== socket || !(data instanceof ArrayBuffer) || data.byteLength < VOICE_ENHANCE_FRAME_HEADER_BYTES) return;
    const header = new DataView(data, 0, VOICE_ENHANCE_FRAME_HEADER_BYTES);
    const sequence = header.getUint32(0, true);
    if (sequence === VOICE_ENHANCE_CONTROL_DEGRADING_SEQUENCE) { socket.close(); return; }
    this.clearConnectTimeout();
    const echoedTimestamp = header.getUint32(4, true);
    const now = this.options.now?.() ?? Date.now();
    const rttMs = ((now % TIMESTAMP_MODULO) - echoedTimestamp + TIMESTAMP_MODULO) % TIMESTAMP_MODULO;
    this.stats = { ...this.stats, everConnected: true, lastRttMs: rttMs };
    if (rttMs > VOICE_ENHANCE_MAX_RTT_MS) { this.onProblem(); return; } // latência excessiva: mesma trilha de "até 1 retry" de uma queda de socket
    this.stats = { ...this.stats, consecutiveFailures: 0 };
    this.enhancedFrameCb?.(data.slice(VOICE_ENHANCE_FRAME_HEADER_BYTES));
  }

  /** Ponto único pra "algo deu errado" (ticket falhou, socket caiu, RTT/underrun excessivo): conta a falha, decide com shouldDegradeToLocal e só então reconecta OU degrada — nunca os dois. */
  private onProblem(): void {
    this.stats = { ...this.stats, consecutiveFailures: this.stats.consecutiveFailures + 1 };
    this.teardownSocket();
    if (shouldDegradeToLocal(this.stats)) { this.degrade(); return; }
    this.connect();
  }

  private degrade(): void {
    if (this.degraded) return;
    this.degraded = true;
    this.teardownSocket();
    this.degradedCb?.();
  }

  private teardownSocket(): void {
    this.clearConnectTimeout();
    const socket = this.socket;
    this.socket = null;
    if (!socket) return;
    socket.onopen = null; socket.onmessage = null; socket.onerror = null; socket.onclose = null;
    if (socket.readyState === ENHANCE_SOCKET_OPEN || socket.readyState === ENHANCE_SOCKET_CONNECTING) socket.close();
  }
}
