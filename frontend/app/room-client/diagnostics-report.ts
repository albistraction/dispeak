// Relatório de diagnóstico da chamada (auditoria de transmissão de 2026-11-09): o que um desenvolvedor precisa
// para dizer se o problema de UMA pessoa está em quem transmite, em quem recebe, na rede ou na infraestrutura.
// Puro — sem DOM — para o teste executar (tests/diagnostics-report.test.mjs).
//
// Privacidade: só números do getStats() e estados. Nenhum endereço IP (o candidato ICE entra só pelo tipo e
// protocolo), nenhum nome (participantes viram "participante 1, 2…"), nenhum conteúdo. Nada é enviado
// sozinho: a pessoa copia e anexa ao relato de bug, se quiser. Os eventos são os avisos "Concord:" do próprio app,
// com ids encurtados (concord-events.ts).
import type { ConcordEvent } from "./concord-events";

type RawStats = { type?: string; id?: string; [key: string]: unknown };

const num = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);
const str = (value: unknown): string | null => (typeof value === "string" && value.length > 0 ? value : null);
const round = (value: number | null, digits = 1): number | null => (value === null ? null : Math.round(value * 10 ** digits) / 10 ** digits);

export type TransportSummary = {
  iceState: string | null;
  dtlsState: string | null;
  /** host | srflx | prflx | relay — de cada ponta do par escolhido. */
  localCandidate: string | null;
  remoteCandidate: string | null;
  /** udp | tcp — protocolo do par escolhido. */
  protocol: string | null;
  /** udp | tcp | tls — como o relay TURN foi alcançado (só com candidato local relay). */
  relayProtocol: string | null;
  rttMs: number | null;
  availableOutgoingKbps: number | null;
  /** availableIncomingBitrate do par em uso (quem assiste); muitos navegadores não preenchem. */
  availableIncomingKbps: number | null;
};

export type OutboundSummary = {
  kind: string;
  rid: string | null;
  codec: string | null;
  width: number | null;
  height: number | null;
  fps: number | null;
  targetKbps: number | null;
  qualityLimitation: string | null;
  /** qualityLimitationResolutionChanges: quantas vezes o próprio encoder trocou a resolução desta camada (acumulado). */
  resolutionChanges: number | null;
  /** false = a camada está desligada no sender (simulcast pausado). */
  active: boolean | null;
  encoder: string | null;
  hardwareEncoder: boolean | null;
  nack: number | null;
  pli: number | null;
  fir: number | null;
  retransmittedPackets: number | null;
  remoteLossPercent: number | null;
  remoteJitterMs: number | null;
};

export type InboundSummary = {
  kind: string;
  /** rid da camada recebida, quando o navegador expõe (atrás do SFU o Chromium costuma não expor). */
  rid: string | null;
  codec: string | null;
  lossPercent: number | null;
  jitterMs: number | null;
  jitterBufferMs: number | null;
  width: number | null;
  height: number | null;
  fps: number | null;
  framesDecoded: number | null;
  framesDropped: number | null;
  freezes: number | null;
  freezeSeconds: number | null;
  decoder: string | null;
  hardwareDecoder: boolean | null;
  /** Áudio: parte das amostras inventadas pelo decodificador para esconder perda. */
  concealedPercent: number | null;
  nack: number | null;
  pli: number | null;
  fir: number | null;
};

export type ConnectionSummary = { transport: TransportSummary | null; outbound: OutboundSummary[]; inbound: InboundSummary[] };

export type E2eeDiagnostics = { encrypted: number; decrypted: number; passedPlain: number; droppedNoKey: number; droppedInvalid: number; droppedPlain: number };

export type DiagnosticsInput = {
  generatedAt: string;
  userAgent: string;
  callStatus: string;
  signaling: string;
  voiceSuppression: string;
  local: { screen: string | null; camera: string | null };
  peers: { connectionState: string; iceConnectionState: string; stats: Iterable<RawStats> }[];
  sfu: { phase: string; e2ee: boolean; e2eeStats: E2eeDiagnostics | null; publishing: boolean; watching: boolean; stats: Iterable<RawStats> | null } | null;
  /** Este cliente desistiu do SFU de vez (sem SFU no deploy ou navegador sem cifragem de quadros): tudo vai por P2P. */
  sfuUnavailable?: boolean;
  /** Últimos avisos "Concord:" do console (room-client/concord-events.ts), para quem não abre o DevTools. */
  events?: ConcordEvent[];
};

export type DiagnosticsReport = {
  version: 1;
  generatedAt: string;
  userAgent: string;
  call: { status: string; signaling: string; voiceSuppression: string; screen: string | null; camera: string | null };
  peers: (ConnectionSummary & { label: string; connectionState: string; iceConnectionState: string })[];
  sfu: (ConnectionSummary & { phase: string; e2ee: boolean; e2eeStats: E2eeDiagnostics | null; publishing: boolean; watching: boolean }) | null;
  /** Leitura automática do gargalo provável, em pt-BR. */
  findings: string[];
  sfuUnavailable: boolean;
  events: ConcordEvent[];
};

