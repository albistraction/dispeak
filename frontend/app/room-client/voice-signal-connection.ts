// Máquina de conexão da sinalização de voz (WebSocket por sala/chamada),
// extraída de room-client.tsx para ser testável sem WebSocket/DOM reais — ver
// tests/voice-signal-connection.test.mjs. Mesmo espírito de
// app/room-client/sfu-recovery-controller.ts (época monotônica, uma
// recuperação em voo), mas para o PRIMEIRO elo da corrente: antes de existir
// qualquer RTCPeerConnection, é este socket que precisa parar de sofrer as
// corridas descritas abaixo.
//
// Bugs reais que esta extração corrige (relatados como "chamada desconecta
// sozinha e volta", participante piscando na sidebar):
//
// 1. `connectSocket` antigo só verificava `if (signalSocketRef.current) return`
//    — essa ref só era preenchida DEPOIS do fetch do ticket resolver. No
//    intervalo entre "começou a buscar o ticket" e "socket criado", `online`,
//    `visibilitychange`, `pageshow` e o timer de backoff podiam todos chamar
//    `connectSocket()` de novo, cada um buscando seu PRÓPRIO ticket — vários
//    WebSockets abertos, referências sobrescritas, sessões duplicadas no
//    backend. Aqui a trava (`connecting`) é setada SINCRONAMENTE antes de
//    qualquer `await`, e outra tentativa só é aceita depois que o socket atual
//    fechar de verdade (`currentSocket` vira null só no onclose).
// 2. O socket abrir (`onopen`) só confirma o upgrade HTTP — nunca que o
//    ticket foi aceito, a sessão ativada, a retomada concluída ou o roster
//    entregue. Aqui `onopen` só avança a fase para "awaiting-signal-ready";
//    quem decide "pronto" é sempre `confirmReady`, chamado de fora só depois
//    de validar uma mensagem `signal_ready` de verdade.
// 3. Uma tentativa vencida (socket substituído, ou a conexão inteira
//    descartada) não pode processar mais nada: todo handler interno confere
//    a identidade do socket (e a época) ANTES de repassar qualquer callback —
//    uma mensagem que chegasse atrasada num socket já trocado nunca chega a
//    entrar na fila de processamento (AsyncSerialQueue) do chamador.
// 4. (2026-12-02, "preso em Reconectando") Uma exceção em `onTicket` (ex.:
//    `RTCPeerConnection.setConfiguration` recusando a configuração) ou em
//    `createSocket` deixava `connecting = true` para sempre e todo `connect()`
//    seguinte virava no-op. Agora a tentativa é encerrada como falha de ticket.
// 5. Os prazos de liveness, de signal_ready e de abertura chamavam `close()` e
//    esperavam o `onclose`; com o TCP morto ele leva ~1 min ou nunca vem, e
//    `connect()` só aceita outra tentativa sem socket vivo. Agora o socket é
//    ABANDONADO: handlers soltos, `close()` de melhor esforço e `onSocketClose`
//    disparado na hora com um código local (SIGNAL_LOCAL_CLOSE_CODES). Um
//    socket preso em CLOSING também é abandonado pelo próximo `connect()`.
export type SignalPhase = "idle" | "fetching-ticket" | "opening-socket" | "awaiting-signal-ready" | "ready";

export type SignalSocketLike = {
  readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onerror: (() => void) | null;
  onclose: ((event: { code: number; reason?: string }) => void) | null;
};

// Espelha WebSocket.CONNECTING/OPEN/CLOSING/CLOSED sem depender do global
// `WebSocket` (indisponível em `node --test`) — os valores são fixos pela
// spec, então um fake de teste pode usar os mesmos números.
export const SIGNAL_SOCKET_CONNECTING = 0;
export const SIGNAL_SOCKET_OPEN = 1;
export const SIGNAL_SOCKET_CLOSING = 2;
export const SIGNAL_SOCKET_CLOSED = 3;

