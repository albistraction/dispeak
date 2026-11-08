// Diagnóstico de rede da chamada (2026-10-31): lê do getStats() o que o
// popover "Conexão de voz" mostra por pessoa (ping, perda, jitter, rota) e
// transforma o resultado do "Testar conexão" numa recomendação em pt-BR.
// Puro — sem DOM — para o teste executar (tests/network-diagnostics.test.mjs).
type RawStats = { type?: string; id?: string; kind?: string; mediaType?: string; [key: string]: unknown };

/** Rota do par de candidatos escolhido: direto (host), atravessando NAT (srflx/prflx) ou pelo relay TURN. */
export type RouteType = "host" | "srflx" | "relay";
export const ROUTE_TYPE_LABELS: Record<RouteType, string> = { host: "Direta", srflx: "Via NAT", relay: "Via relay (TURN)" };
export type LinkQuality = "good" | "fair" | "poor";

const num = (value: unknown): number | null => typeof value === "number" && Number.isFinite(value) ? value : null;
const round1 = (value: number) => Math.round(value * 10) / 10;

/** Qualquer ponta em relay = relay; senão, qualquer ponta refletida pelo NAT = via NAT; as duas locais = direta. */
export function classifyRoute(localType: unknown, remoteType: unknown): RouteType | null {
  const types = [localType, remoteType].filter((type): type is string => typeof type === "string");
  if (!types.length) return null;
  if (types.includes("relay")) return "relay";
  if (types.some((type) => type === "srflx" || type === "prflx")) return "srflx";
  return types.every((type) => type === "host") ? "host" : null;
}

/** A pior rota de várias (relay > NAT > direta), para o resumo do teste. */
export function worstRoute(routes: (RouteType | null)[]): RouteType | null {
  return routes.includes("relay") ? "relay" : routes.includes("srflx") ? "srflx" : routes.includes("host") ? "host" : null;
}

export type SelectedPair = { rttMs: number | null; availableOutgoingKbps: number | null; route: RouteType | null; protocol: string | null };

/** Par de candidatos em uso: o do `transport.selectedCandidatePairId`; sem ele, o nominado/selecionado que já respondeu. */
export function readSelectedPair(report: Iterable<RawStats>): SelectedPair | null {
  const stats = [...report];
  const byId = new Map(stats.map((stat) => [stat.id, stat]));
  const transport = stats.find((stat) => stat.type === "transport" && typeof stat.selectedCandidatePairId === "string");
  const pair = (transport ? byId.get(transport.selectedCandidatePairId as string) : undefined)
    ?? stats.find((stat) => stat.type === "candidate-pair" && stat.state === "succeeded" && (stat.nominated === true || stat.selected === true));
  if (!pair) return null;
  const local = byId.get(pair.localCandidateId as string), remote = byId.get(pair.remoteCandidateId as string);
  const rtt = num(pair.currentRoundTripTime), available = num(pair.availableOutgoingBitrate);
  const protocol = remote?.protocol ?? local?.protocol;
  return {
    rttMs: rtt === null ? null : Math.round(rtt * 1000),
    availableOutgoingKbps: available === null ? null : Math.round(available / 1000),
    route: classifyRoute(local?.candidateType, remote?.candidateType),
    protocol: typeof protocol === "string" ? protocol.toUpperCase() : null,
  };
}

/** Contadores do áudio que chega de um par (a voz dele). */
export type AudioCounters = { received: number; lost: number; jitterMs: number | null };

export function readInboundAudio(report: Iterable<RawStats>): AudioCounters | null {
  let found = false, received = 0, lost = 0, jitterMs: number | null = null;
  for (const stat of report) {
    if (stat.type !== "inbound-rtp" || (stat.kind ?? stat.mediaType) !== "audio") continue;
    found = true;
    received += num(stat.packetsReceived) ?? 0;
    lost += Math.max(0, num(stat.packetsLost) ?? 0);
    const jitter = num(stat.jitter);
    if (jitter !== null) jitterMs = Math.max(jitterMs ?? 0, Math.round(jitter * 1000));
  }
  return found ? { received, lost, jitterMs } : null;
}