function codecOf(byId: Map<unknown, RawStats>, stat: RawStats): string | null {
  const codec = byId.get(stat.codecId);
  return codec ? str(codec.mimeType) : null;
}

export function summarizeConnection(report: Iterable<RawStats>): ConnectionSummary {
  const stats = [...report];
  const byId = new Map(stats.map((stat) => [stat.id, stat]));
  const transportStat = stats.find((stat) => stat.type === "transport");
  const pair = (transportStat && typeof transportStat.selectedCandidatePairId === "string" ? byId.get(transportStat.selectedCandidatePairId) : undefined)
    ?? stats.find((stat) => stat.type === "candidate-pair" && stat.state === "succeeded" && (stat.nominated === true || stat.selected === true));
  const local = pair ? byId.get(pair.localCandidateId) : undefined;
  const remote = pair ? byId.get(pair.remoteCandidateId) : undefined;
  const transport: TransportSummary | null = transportStat || pair ? {
    iceState: str(transportStat?.iceState),
    dtlsState: str(transportStat?.dtlsState),
    localCandidate: str(local?.candidateType),
    remoteCandidate: str(remote?.candidateType),
    protocol: str(local?.protocol),
    relayProtocol: local?.candidateType === "relay" ? str(local.relayProtocol) : null,
    rttMs: round(num(pair?.currentRoundTripTime) === null ? null : num(pair?.currentRoundTripTime)! * 1000, 0),
    availableOutgoingKbps: round(num(pair?.availableOutgoingBitrate) === null ? null : num(pair?.availableOutgoingBitrate)! / 1000, 0),
    availableIncomingKbps: round(num(pair?.availableIncomingBitrate) === null ? null : num(pair?.availableIncomingBitrate)! / 1000, 0),
  } : null;

  const remoteInbound = new Map(stats.filter((stat) => stat.type === "remote-inbound-rtp").map((stat) => [stat.localId, stat]));
  const outbound = stats.filter((stat) => stat.type === "outbound-rtp").map((stat): OutboundSummary => {
    const remoteStat = remoteInbound.get(stat.id);
    const fractionLost = num(remoteStat?.fractionLost);
    const remoteJitter = num(remoteStat?.jitter);
    const target = num(stat.targetBitrate);
    return {
      kind: str(stat.kind) ?? "?",
      rid: str(stat.rid),
      codec: codecOf(byId, stat),
      width: num(stat.frameWidth),
      height: num(stat.frameHeight),
      fps: round(num(stat.framesPerSecond)),
      targetKbps: target === null ? null : Math.round(target / 1000),
      qualityLimitation: str(stat.qualityLimitationReason),
      resolutionChanges: num(stat.qualityLimitationResolutionChanges),
      active: typeof stat.active === "boolean" ? stat.active : null,
      encoder: str(stat.encoderImplementation),
      hardwareEncoder: typeof stat.powerEfficientEncoder === "boolean" ? stat.powerEfficientEncoder : null,
      nack: num(stat.nackCount),
      pli: num(stat.pliCount),
      fir: num(stat.firCount),
      retransmittedPackets: num(stat.retransmittedPacketsSent),
      remoteLossPercent: fractionLost === null ? null : round(fractionLost * 100),
      remoteJitterMs: remoteJitter === null ? null : round(remoteJitter * 1000),
    };
  });

  const inbound = stats.filter((stat) => stat.type === "inbound-rtp").map((stat): InboundSummary => {
    const received = num(stat.packetsReceived) ?? 0;
    const lost = Math.max(0, num(stat.packetsLost) ?? 0);
    const jitter = num(stat.jitter);
    const bufferDelay = num(stat.jitterBufferDelay), emitted = num(stat.jitterBufferEmittedCount);
    const concealed = num(stat.concealedSamples), samples = num(stat.totalSamplesReceived);
    return {
      kind: str(stat.kind) ?? "?",
      rid: str(stat.rid),
      codec: codecOf(byId, stat),
      lossPercent: received + lost > 0 ? round((lost / (received + lost)) * 100) : null,
      jitterMs: jitter === null ? null : round(jitter * 1000),
      jitterBufferMs: bufferDelay !== null && emitted ? round((bufferDelay / emitted) * 1000, 0) : null,
      width: num(stat.frameWidth),
      height: num(stat.frameHeight),
      fps: round(num(stat.framesPerSecond)),
      framesDecoded: num(stat.framesDecoded),
      framesDropped: num(stat.framesDropped),
      freezes: num(stat.freezeCount),
      freezeSeconds: round(num(stat.totalFreezesDuration)),
      decoder: str(stat.decoderImplementation),
      hardwareDecoder: typeof stat.powerEfficientDecoder === "boolean" ? stat.powerEfficientDecoder : null,
      concealedPercent: concealed !== null && samples ? round((concealed / samples) * 100) : null,
      nack: num(stat.nackCount),
      pli: num(stat.pliCount),
      fir: num(stat.firCount),
    };
  });
  return { transport, outbound, inbound };
}

// Limiares das leituras automáticas. Conservadores: só aparecem quando o sinal é claro.
export const FINDING_LOSS_PERCENT = 3;
export const FINDING_RTT_MS = 300;
export const FINDING_DROPPED_SHARE = 0.05;
export const FINDING_CONCEALED_PERCENT = 5;