/** Códigos de fechamento decididos AQUI (o socket foi abandonado sem esperar o `onclose` do navegador). Faixa 4900+, que
 *  o backend nunca usa; aparecem também no relatório de conexão (connection-report.ts). */
export const SIGNAL_LOCAL_CLOSE_CODES = { liveness: 4900, signalReady: 4901, socketOpen: 4902, stuckClosing: 4903, watchdogReset: 4905 } as const;

export type SignalConnectDeps<TTicket> = {
  /** Lido no INÍCIO de cada tentativa — deve refletir a última sessão CONFIRMADA (signal_ready), nunca a candidata de uma tentativa anterior ainda não confirmada. */
  getResumeSessionId(): string;
  fetchTicket(resumeSessionId: string, signal: AbortSignal): Promise<TTicket>;
  getTicketSessionId(ticket: TTicket): string;
  createSocket(ticket: TTicket): SignalSocketLike;
  setTimeout(fn: () => void, ms: number): number;
  clearTimeout(handle: number): void;
  socketOpenTimeoutMs: number;
  signalReadyTimeoutMs: number;
  /** Liveness pós-`ready`: se nenhuma mensagem chegar por este prazo, a tentativa é fechada e uma recuperação é iniciada (ver onSocketClose). Omitir (ou não fornecer setInterval/clearInterval) desativa o watchdog. */
  livenessStaleMs?: number;
  livenessCheckIntervalMs?: number;
  setInterval?(fn: () => void, ms: number): number;
  clearInterval?(handle: number): void;
  now?(): number;
};

export type SignalConnectCallbacks<TTicket> = {
  onPhaseChange?(phase: SignalPhase, epoch: number): void;
  /** Ticket aceito — instalar TURN/ICE etc. NUNCA grava sessionId confirmado aqui, só o candidato desta tentativa. */
  onTicket?(ticket: TTicket, candidateSessionId: string, epoch: number): void;
  onTicketFailed?(error: unknown, epoch: number): void;
  /** Só confirma o upgrade HTTP — NÃO marcar conectado, NÃO resetar backoff/teardown aqui. */
  onSocketOpen?(socket: SignalSocketLike, epoch: number): void;
  /** Só entregue se o socket/época ainda forem os vigentes no momento em que a mensagem chegou. */
  onMessage?(raw: unknown, epoch: number): void;
  onSocketError?(epoch: number): void;
  /** Socket fechou (ou nunca chegou a abrir). `everReadyThisAttempt` indica se ESTA tentativa confirmou signal_ready antes de cair. */
  onSocketClose?(info: { code: number; reason?: string }, epoch: number, everReadyThisAttempt: boolean): void;
  /** signal_ready não chegou dentro do prazo depois do socket abrir — a tentativa foi fechada só por isso. */
  onSignalReadyTimeout?(epoch: number): void;
  /** Nenhuma mensagem chegou dentro do prazo de liveness depois de ready — a tentativa foi fechada só por isso. */
  onLivenessTimeout?(epoch: number): void;
};

export class VoiceSignalConnection<TTicket> {
  private epochCounter: number;
  private currentEpochValue: number;
  private connecting = false;
  private currentSocket: SignalSocketLike | null = null;
  private ticketAbort: AbortController | null = null;
  private socketOpenTimer: number | null = null;
  private signalReadyTimer: number | null = null;
  private livenessTimer: number | null = null;
  private lastActivityAt = 0;
  private phaseValue: SignalPhase = "idle";
  private disposed = false;
  private readyThisAttempt = false;
  private deps: SignalConnectDeps<TTicket> | null = null;
  private callbacks: SignalConnectCallbacks<TTicket> = {};

  /** `epochBase`: a conexão que substitui outra (reinício do watchdog) continua a numeração, para uma mensagem atrasada
   *  da conexão antiga nunca bater com a época de uma tentativa da nova. */
  constructor(epochBase = 0) {
    this.epochCounter = epochBase;
    this.currentEpochValue = epochBase;
  }