/** Perda (%) desde a leitura anterior — a acumulada da chamada inteira esconde o que está acontecendo agora.
 *  Sem leitura anterior ou com contador que voltou (par recriado), conta desde o começo. */
export function lossPercentBetween(previous: AudioCounters | null | undefined, next: AudioCounters): number | null {
  const { received, lost } = audioCountersDelta(previous, next);
  return received + lost > 0 ? round1((lost / (received + lost)) * 100) : null;
}

/** Mesma régua do ícone de sinal: até 250 ms (e perda baixa) é bom, até 500 ms instável, acima disso ruim. */
export function linkQuality(rttMs: number | null, lossPercent: number | null): LinkQuality {
  const rtt = rttMs ?? 0, loss = lossPercent ?? 0;
  if (rtt > 500 || loss >= 10) return "poor";
  if (rtt > 250 || loss >= 3) return "fair";
  return "good";
}

const QUALITY_RANK: Record<LinkQuality, number> = { good: 0, fair: 1, poor: 2 };
export type PeerLink = { displayName: string; rttMs: number | null; lossPercent: number | null };

/** Média, pior e melhor ping da malha (só quem tem medida). */
export function summarizeVoiceRtt<T extends PeerLink>(peers: T[]): { averageMs: number | null; worst: T | null; bestMs: number | null } {
  const measured = peers.filter((peer) => peer.rttMs !== null);
  if (!measured.length) return { averageMs: null, worst: null, bestMs: null };
  const worst = measured.reduce((left, right) => (right.rttMs as number) > (left.rttMs as number) ? right : left);
  return { averageMs: Math.round(measured.reduce((sum, peer) => sum + (peer.rttMs as number), 0) / measured.length), worst, bestMs: Math.min(...measured.map((peer) => peer.rttMs as number)) };
}

/** Pior primeiro (qualidade, depois ping), para a lista por pessoa. */
export function sortPeersByQuality<T extends PeerLink>(peers: T[]): T[] {
  return [...peers].sort((left, right) => QUALITY_RANK[linkQuality(right.rttMs, right.lossPercent)] - QUALITY_RANK[linkQuality(left.rttMs, left.lossPercent)] || (right.rttMs ?? -1) - (left.rttMs ?? -1));
}

