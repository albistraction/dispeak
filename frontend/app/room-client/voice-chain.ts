// Cadeia Web Audio do microfone (v4, 2026-10-30), como função pura: recebe o
// contexto (real ou OfflineAudioContext) e o nó de origem e monta exatamente
// os mesmos nós que a chamada usa. room-client.tsx (createVoiceSuppressor)
// liga a saída no micMuteGain/destino/monitor; scripts/voice-bench.mjs roda a
// MESMA função num OfflineAudioContext para medir.
//
// Voz/Personalizado: source → supressor (slot) → gate de atividade de voz →
//   volume de entrada → soft clip (WaveShaper).
// Estúdio: source → volume de entrada → soft clip. Nada mais.
//
// Sem compressor e sem nivelador (eram suspeitos do "bombeamento" e dos
// cortes). O supressor fica num "slot" com um GainNode de crossfade: trocar de
// supressor monta o novo slot ao lado e cruza os dois em 20 ms
// (SUPPRESSOR_CROSSFADE_MS), sem reabrir o microfone nem cortar a voz. Se um
// worklet falha ao montar ou rodar, a cadeia cai para o "Padrão do navegador"
// (slot sem processamento + noiseSuppression nativo, ligado por quem montou)
// e avisa (onSuppressorError) para aquele supressor não ser tentado de novo.
import { INPUT_VOLUME_TIME_CONSTANT_S, NOISE_GATE_SUPPRESSOR, SUPPRESSOR_CROSSFADE_MS, chainRnnoiseParams, isWorkletSuppressor, micProcessing, softLimiterCurve, type NoiseSuppressor, type VoiceSettings, type WorkletSuppressor } from "../voice-settings";
import { sensitivityToGateThreshold } from "../voice-activity";
import { createVoiceRnnoiseNode, loadVoiceRnnoiseWorkletModule } from "./voice-rnnoise-worklet";
import { createVoiceGateNode, loadVoiceGateWorkletModule, type VoiceGateConfig, type VoiceGateLevel, type VoiceGateNode } from "./voice-gate-worklet";

// Nomes com que os processadores do @sapphi-red/web-noise-suppressor (0.4.1,
// versão exata) se registram — conferidos contra o dist do pacote em
// tests/voice-chain.test.mjs. O RNNoise usa o processador NOSSO.
export const PACKAGE_WORKLET_NAMES = {
  gate: "@sapphi-red/web-noise-suppressor/noise-gate",
  speex: "@sapphi-red/web-noise-suppressor/speex",
  gtcrn: "@sapphi-red/web-noise-suppressor/gtcrn",
} as const;
export type PackageWorklet = keyof typeof PACKAGE_WORKLET_NAMES;
export type SuppressorWasm = "rnnoise" | "speex" | "gtcrn";

export type VoiceChainOptions = {
  /** Volume de entrada (1 = 100%), aplicado depois do gate. */
  inputGain: number;
  /** Bytes do WASM do supressor, já validados. Lança se não carregar — aquele supressor cai para o filtro do navegador. */
  loadSuppressorWasm: (kind: SuppressorWasm) => Promise<ArrayBuffer>;
  /** Registra no contexto o processador do pacote (Gate/Speex/GTCRN). */
  loadPackageWorklet: (kind: PackageWorklet, context: BaseAudioContext) => Promise<void>;
  /** Supressor que já falhou nesta aba não é tentado de novo. */
  isSuppressorBroken?: (kind: WorkletSuppressor) => boolean;
  /** Um worklet falhou ao montar ou rodar; a cadeia já está no "Padrão do navegador". */
  onSuppressorError?: (kind: WorkletSuppressor) => void;
  /** Relatórios do gate (~15/s) para o medidor da sensibilidade. */
  onGateLevel?: (level: VoiceGateLevel) => void;
  /** O gate já nasce mandando relatórios (padrão). A chamada passa false e liga só com o medidor aberto (gate.setLevelReporting). */
  reportGateLevels?: boolean;
};