  get phase(): SignalPhase { return this.phaseValue; }
  get epoch(): number { return this.currentEpochValue; }
  get isConnecting(): boolean { return this.connecting; }
  get socket(): SignalSocketLike | null { return this.currentSocket; }

  isCurrentEpoch(epoch: number): boolean { return !this.disposed && epoch === this.currentEpochValue; }

  private setPhase(phase: SignalPhase, epoch: number): void {
    if (!this.isCurrentEpoch(epoch)) return;
    this.phaseValue = phase;
    this.callbacks.onPhaseChange?.(phase, epoch);
  }

  /**
   * Idempotente e single-flight: dez chamadas concorrentes (online +
   * visibilitychange + pageshow + backoff, todas no mesmo tick ou não) nunca
   * produzem mais de uma requisição de ticket em voo, e nunca mais de um
   * socket para esta conexão. Um socket já aberto/abrindo faz esta chamada
   * virar no-op. `deps`/`callbacks` valem para toda a conexão (não só esta
   * tentativa) — passe os mesmos objetos estáveis em cada chamada.
   */
  connect(deps: SignalConnectDeps<TTicket>, callbacks: SignalConnectCallbacks<TTicket> = {}): void {
    this.deps = deps;
    this.callbacks = callbacks;
    if (this.disposed || this.connecting) return;
    // Preso fechando (o `onclose` não veio): abandona e segue com a tentativa nova (bug #5 no cabeçalho).
    if (this.currentSocket && this.currentSocket.readyState === SIGNAL_SOCKET_CLOSING) this.abandonSocket(this.currentSocket, this.currentEpochValue, SIGNAL_LOCAL_CLOSE_CODES.stuckClosing, "socket preso fechando");
    if (this.disposed || this.connecting) return;
    if (this.currentSocket && this.currentSocket.readyState !== SIGNAL_SOCKET_CLOSED) return;
    this.connecting = true;
    const epoch = ++this.epochCounter;
    this.currentEpochValue = epoch;
    this.readyThisAttempt = false;
    void this.runAttempt(epoch, deps);
  }

