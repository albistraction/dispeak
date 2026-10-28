// Cadeia Web Audio do microfone, como função pura: recebe o contexto (real ou
// OfflineAudioContext) e o nó de origem e monta exatamente os mesmos nós que
// a chamada usa. room-client.tsx (createVoiceSuppressor) liga a saída no
// micMuteGain/destino/monitor; scripts/voice-bench.mjs roda a MESMA função num
// OfflineAudioContext do Chromium para medir cortes, redução de ruído e
// distorção de cada perfil — nada de afinar às cegas.
//
// "Desligado" (light): source → inputGain → limiter. Nada mais — nem
//   passa-altas, nem compressor, nem nivelador (o AGC, se ligado, é o nativo).
// "Padrão"/"Forte": source → inputGain → [nivelador] → highPass → RNNoise
//   (limite de atenuação + gate por VAD, voice-rnnoise-worklet.ts) →
//   compressor → compensação do makeup → limiter.
import { MIC_COMPRESSOR, MIC_COMPRESSOR_MAKEUP_DB, MIC_HIGHPASS_HZ, MIC_HIGHPASS_Q, MIC_LEVELER_MAX_BOOST_DB, MIC_LEVELER_MAX_CUT_DB, MIC_LEVELER_SILENCE_DB, MIC_LEVELER_SMOOTHING, MIC_LEVELER_TARGET_DB, MIC_LEVELER_TIME_CONSTANT_S, VOICE_ACTIVITY, VOICE_VAD_LOOKAHEAD_FRAMES, dryMixGain, neuralSuppressorFor, softLimiterCurve, voiceVadGateParams, type NeuralSuppressor, type VoiceSettings } from "../voice-settings";
import { createVoiceRnnoiseNode, loadVoiceRnnoiseWorkletModule, type VoiceRnnoiseNode } from "./voice-rnnoise-worklet";

export type VoiceChainOptions = {
  /** Ganho de entrada (sensibilidade do microfone), antes de tudo. */
  inputGain: number;
  /** Baixa o WASM do RNNoise (bytes já validados). Lança se não carregar — a exceção sobe e quem chamou cai para o filtro nativo. */
  loadRnnoiseWasm: () => Promise<ArrayBuffer>;
  /** Supressor que já travou nesta aba (processorerror) não é tentado de novo. */
  isSuppressorBroken?: (kind: NeuralSuppressor) => boolean;
  onSuppressorError?: (kind: NeuralSuppressor) => void;
  /** Gancho do round-trip de aprimoramento no servidor (desligado): recebe o fim da cadeia e devolve o novo fim, ou null para seguir no RNNoise local. */
  insertCloudEnhance?: (chainEnd: AudioNode) => Promise<AudioNode | null>;
};

export type VoiceChain = {
  inputGain: GainNode;
  limiter: WaveShaperNode;
  /** Último nó da cadeia (antes do mudo): ligar no micMuteGain e no monitor. */
  output: AudioNode;
  highPass?: BiquadFilterNode;
  compressor?: DynamicsCompressorNode;
  suppressor?: VoiceRnnoiseNode;
  suppressorKind?: NeuralSuppressor;
  levelerGain?: GainNode;
  /** Um passo do nivelador (MIC_LEVELER_POLL_MS): o app chama por setInterval, o bench por OfflineAudioContext.suspend. */
  levelerTick?: () => void;
  /** Transições do VAD do RNNoise (true = voz). */
  onVoiceActivity: (listener: (speaking: boolean) => void) => void;
  cloudEnhanceActive: boolean;
  /** Desconecta todos os nós da cadeia e solta o supressor (não fecha o contexto). */
  disconnect(): void;
};

function mono<T extends AudioNode>(node: T): T {
  node.channelCount = 1;
  node.channelCountMode = "explicit";
  return node;
}