export type VoiceChain = {
  /** Volume de entrada (GainNode depois do gate). */
  inputGain: GainNode;
  softClip: WaveShaperNode;
  /** Último nó da cadeia (antes do mudo): ligar no micMuteGain e no monitor. */
  output: AudioNode;
  gate?: VoiceGateNode;
  /** Supressor que está de fato rodando (pode ser "browser" depois de uma falha). */
  activeSuppressor(): NoiseSuppressor;
  /** Troca o supressor ao vivo, com crossfade. Resolve com o supressor efetivo. */
  setSuppressor(kind: NoiseSuppressor): Promise<NoiseSuppressor>;
  /** Sensibilidade automática/manual do gate (sem reabrir o microfone). */
  configureGate(settings: VoiceSettings): void;
  setInputVolume(value: number): void;
  /** Desconecta todos os nós e solta os supressores (não fecha o contexto). */
  disconnect(): void;
};

type Slot = { kind: NoiseSuppressor; fade: GainNode; release(): void };

function mono<T extends AudioNode>(node: T): T {
  node.channelCount = 1;
  node.channelCountMode = "explicit";
  return node;
}

/** Gate de atividade de voz para as preferências: aplicado fora do Estúdio; limiar automático ou o do controle de sensibilidade. */
export function voiceGateConfig(settings: VoiceSettings): VoiceGateConfig {
  return { apply: micProcessing(settings).gate, auto: settings.autoSensitivity, manualThresholdRms: sensitivityToGateThreshold(settings.sensitivity) };
}