  private async runAttempt(epoch: number, deps: SignalConnectDeps<TTicket>): Promise<void> {
    this.setPhase("fetching-ticket", epoch);
    const controller = new AbortController();
    if (this.isCurrentEpoch(epoch)) this.ticketAbort = controller;
    const resumeSessionId = deps.getResumeSessionId();
    let ticket: TTicket;
    try {
      ticket = await deps.fetchTicket(resumeSessionId, controller.signal);
    } catch (error) {
      if (this.ticketAbort === controller) this.ticketAbort = null;
      // Época antiga (ex.: dispose()/reset() rodou enquanto o fetch estava em
      // voo) — resultado descartado, nunca toca em estado de uma tentativa
      // que já foi superada.
      if (!this.isCurrentEpoch(epoch)) return;
      this.connecting = false;
      this.callbacks.onTicketFailed?.(error, epoch);
      return;
    }
    if (this.ticketAbort === controller) this.ticketAbort = null;
    if (!this.isCurrentEpoch(epoch)) return; // ticket de época antiga — ignorado
    let socket: SignalSocketLike;
    try {
      const candidateSessionId = deps.getTicketSessionId(ticket);
      this.callbacks.onTicket?.(ticket, candidateSessionId, epoch);
      if (!this.isCurrentEpoch(epoch)) return;
      this.setPhase("opening-socket", epoch);
      socket = deps.createSocket(ticket);
    } catch (error) {
      // Bug #4: nunca deixa `connecting` preso. A tentativa vira uma falha de ticket comum (quem chama reagenda).
      if (!this.isCurrentEpoch(epoch)) return;
      this.connecting = false;
      this.currentSocket = null;
      this.setPhase("idle", epoch);
      this.callbacks.onTicketFailed?.(error, epoch);
      return;
    }
    this.currentSocket = socket;
    this.connecting = false; // a partir daqui, `currentSocket` já garante o single-flight sozinho

    this.socketOpenTimer = deps.setTimeout(() => {
      this.socketOpenTimer = null;
      if (this.currentSocket !== socket || !this.isCurrentEpoch(epoch)) return;
      if (socket.readyState !== SIGNAL_SOCKET_OPEN) this.abandonSocket(socket, epoch, SIGNAL_LOCAL_CLOSE_CODES.socketOpen, "socket não abriu a tempo");
    }, deps.socketOpenTimeoutMs);

    const isCurrentSocket = () => this.currentSocket === socket && this.isCurrentEpoch(epoch);

    socket.onopen = () => {
      if (!isCurrentSocket()) return;
      if (this.socketOpenTimer !== null) { deps.clearTimeout(this.socketOpenTimer); this.socketOpenTimer = null; }
      this.lastActivityAt = deps.now?.() ?? Date.now();
      // Só confirma o upgrade HTTP — a fase NÃO vira "ready" aqui. Ver
      // cabeçalho do arquivo (bug #2).
      this.setPhase("awaiting-signal-ready", epoch);
      this.signalReadyTimer = deps.setTimeout(() => {
        this.signalReadyTimer = null;
        if (!isCurrentSocket() || this.readyThisAttempt) return;
        this.callbacks.onSignalReadyTimeout?.(epoch);
        this.abandonSocket(socket, epoch, SIGNAL_LOCAL_CLOSE_CODES.signalReady, "signal_ready não chegou");
      }, deps.signalReadyTimeoutMs);
      this.callbacks.onSocketOpen?.(socket, epoch);
    };
    socket.onmessage = (event) => {
      if (!isCurrentSocket()) return; // socket obsoleto — nunca processa signal_ready/offer/answer/ice_candidate de uma tentativa vencida
      this.lastActivityAt = deps.now?.() ?? Date.now();
      this.callbacks.onMessage?.(event.data, epoch);
    };
    socket.onerror = () => {
      if (!isCurrentSocket()) return;
      this.callbacks.onSocketError?.(epoch);
    };
    socket.onclose = (event) => {
      if (this.currentSocket !== socket) return; // já substituído — este onclose é de uma tentativa velha
      this.finishSocket(epoch, { code: event.code, reason: event.reason });
    };
  }

  private finishSocket(epoch: number, info: { code: number; reason?: string }): void {
    this.currentSocket = null;
    this.connecting = false;
    if (this.deps) {
      if (this.socketOpenTimer !== null) this.deps.clearTimeout(this.socketOpenTimer);
      if (this.signalReadyTimer !== null) this.deps.clearTimeout(this.signalReadyTimer);
    }
    this.socketOpenTimer = null;
    this.signalReadyTimer = null;
    this.stopLiveness();
    const wasReady = this.readyThisAttempt;
    if (this.isCurrentEpoch(epoch)) this.setPhase("idle", epoch);
    this.callbacks.onSocketClose?.(info, epoch, wasReady);
  }

  /** Bug #5: solta o socket sem esperar o `onclose` do navegador (que pode nunca vir com o TCP morto) e avisa o fechamento na hora. */
  private abandonSocket(socket: SignalSocketLike, epoch: number, code: number, reason: string): void {
    if (this.currentSocket !== socket) return;
    socket.onopen = null;
    socket.onmessage = null;
    socket.onerror = null;
    socket.onclose = null;
    // 4900+: o backend trata como queda (linger), nunca como saída definitiva; a retomada continua possível.
    try { if (socket.readyState === SIGNAL_SOCKET_OPEN) socket.close(code, reason); else socket.close(); } catch { /* melhor esforço: o socket já está sendo descartado */ }
    this.finishSocket(epoch, { code, reason });
  }

