// Dispositivo de saída de áudio (alto-falante/fone) escolhido pelo usuário,
// aplicado com setSinkId em todo lugar que toca som: vozes da chamada,
// áudio da transmissão, player da sessão, teste do microfone, soundboard e
// sons da interface. Fica num módulo (não em estado React) porque quem
// aplica são elementos e AudioContexts criados fora do React — o mesmo
// desenho do AudioContext compartilhado de ui-sounds.ts. O workspace decide
// o dispositivo (setOutputDeviceId); cada dono de elemento aplica ao criar
// (applyOutputToElement/applyOutputToContext) e reaplica quando muda
// (onOutputDeviceChange). "" = saída padrão do sistema.
export const OUTPUT_DEVICE_STORAGE_KEY = "concord-output-device";

export type OutputDeviceOption = { deviceId: string; label: string };
type DeviceLike = { kind: string; deviceId: string; label: string };
type SinkElement = { setSinkId?: (sinkId: string) => Promise<void>; sinkId?: string };
type SinkContext = { setSinkId?: (sinkId: string) => Promise<void>; sinkId?: unknown };

let currentOutputDeviceId = "";
const listeners = new Set<(deviceId: string) => void>();

/** O navegador deixa escolher a saída? (Chromium/Edge sim; Firefox/Safari, em geral, não.) */
export function supportsOutputSelection(): boolean {
  return typeof HTMLMediaElement !== "undefined" && typeof (HTMLMediaElement.prototype as SinkElement).setSinkId === "function";
}

/** Saídas de áudio da lista do enumerateDevices, com rótulo de reserva (os rótulos só vêm depois da permissão do microfone). */
export function outputDeviceOptions(devices: readonly DeviceLike[]): OutputDeviceOption[] {
  return devices.filter((device) => device.kind === "audiooutput" && device.deviceId)
    .map((device, index) => ({ deviceId: device.deviceId, label: device.label || `Saída ${index + 1}` }));
}

/** O que usar com a lista atual: o escolhido se ainda existir; senão a padrão, avisando que sumiu (lista vazia = sem permissão, não dá para afirmar). */
export function resolveOutputDevice(saved: string, options: readonly OutputDeviceOption[]): { deviceId: string; missing: boolean } {
  if (!saved || saved === "default") return { deviceId: "", missing: false };
  if (options.length === 0) return { deviceId: saved, missing: false };
  return options.some((option) => option.deviceId === saved) ? { deviceId: saved, missing: false } : { deviceId: "", missing: true };
}

export function getOutputDeviceId() { return currentOutputDeviceId; }

export function setOutputDeviceId(deviceId: string) {
  if (deviceId === currentOutputDeviceId) return;
  currentOutputDeviceId = deviceId;
  for (const listener of listeners) { try { listener(deviceId); } catch { /* um assinante quebrado não derruba os outros */ } }
}

export function onOutputDeviceChange(listener: (deviceId: string) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Aplica a saída escolhida num <audio>/<video>. false = sem suporte ou o navegador recusou (continua na saída anterior). */
export async function applyOutputToElement(element: SinkElement | null | undefined, deviceId = currentOutputDeviceId): Promise<boolean> {
  if (!element || typeof element.setSinkId !== "function") return false;
  if ((element.sinkId ?? "") === deviceId) return true;
  try { await element.setSinkId(deviceId); return true; } catch { return false; }
}

/** Nó final de um grafo Web Audio que respeita a saída escolhida: o próprio destination com AudioContext.setSinkId (Chrome 110+)
 * ou, sem ele (Firefox), um MediaStreamDestination tocado num <audio> com setSinkId. Acompanha as trocas até dispose(). */
export function routedOutput(context: AudioContext): { node: AudioNode; dispose(): void } {
  if (typeof (context as SinkContext).setSinkId === "function" || !supportsOutputSelection() || typeof context.createMediaStreamDestination !== "function") {
    void applyOutputToContext(context as SinkContext);
    const stop = onOutputDeviceChange((deviceId) => { void applyOutputToContext(context as SinkContext, deviceId); });
    return { node: context.destination, dispose: stop };
  }
  const destination = context.createMediaStreamDestination();
  const audio = new Audio();
  audio.autoplay = true;
  audio.srcObject = destination.stream;
  void applyOutputToElement(audio as SinkElement).then(() => audio.play()).catch(() => undefined);
  const stop = onOutputDeviceChange((deviceId) => { void applyOutputToElement(audio as SinkElement, deviceId); });
  return { node: destination, dispose: () => { stop(); audio.pause(); audio.srcObject = null; destination.disconnect(); } };
}

/** Mesmo para um AudioContext (Chrome 110+); sem AudioContext.setSinkId o som do contexto fica na saída padrão. */
export async function applyOutputToContext(context: SinkContext | null | undefined, deviceId = currentOutputDeviceId): Promise<boolean> {
  if (!context || typeof context.setSinkId !== "function") return false;
  if (typeof context.sinkId === "string" && context.sinkId === deviceId) return true;
  try { await context.setSinkId(deviceId); return true; } catch { return false; }
}