export async function buildVoiceChain(context: BaseAudioContext, source: AudioNode, settings: VoiceSettings, options: VoiceChainOptions): Promise<VoiceChain> {
  const processing = micProcessing(settings);
  const nodes: AudioNode[] = [];
  const track = <T extends AudioNode>(node: T): T => { nodes.push(node); return node; };
  const loadedModules = new Set<string>();
  let gate: VoiceGateNode | undefined;
  let current: Slot | null = null;
  let switchToken = 0;
  let disposed = false;
  const disconnect = () => { disposed = true; current?.release(); current = null; gate?.dispose(); nodes.forEach((node) => node.disconnect()); };
  try {
    const inputGain = track(mono(context.createGain()));
    inputGain.gain.value = options.inputGain;
    const softClip = track(mono(context.createWaveShaper()));
    softClip.curve = softLimiterCurve();
    softClip.oversample = "2x";
    inputGain.connect(softClip);
    const setInputVolume = (value: number) => inputGain.gain.setTargetAtTime(value, context.currentTime, INPUT_VOLUME_TIME_CONSTANT_S);

    if (!processing.gate) {
      // Estúdio: o som vai como sai do microfone (só volume e soft clip).
      source.connect(inputGain);
      return { inputGain, softClip, output: softClip, disconnect, setInputVolume, activeSuppressor: () => "off", setSuppressor: async () => "off", configureGate: () => undefined };
    }

    // Se o worklet do gate não carregar, a exceção sobe e enableMic cai para a faixa crua.
    await loadVoiceGateWorkletModule(context);
    const gateNode = gate = createVoiceGateNode(context, { ...voiceGateConfig(settings), reportLevels: options.reportGateLevels !== false });
    gateNode.port.onmessage = (event) => { if (event.data?.type === "level") options.onGateLevel?.(event.data as VoiceGateLevel); };
    gateNode.connect(inputGain);

    const loadOnce = async (key: string, load: () => Promise<void>) => { if (loadedModules.has(key)) return; await load(); loadedModules.add(key); };
    const fail = (kind: WorkletSuppressor) => {
      if (disposed) return;
      options.onSuppressorError?.(kind);
      if (current?.kind === kind) void setSuppressor("browser");
    };

    async function createSlot(kind: NoiseSuppressor): Promise<Slot> {
      const fade = mono(context.createGain());
      fade.gain.value = 0;
      if (!isWorkletSuppressor(kind)) {
        source.connect(fade).connect(gateNode);
        return { kind, fade, release: () => { try { source.disconnect(fade); } catch { /* já solto */ } fade.disconnect(); } };
      }
      if (options.isSuppressorBroken?.(kind)) throw new Error("Este supressor de ruído já falhou neste dispositivo.");
      let node: AudioWorkletNode;
      let destroy = () => undefined as void;
      if (kind === "rnnoise") {
        const [wasmBinary] = await Promise.all([options.loadSuppressorWasm("rnnoise"), loadOnce("rnnoise", () => loadVoiceRnnoiseWorkletModule(context))]);
        const rnnoise = createVoiceRnnoiseNode(context, { wasmBinary, ...chainRnnoiseParams() });
        node = rnnoise;
        destroy = () => rnnoise.destroy();
        // O WASM pode falhar só dentro do worklet: o processador avisa por mensagem.
        rnnoise.port.onmessage = (event) => { if (event.data && typeof event.data === "object" && "error" in event.data) fail(kind); };
      } else {
        const [wasmBinary] = await Promise.all([kind === "gate" ? Promise.resolve(null) : options.loadSuppressorWasm(kind), loadOnce(kind, () => options.loadPackageWorklet(kind, context))]);
        const processorOptions = kind === "gate"
          ? { openThreshold: NOISE_GATE_SUPPRESSOR.openThresholdDb, closeThreshold: NOISE_GATE_SUPPRESSOR.closeThresholdDb, holdMs: NOISE_GATE_SUPPRESSOR.holdMs, maxChannels: 1 }
          : { maxChannels: 1, wasmBinary };
        node = new AudioWorkletNode(context, PACKAGE_WORKLET_NAMES[kind], { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 1, channelCountMode: "explicit", processorOptions });
        if (kind !== "gate") destroy = () => node.port.postMessage("destroy");
      }
      node.onprocessorerror = () => fail(kind);
      source.connect(node).connect(fade).connect(gateNode);
      return { kind, fade, release: () => { destroy(); try { source.disconnect(node); } catch { /* já solto */ } node.disconnect(); fade.disconnect(); } };
    }

    async function mountSlot(kind: NoiseSuppressor): Promise<Slot> {
      try { return await createSlot(kind); }
      catch (error) {
        if (!isWorkletSuppressor(kind)) throw error;
        options.onSuppressorError?.(kind);
        return createSlot("browser");
      }
    }

    async function setSuppressor(kind: NoiseSuppressor): Promise<NoiseSuppressor> {
      if (disposed || !current) return current?.kind ?? kind;
      if (kind === current.kind) return kind;
      const token = ++switchToken;
      const next = await mountSlot(kind);
      if (disposed || token !== switchToken || !current) { next.release(); return current?.kind ?? next.kind; }
      // Crossfade linear: o slot antigo desce e o novo sobe juntos, sem buraco.
      const previous = current;
      const now = context.currentTime, end = now + SUPPRESSOR_CROSSFADE_MS / 1000;
      previous.fade.gain.cancelScheduledValues(now);
      previous.fade.gain.setValueAtTime(previous.fade.gain.value, now);
      previous.fade.gain.linearRampToValueAtTime(0, end);
      next.fade.gain.setValueAtTime(0, now);
      next.fade.gain.linearRampToValueAtTime(1, end);
      current = next;
      gateNode.reset();
      setTimeout(() => previous.release(), SUPPRESSOR_CROSSFADE_MS + 40);
      return next.kind;
    }

    const first = await mountSlot(processing.suppressor);
    first.fade.gain.value = 1;
    current = first;

    return {
      inputGain, softClip, output: softClip, gate: gateNode, disconnect, setInputVolume, setSuppressor,
      activeSuppressor: () => current?.kind ?? "off",
      configureGate: (next) => gateNode.configure(voiceGateConfig(next)),
    };
  } catch (error) {
    disconnect();
    throw error;
  }
}