  /**
   * Chamado de fora assim que um `signal_ready` da época atual é reconhecido
   * (depois de já ter decidido resume-vs-nova-sessão, ver
   * connection-recovery.ts: decideSessionResumption). Único jeito de a fase
   * virar "ready" — ver bug #2 no cabeçalho. Devolve false (e não faz nada)
   * se `epoch` já não for mais o vigente — proteção contra uma mensagem
   * processada tardiamente pela fila do chamador depois de uma tentativa mais
   * nova já ter começado.
   */
  confirmReady(epoch: number): boolean {
    if (!this.isCurrentEpoch(epoch)) return false;
    // Idempotente: o room-client confirma na CHEGADA do signal_ready (antes da fila, para o prazo de 8 s nunca vencer por
    // causa de um item lento na frente) e de novo ao processá-lo. A segunda chamada não reinicia nada.
    if (this.readyThisAttempt && this.phaseValue === "ready") return true;
    this.readyThisAttempt = true;
    if (this.signalReadyTimer !== null && this.deps) { this.deps.clearTimeout(this.signalReadyTimer); this.signalReadyTimer = null; }
    this.phaseValue = "ready";
    this.callbacks.onPhaseChange?.("ready", epoch);
    if (this.deps?.livenessStaleMs && this.deps.setInterval && this.deps.clearInterval) this.startLiveness(epoch, this.deps);
    return true;
  }

  private startLiveness(epoch: number, deps: SignalConnectDeps<TTicket>): void {
    this.stopLiveness();
    const socket = this.currentSocket;
    if (!socket || !deps.setInterval || !deps.livenessStaleMs) return;
    const checkMs = deps.livenessCheckIntervalMs ?? Math.max(1000, Math.floor(deps.livenessStaleMs / 3));
    this.livenessTimer = deps.setInterval(() => {
      if (this.currentSocket !== socket || !this.isCurrentEpoch(epoch)) return;
      const now = deps.now?.() ?? Date.now();
      if (now - this.lastActivityAt >= (deps.livenessStaleMs ?? Infinity)) {
        this.callbacks.onLivenessTimeout?.(epoch);
        this.abandonSocket(socket, epoch, SIGNAL_LOCAL_CLOSE_CODES.liveness, "sem atividade");
      }
    }, checkMs);
  }

  private stopLiveness(): void {
    if (this.livenessTimer !== null && this.deps?.clearInterval) { this.deps.clearInterval(this.livenessTimer); this.livenessTimer = null; }
  }

  /** Fechamento deliberado (saída manual, troca de sala) — não é tratado como queda a recuperar por quem chama (quem chama decide o que fazer no onSocketClose resultante). */
  close(code?: number, reason?: string): void {
    this.currentSocket?.close(code, reason);
  }

  /**
   * Desmonte/troca de canal: invalida a época atual (qualquer continuação em
   * voo — fetch de ticket, timers — vira no-op), aborta o fetch pendente e
   * fecha o socket sem repassar mais nenhum callback (evita um onclose tardio
   * mexer em estado depois que o dono já foi embora). Depois de `dispose()`,
   * esta instância nunca mais aceita `connect()` — crie uma nova por
   * montagem/tentativa de sala, como já é o padrão do efeito em
   * room-client.tsx.
   */
  dispose(code = 1000, reason = "saindo da sala"): void {
    this.disposed = true;
    this.epochCounter += 1;
    this.currentEpochValue = this.epochCounter;
    this.connecting = false;
    this.ticketAbort?.abort();
    this.ticketAbort = null;
    if (this.deps) {
      if (this.socketOpenTimer !== null) this.deps.clearTimeout(this.socketOpenTimer);
      if (this.signalReadyTimer !== null) this.deps.clearTimeout(this.signalReadyTimer);
      this.stopLiveness();
    }
    this.socketOpenTimer = null;
    this.signalReadyTimer = null;
    const socket = this.currentSocket;
    this.currentSocket = null;
    if (socket) {
      socket.onopen = null;
      socket.onmessage = null;
      socket.onerror = null;
      socket.onclose = null;
      // 1000 = saída definitiva (o backend não linga a vaga). O reinício do watchdog passa um código 4900+ quando quer
      // preservar a retomada.
      try { if (socket.readyState === SIGNAL_SOCKET_OPEN) socket.close(code, reason); else socket.close(); } catch { /* melhor esforço */ }
    }
  }
}