const joinNames = (names: string[]) => names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} e ${names.at(-1)}`;

/** Diz se o ping alto é com uma pessoa só ou com todo mundo — com todo mundo, o gargalo é a ponta em comum: a sua conexão. */
export function pingSpreadMessage(peers: PeerLink[]): string | null {
  const measured = peers.filter((peer) => peer.rttMs !== null || peer.lossPercent !== null);
  const bad = measured.filter((peer) => linkQuality(peer.rttMs, peer.lossPercent) !== "good");
  if (!bad.length) return null;
  if (measured.length === 1) return `Ping alto com ${bad[0].displayName}: pode ser a sua conexão ou a da outra pessoa.`;
  if (bad.length === measured.length) return "Ping alto com todo mundo: o problema provavelmente é a sua conexão.";
  return `Ping alto só com ${joinNames(bad.map((peer) => peer.displayName))}: o problema provavelmente é do lado ${bad.length === 1 ? "dessa pessoa" : "dessas pessoas"}.`;
}

/** "6,2 Mbps" / "800 kbps". */
export function formatKbps(kbps: number): string {
  return kbps >= 1000 ? `${(kbps / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} Mbps` : `${Math.round(kbps)} kbps`;
}

/** Parte do upload que a transmissão pode usar: o resto fica para a voz e para o resto da casa. */
export const UPLOAD_USABLE_SHARE = 0.75;
/** Qualidades da transmissão, da melhor para a pior, com o upload utilizável (kbps) que cada uma pede para não travar. */
export const SCREEN_QUALITY_STEPS: readonly { label: string; minUsableKbps: number }[] = [
  { label: "1080p a 60 fps", minUsableKbps: 9000 },
  { label: "1080p a 30 fps", minUsableKbps: 4500 },
  { label: "720p a 30 fps", minUsableKbps: 2500 },
  { label: "480p a 30 fps", minUsableKbps: 1200 },
];

/** A melhor qualidade que o upload aguenta; null = upload baixo demais até para 480p. */
export function recommendScreenQuality(uploadKbps: number): string | null {
  const usable = uploadKbps * UPLOAD_USABLE_SHARE;
  return SCREEN_QUALITY_STEPS.find((step) => usable >= step.minUsableKbps)?.label ?? null;
}

/** Aviso (uma vez por transmissão) de que o upload medido não comporta a qualidade escolhida. */
export function lowUploadNotice(availableKbps: number): { title: string; description: string } {
  const fits = recommendScreenQuality(availableKbps);
  return {
    title: "Seu upload não dá conta desta qualidade de transmissão.",
    description: `A internet está aguentando cerca de ${formatKbps(availableKbps)} de envio agora. ${fits ? `Transmita em ${fits} para a imagem não travar e a voz não atrasar.` : "Pare a transmissão para a voz não atrasar."}`,
  };
}

export type ConnectionTestResult = {
  /** Ping ao servidor do Concord pela sinalização (mediana, sem carga). */
  serverRttMs: number | null;
  /** Ping ao SFU da Cloudflare (o menor do teste, ou o da sessão em uso). */
  sfuRttMs: number | null;
  /** Quanto o ping subiu com o upload cheio (pior entre SFU e servidor); null sem teste de envio. */
  bloatMs: number | null;
  /** Upload disponível estimado pelo controle de congestionamento do WebRTC (kbps). */
  uploadKbps: number | null;
  /** O teste acabou com a estimativa ainda subindo ou no teto do teste: o upload é pelo menos isto. */
  uploadAtLeast: boolean;
  /** De onde veio o upload: envio de teste ao SFU, a própria transmissão em curso, ou nada. */
  uploadSource: "sfu-test" | "transmission" | null;
  /** Por que não mediu o upload (pt-BR), quando não mediu. */
  uploadUnavailableReason: string | null;
  /** Pior rota da malha de voz. */
  route: RouteType | null;
};

export type ConnectionAdvice = { tone: LinkQuality; headline: string; tips: string[] };

export const BLOAT_FAIR_MS = 100;
export const BLOAT_POOR_MS = 250;
export const SERVER_SLOW_MS = 250;

/** Recomendação em linguagem simples a partir do resultado do teste. */
export function connectionTestAdvice(result: ConnectionTestResult): ConnectionAdvice {
  const tips: string[] = [];
  let tone: LinkQuality = "good";
  const worse = (next: LinkQuality) => { if (QUALITY_RANK[next] > QUALITY_RANK[tone]) tone = next; };
  const fits = result.uploadKbps === null ? null : recommendScreenQuality(result.uploadKbps);
  const headline = result.uploadKbps === null ? "Não deu para medir o upload agora." : fits ? `Seu upload aguenta transmitir em ${fits}.` : "Seu upload está baixo para transmitir — prefira ficar só na voz.";
  if (result.uploadKbps !== null && !fits) worse("poor");
  else if (fits && fits !== SCREEN_QUALITY_STEPS[0].label) {
    worse("fair");
    tips.push(`Use ${fits} ou menos para a transmissão não saturar a sua internet.`);
  }
  if (result.bloatMs !== null && result.bloatMs >= BLOAT_FAIR_MS) {
    worse(result.bloatMs >= BLOAT_POOR_MS ? "poor" : "fair");
    tips.push(`Seu ping sobe ${Math.round(result.bloatMs)} ms quando o upload enche: transmitir no limite vai atrasar a voz de todo mundo. Prefira uma qualidade abaixo do máximo.`);
  }
  if (result.route === "relay") { worse("fair"); tips.push("Você está via relay (TURN): o ping vai ser maior que numa conexão direta."); }
  if (result.serverRttMs !== null && result.serverRttMs > SERVER_SLOW_MS) tips.push(`O servidor do Dispeak está a ${Math.round(result.serverRttMs)} ms de você. Isso só atrasa entrar e sair da chamada — a voz vai direto entre vocês.`);
  if (result.uploadUnavailableReason) tips.push(result.uploadUnavailableReason);
  return { tone, headline, tips };
}

/** Contadores do intervalo entre duas leituras (contador que voltou = par recriado, conta desde o começo). */
export function audioCountersDelta(previous: AudioCounters | null | undefined, next: AudioCounters): { received: number; lost: number } {
  const fresh = !previous || next.received < previous.received || next.lost < previous.lost;
  return fresh ? { received: next.received, lost: next.lost } : { received: next.received - previous.received, lost: next.lost - previous.lost };
}

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((left, right) => left - right), middle = Math.floor(sorted.length / 2);
  return Math.round(sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2);
}

/** Leituras do par de candidatos durante o envio de teste (ou a transmissão em curso): o menor ping é a referência
 *  sem carga, a mediana do último terço é o ping com o upload cheio, e a mediana do último terço da estimativa é o
 *  upload. Ainda subindo no fim, ou encostada no teto do teste, a estimativa é só um piso ("pelo menos"). */
// Sem `availableOutgoingBitrate` no par (o navegador nem sempre expõe a estimativa — visto no Edge com o SFU da
// Cloudflare), o upload sai da taxa que o teste de fato enviou (`sentKbps`, bytesSent do outbound-rtp entre
// leituras): nunca passa do upload real, então vira sempre "pelo menos".
export function summarizeUploadTest(samples: { rttMs: number | null; availableKbps: number | null; sentKbps?: number | null }[], testMaxKbps: number): { idleRttMs: number | null; loadedRttMs: number | null; uploadKbps: number | null; atLeast: boolean } {
  const tail = samples.slice(Math.floor((samples.length * 2) / 3));
  const rtts = samples.map((sample) => sample.rttMs).filter((value): value is number => value !== null);
  const tailRtts = tail.map((sample) => sample.rttMs).filter((value): value is number => value !== null);
  const idleRttMs = rtts.length ? Math.min(...rtts) : null, loadedRttMs = median(tailRtts);
  const tailUpload = tail.map((sample) => sample.availableKbps).filter((value): value is number => value !== null);
  const uploadKbps = median(tailUpload);
  if (uploadKbps === null) {
    const tailSent = tail.map((sample) => sample.sentKbps ?? null).filter((value): value is number => value !== null && value > 0);
    const sentKbps = median(tailSent);
    return { idleRttMs, loadedRttMs, uploadKbps: sentKbps === null ? null : Math.round(sentKbps), atLeast: sentKbps !== null };
  }
  const rising = tailUpload.length >= 2 && (tailUpload.at(-1) as number) > tailUpload[0] * 1.1;
  return { idleRttMs, loadedRttMs, uploadKbps, atLeast: rising || uploadKbps >= testMaxKbps * 0.9 };
}

/** Bytes de vídeo enviados até agora numa leitura de getStats (soma dos outbound-rtp de vídeo). */
export function readOutboundVideoBytes(report: Iterable<RawStats>): number | null {
  let found = false, bytes = 0;
  for (const stat of report) {
    if (stat.type !== "outbound-rtp" || (stat.kind ?? stat.mediaType) !== "video") continue;
    found = true;
    bytes += num(stat.bytesSent) ?? 0;
  }
  return found ? bytes : null;
}

/** `qualityLimitationReason` do encoder, para quem transmite. */
export const QUALITY_LIMITATION_TEXT: Record<string, string> = { none: "Nenhuma", cpu: "Processador (CPU)", bandwidth: "Banda de upload", other: "Outra" };