/** Onde está o gargalo, pelo que as estatísticas mostram. Cada leitura diz o lado (transmissor, receptor, rede). */
export function diagnoseConnections(peers: ConnectionSummary[], sfu: (ConnectionSummary & { e2eeStats: E2eeDiagnostics | null }) | null): string[] {
  const findings = new Set<string>();
  const all = [...peers, ...(sfu ? [sfu] : [])];
  for (const connection of all) {
    const transport = connection.transport;
    if (transport?.localCandidate === "relay" && transport.relayProtocol && transport.relayProtocol !== "udp")
      findings.add(`Rede: só o relay TURN por ${transport.relayProtocol.toUpperCase()} passou (UDP bloqueado). Funciona, com latência maior.`);
    if (transport?.rttMs !== null && transport?.rttMs !== undefined && transport.rttMs > FINDING_RTT_MS)
      findings.add(`Rede: ping de ${transport.rttMs} ms numa das conexões.`);
    for (const out of connection.outbound) {
      if (out.qualityLimitation === "cpu") findings.add(`Transmissor: o encoder${out.encoder ? ` (${out.encoder})` : ""} está limitado pela CPU.`);
      if (out.qualityLimitation === "bandwidth") findings.add("Transmissor: o upload não comporta a qualidade pedida (limitação por banda).");
      if (out.kind === "video" && out.hardwareEncoder === false) findings.add(`Transmissor: vídeo codificado por software${out.encoder ? ` (${out.encoder})` : ""}.`);
      if (out.kind === "video" && out.active === false) findings.add(`Transmissor: a camada ${out.rid ?? "de vídeo"} está desligada no envio.`);
      if (out.kind === "video" && out.resolutionChanges !== null && out.resolutionChanges > 0) findings.add(`Transmissor: o encoder trocou a resolução${out.rid ? ` da camada ${out.rid}` : ""} ${out.resolutionChanges} vez(es) para se adaptar.`);
      if (out.remoteLossPercent !== null && out.remoteLossPercent > FINDING_LOSS_PERCENT) findings.add(`Rede: ${out.remoteLossPercent} % do que sai daqui se perde no caminho.`);
    }
    for (const input of connection.inbound) {
      if (input.lossPercent !== null && input.lossPercent > FINDING_LOSS_PERCENT) findings.add(`Rede: ${input.lossPercent} % de perda no ${input.kind === "audio" ? "áudio" : "vídeo"} recebido.`);
      if (input.kind === "video" && input.framesDecoded && input.framesDropped !== null && input.framesDropped / input.framesDecoded > FINDING_DROPPED_SHARE)
        findings.add(`Receptor: ${Math.round((input.framesDropped / input.framesDecoded) * 100)} % dos quadros descartados${input.hardwareDecoder === false ? " (decodificação por software)" : ""}.`);
      if (input.kind === "audio" && input.concealedPercent !== null && input.concealedPercent > FINDING_CONCEALED_PERCENT)
        findings.add(`Rede: ${input.concealedPercent} % do áudio recebido foi reconstruído pelo decodificador (perda ou jitter).`);
    }
  }
  const e2ee = sfu?.e2eeStats;
  if (e2ee && e2ee.droppedNoKey > 0) findings.add(`Criptografia: ${e2ee.droppedNoKey} quadro(s) descartado(s) por chave ainda não recebida.`);
  if (e2ee && e2ee.droppedInvalid > 0) findings.add(`Criptografia: ${e2ee.droppedInvalid} quadro(s) que não autenticaram (chave errada ou adulteração).`);
  if (e2ee && e2ee.droppedPlain > 0) findings.add(`Criptografia: ${e2ee.droppedPlain} quadro(s) em claro recusado(s) numa transmissão cifrada.`);
  return [...findings];
}

export function buildDiagnosticsReport(input: DiagnosticsInput): DiagnosticsReport {
  const peers = input.peers.map((peer, index) => ({ label: `participante ${index + 1}`, connectionState: peer.connectionState, iceConnectionState: peer.iceConnectionState, ...summarizeConnection(peer.stats) }));
  const sfu = input.sfu ? { phase: input.sfu.phase, e2ee: input.sfu.e2ee, e2eeStats: input.sfu.e2eeStats, publishing: input.sfu.publishing, watching: input.sfu.watching, ...summarizeConnection(input.sfu.stats ?? []) } : null;
  return {
    version: 1,
    generatedAt: input.generatedAt,
    userAgent: input.userAgent,
    call: { status: input.callStatus, signaling: input.signaling, voiceSuppression: input.voiceSuppression, screen: input.local.screen, camera: input.local.camera },
    peers,
    sfu,
    findings: [...diagnoseConnections(peers, sfu), ...(input.sfuUnavailable ? ["Transmissão: este cliente desistiu do SFU nesta chamada (sem SFU no deploy ou navegador sem cifragem de quadros); tela e webcam vão por P2P."] : [])],
    sfuUnavailable: input.sfuUnavailable === true,
    events: input.events ?? [],
  };
}
