// Máquina de estados explícita da autorrecuperação de sessão SFU, extraída de
// room-client.tsx para ser testável com dependências falsas (sem
// RTCPeerConnection/CloudflareSfuSession reais) — ver
// tests/sfu-recovery-controller.test.mjs.
//
// Não confundir com app/room-client/sfu-recovery.ts: aquele decide SE uma
// sessão está com problema (dentro de CloudflareSfuSession); este decide O
// QUE FAZER depois que room-client.tsx é avisado — fechar, recriar com
// backoff/epoch (até 3 tentativas reais), restaurar publicação/assinaturas e,
// se esgotar, sinalizar fallback. Os dois são módulos puros e independentes
// de propósito, testados em arquivos separados.
//
// Corrige o bug confirmado da versão anterior: `recoverSfuSession` comparava
// `sfuSessionRef.current !== failedSession` a cada tentativa. Depois da
// primeira tentativa (sucesso ou falha), `sfuSessionRef.current` já não era
// mais `failedSession` — era `null` (falha) ou a sessão nova (sucesso
// parcial seguido de falha em publish/subscribe) — então a checagem
// abortava silenciosamente a 2ª/3ª tentativa, e uma sessão parcialmente
// criada na tentativa abortada nunca era fechada. Aqui a identidade que
// importa é um número de geração (`epoch`) da PRÓPRIA recuperação, não uma
// referência de objeto externo que muda de significado a cada passo.
//
// `createSession`/`restore`/`closeSession` são passados por episódio (em
// `begin()`), não no construtor: cada queda captura seu próprio snapshot do
// que precisa ser restaurado (publicação de tela, tracks assinadas) no
// instante em que a recuperação começa — reutilizar uma closure fixa do
// construtor obrigaria a ler esse snapshot de novo a cada tentativa, quando
// ele já teria sido parcialmente limpo pela tentativa anterior.

export type SfuRecoveryEpisodeDeps<TSession> = {
  closeSession(session: TSession): void;
  createSession(): Promise<TSession | null>;
  /** Republica a mídia local (se ainda ativa) e ressubscreve espectadores na sessão nova. Lança em qualquer falha. */
  restore(session: TSession): Promise<void>;
};

export type SfuRecoveryCallbacks<TSession> = {
  onAttemptFailed?(attempt: number, error: unknown): void;
  onRecovered?(session: TSession): void;
  /** Esgotou as tentativas — quem chama decide o fallback (ex.: mesh P2P). */
  onExhausted?(): void;
};


export type SfuRecoveryOptions = {
  maxAttempts?: number;
  baseDelayMs?: number;
  capDelayMs?: number;
  wait?(ms: number): Promise<void>;
  random?(): number;
};

// Mesma fórmula de app/room-client/connection-recovery.ts (computeBackoffDelayMs)
// duplicada aqui de propósito — evita um import cruzado sem extensão que o
// bundler (Vite) resolve mas a resolução ESM nativa do Node não, e mantém
// este módulo de orquestração sem nenhuma dependência externa para testar
// isoladamente. As duas cópias são triviais o bastante (3 linhas, testadas
// nos dois arquivos) para o risco de divergência ser aceitável.
function backoffDelayMs(attempt: number, baseMs: number, capMs: number, random: () => number): number {
  const exponential = baseMs * 2 ** Math.max(0, attempt);
  const capped = Math.min(exponential, capMs);
  const jitter = capped * 0.2 * (random() * 2 - 1);
  return Math.max(0, Math.round(capped + jitter));
}

export class SfuRecoveryController<TSession> {
  private readonly options: SfuRecoveryOptions;
  private epoch = 0;
  private recovering = false;

  constructor(options: SfuRecoveryOptions = {}) {
    this.options = options;
  }

  get isRecovering(): boolean {
    return this.recovering;
  }

  /**
   * Cancela qualquer recuperação em andamento sem iniciar outra — chamado
   * quando o usuário para a transmissão ou sai da chamada no meio da
   * recuperação. Uma tentativa em voo que já criou uma sessão nova detecta a
   * troca de época no próximo checkpoint e fecha essa sessão sozinha.
   */
  cancel(): void {
    this.epoch += 1;
    this.recovering = false;
  }

  /**
   * `failedSession` nulo = não há sessão morta para fechar (ex.: a publicação
   * inicial falhou numa sessão que continua servindo o que a pessoa assiste).
   * O teto de tentativas é sempre curto (padrão 3): enquanto a recuperação
   * corre, quem precisa de uma sessão (assinar a transmissão de outra pessoa)
   * espera por ela. A republicação contínua da própria tela, que pode levar
   * minutos, NÃO passa por aqui — ver scheduleScreenPublishRetry em room-client.tsx.
   */
  async begin(failedSession: TSession | null, deps: SfuRecoveryEpisodeDeps<TSession>, callbacks: SfuRecoveryCallbacks<TSession> = {}): Promise<void> {
    if (this.recovering) return; // uma única recuperação em voo
    this.recovering = true;
    const epoch = ++this.epoch;
    const maxAttempts = Math.max(1, this.options.maxAttempts ?? 3);
    const baseDelayMs = this.options.baseDelayMs ?? 800;
    const capDelayMs = this.options.capDelayMs ?? 6_000;
    const random = this.options.random ?? Math.random;
    const wait = this.options.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
    try {
      if (failedSession) deps.closeSession(failedSession);
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        if (this.epoch !== epoch) return; // cancelado ou superado por uma recuperação mais nova
        if (attempt > 1) {
          const delay = backoffDelayMs(attempt - 1, baseDelayMs, capDelayMs, random);
          await wait(delay);
          if (this.epoch !== epoch) return;
        }
        let fresh: TSession | null = null;
        try {
          fresh = await deps.createSession();
          if (this.epoch !== epoch) { if (fresh) deps.closeSession(fresh); return; }
          if (!fresh) throw new Error("SFU indisponível na recriação da sessão.");
          await deps.restore(fresh);
          if (this.epoch !== epoch) { deps.closeSession(fresh); return; }
          callbacks.onRecovered?.(fresh);
          return;
        } catch (error) {
          // Sessão parcialmente criada (ex.: publish falhou depois de abrir a
          // conexão) nunca fica pendurada — fecha antes de tentar de novo.
          if (fresh) deps.closeSession(fresh);
          callbacks.onAttemptFailed?.(attempt, error);
        }
      }
      if (this.epoch === epoch) callbacks.onExhausted?.();
    } finally {
      if (this.epoch === epoch) this.recovering = false;
    }
  }
}