export async function buildVoiceChain(context: BaseAudioContext, source: AudioNode, settings: VoiceSettings, options: VoiceChainOptions): Promise<VoiceChain> {
  const nodes: AudioNode[] = [];
  const track = <T extends AudioNode>(node: T): T => { nodes.push(node); return node; };
  let suppressor: VoiceRnnoiseNode | null = null;
  const listeners = new Set<(speaking: boolean) => void>();
  const disconnect = () => { suppressor?.destroy(); nodes.forEach((node) => node.disconnect()); listeners.clear(); };
  try {
    // Ganho de entrada controlado pelo usuário (sensibilidade do microfone) —
    // aplicado antes de qualquer processamento, igual um fader de pré-amp.
    const inputGain = track(mono(context.createGain()));
    inputGain.gain.value = options.inputGain;
    source.connect(inputGain);

    // Limitador: linear exato até −6 dBFS e curva tanh só acima (ver
    // softLimiterCurve) — não toca na fala normal, só evita clipping quando
    // a sensibilidade do microfone passa de 100%.
    const limiter = track(mono(context.createWaveShaper()));
    limiter.curve = softLimiterCurve();
    limiter.oversample = "2x";

    const neural = neuralSuppressorFor(settings.noiseSuppression);
    if (!neural) {
      inputGain.connect(limiter);
      return { inputGain, limiter, output: limiter, cloudEnhanceActive: false, disconnect, onVoiceActivity: () => undefined };
    }

    // Passa-altas Butterworth de 2ª ordem (12 dB/oitava) só para rumble (ver
    // voice-settings.ts, MIC_HIGHPASS_HZ). Sem EQ fixo.
    const highPass = track(mono(context.createBiquadFilter()));
    highPass.type = "highpass";
    highPass.frequency.value = MIC_HIGHPASS_HZ;
    highPass.Q.value = MIC_HIGHPASS_Q;

    let levelerGain: GainNode | null = null;
    if (settings.autoGainControl) {
      // Nivelador: ajusta bem devagar (segundos, não sílabas) e só com voz —
      // substitui o autoGainControl nativo do navegador.
      levelerGain = track(mono(context.createGain()));
      levelerGain.gain.value = 1;
      inputGain.connect(levelerGain).connect(highPass);
    } else {
      inputGain.connect(highPass);
    }

    let chainEnd: AudioNode = highPass;
    let suppressorKind: NeuralSuppressor | null = null;
    let cloudEnhanceActive = false;
    const enhanced = options.insertCloudEnhance ? await options.insertCloudEnhance(chainEnd) : null;
    if (enhanced) { chainEnd = enhanced; cloudEnhanceActive = true; }
    else {
      // Exatamente UM supressor (RNNoise, banda cheia, 48 kHz), em
      // AudioWorklet, antes do Opus — com o limite de atenuação e o gate por
      // VAD dentro do mesmo processador. Se não carregar, a exceção sobe e
      // enableMic cai pro filtro nativo do navegador.
      if (options.isSuppressorBroken?.(neural)) throw new Error("O supressor de ruído travou neste dispositivo.");
      const [wasmBinary] = await Promise.all([options.loadRnnoiseWasm(), loadVoiceRnnoiseWorkletModule(context)]);
      suppressor = track(createVoiceRnnoiseNode(context, { wasmBinary, dryGain: dryMixGain(settings.noiseSuppression) ?? 0, vad: VOICE_ACTIVITY, gate: voiceVadGateParams(settings.noiseSuppression, settings.noiseGate), lookaheadFrames: VOICE_VAD_LOOKAHEAD_FRAMES }));
      suppressorKind = neural;
      const runningKind = neural;
      // Se o processador lançar na thread de áudio (ou o WASM não instanciar
      // lá dentro), o nó passa a emitir silêncio: avisa quem montou.
      suppressor.onprocessorerror = () => options.onSuppressorError?.(runningKind);
      suppressor.port.onmessage = (event) => {
        if (typeof event.data === "boolean") listeners.forEach((listener) => listener(event.data));
        else if (event.data && typeof event.data === "object" && "error" in event.data) options.onSuppressorError?.(runningKind);
      };
      chainEnd.connect(suppressor);
      chainEnd = suppressor;
    }

    const compressor = track(mono(context.createDynamicsCompressor()));
    compressor.channelInterpretation = "speakers";
    compressor.threshold.value = MIC_COMPRESSOR.thresholdDb;
    compressor.knee.value = MIC_COMPRESSOR.kneeDb;
    compressor.ratio.value = MIC_COMPRESSOR.ratio;
    compressor.attack.value = MIC_COMPRESSOR.attackS;
    compressor.release.value = MIC_COMPRESSOR.releaseS;
    // Desfaz o makeup automático do compressor (ver MIC_COMPRESSOR_MAKEUP_DB):
    // sem isso o ruído que sobrou subia ~5 dB junto com a voz.
    const makeup = track(mono(context.createGain()));
    makeup.gain.value = Math.pow(10, -MIC_COMPRESSOR_MAKEUP_DB / 20);
    chainEnd.connect(compressor).connect(makeup).connect(limiter);

    let levelerTick: (() => void) | null = null;
    if (levelerGain) {
      const analyser = track(context.createAnalyser());
      analyser.fftSize = 1024;
      makeup.connect(analyser);
      const gain = levelerGain;
      const samples = new Float32Array(analyser.fftSize);
      let smoothedDb = MIC_LEVELER_TARGET_DB;
      let warm = false;
      // Sem VAD (round-trip do servidor) o nivelador mede sempre, como antes.
      let speaking = !suppressor;
      listeners.add((value) => { speaking = value; });
      levelerTick = () => {
        if (!speaking) return;
        analyser.getFloatTimeDomainData(samples);
        const rms = Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length);
        const levelDb = 20 * Math.log10(Math.max(rms, 0.00001));
        if (levelDb < MIC_LEVELER_SILENCE_DB) return;
        smoothedDb = warm ? smoothedDb + (levelDb - smoothedDb) * MIC_LEVELER_SMOOTHING : levelDb;
        warm = true;
        const correctionDb = Math.max(-MIC_LEVELER_MAX_CUT_DB, Math.min(MIC_LEVELER_MAX_BOOST_DB, MIC_LEVELER_TARGET_DB - smoothedDb));
        gain.gain.setTargetAtTime(Math.pow(10, correctionDb / 20), context.currentTime, MIC_LEVELER_TIME_CONSTANT_S);
      };
    }

    return {
      inputGain, limiter, output: limiter, highPass, compressor, cloudEnhanceActive, disconnect,
      onVoiceActivity: (listener) => { listeners.add(listener); },
      ...(suppressor ? { suppressor } : {}),
      ...(suppressorKind ? { suppressorKind } : {}),
      ...(levelerGain ? { levelerGain } : {}),
      ...(levelerTick ? { levelerTick } : {}),
    };
  } catch (error) {
    disconnect();
    throw error;
  }
}
