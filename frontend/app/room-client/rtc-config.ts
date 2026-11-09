// Último recurso, só até a primeira resposta do backend: o STUN de verdade vem
// de ICE_STUN_URLS junto com o TURN em /signal-ticket e /ice-servers (ADR 0002).
export const publicStunServers: RTCIceServer[] = [
  { urls: "stun:stun.cloudflare.com:3478" },
  { urls: "stun:stun.l.google.com:19302" },
];

const isStunUrl = (url: unknown): url is string => typeof url === "string" && /^stuns?:[^\s/?#@]+$/i.test(url);

/** Entradas STUN da resposta do backend (sem credencial; qualquer outra coisa é descartada — TURN passa por safeTurnServers). */
export function safeStunServers(value: unknown): RTCIceServer[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate) => {
    if (!candidate || typeof candidate !== "object") return [];
    const raw = candidate as { urls?: unknown };
    const urls = (typeof raw.urls === "string" ? [raw.urls] : Array.isArray(raw.urls) ? raw.urls : []).filter(isStunUrl);
    return urls.length ? [{ urls: urls.length === 1 ? urls[0] : urls } satisfies RTCIceServer] : [];
  });
}

/** Ordem da malha: primeiro STUN, depois TURN, depois o resto do STUN. Sem STUN do backend, o último recurso local. */
export function meshIceServers(stunServers: RTCIceServer[], turnServers: RTCIceServer[]): RTCIceServer[] {
  const stun = stunServers.length ? stunServers : publicStunServers;
  return [stun[0], ...turnServers, ...stun.slice(1)];
}

/** Só os servidores STUN de uma configuração em uso. */
export function stunServersOf(config: RTCConfiguration): RTCIceServer[] {
  return safeStunServers(config.iceServers);
}

/**
 * Servidores ICE da sessão do SFU: o mesmo STUN e o mesmo TURN da malha. Antes o SFU recebia só STUN, e quem
 * estava com UDP bloqueado (rede corporativa, Wi-Fi de hotel) nunca alcançava o PoP da Cloudflare: a tela caía
 * na ponte P2P e o upload de quem transmite se multiplicava. O TURN da Cloudflare não é cobrado quando relaya
 * para o próprio SFU dela, e a credencial é a mesma, efêmera, que o navegador já usa na malha. Com
 * `iceTransportPolicy: "all"` o ICE continua preferindo a rota direta; o relay só ganha quando é a única que passa.
 */
export function sfuIceServers(config: RTCConfiguration): RTCIceServer[] {
  const stun = safeStunServers(config.iceServers);
  return [...(stun.length ? stun.slice(0, 1) : publicStunServers.slice(0, 1)), ...safeTurnServers(config.iceServers)];
}

export const baseRtcConfig: RTCConfiguration = {
  iceServers: publicStunServers,
  iceCandidatePoolSize: 10,
  iceTransportPolicy: "all",
};

// Depois dessas tentativas de ICE restart falhas seguidas para um par, os
// candidatos diretos (host/srflx) já provaram que não atravessam essa rede
// (NAT simétrico, firewall corporativo etc.) — insistir neles só reinicia o
// ciclo de falha sem nunca estabilizar. A partir daqui o par é forçado a usar
// só o relay TURN já provisionado (iceTransportPolicy: "relay"), que é o
// fallback real, não um jeito de esconder o sintoma.
export const ICE_RELAY_FALLBACK_ATTEMPTS = 2;

const portOf = (url: string) => url.match(/^turns?:[^:?]+:(\d+)/i)?.[1] ?? null;

/**
 * Até três rotas TURN, cada uma cobrindo um tipo de rede restritiva:
 * 1. UDP 3478: a rota normal, mais barata em latência;
 * 2. UDP 443: redes que barram portas UDP "estranhas" mas deixam passar QUIC;
 * 3. TLS 443: o firewall corporativo que só libera HTTPS. É a rota que mais importa e a que a versão anterior
 *    perdia: a Cloudflare lista `turns:…:5349` antes de `turns:…:443`, e pegar o primeiro `turns:` dava a 5349,
 *    que esse mesmo firewall bloqueia.
 * Sem uma delas na resposta, cai para a melhor equivalente (outro TLS, TCP 80, outro TCP). Mais de três URLs
 * só alongaria a coleta de candidatos (cada uma é uma alocação) sem cobrir rede nova.
 */
export function pickTurnUrls(available: string[]): string[] {
  const udp = available.filter((url) => /^turn:/i.test(url) && /transport=udp/i.test(url));
  const tls = available.filter((url) => /^turns:/i.test(url));
  const tcp = available.filter((url) => /^turn:/i.test(url) && /transport=tcp/i.test(url));
  const udpMain = udp.find((url) => portOf(url) !== "443") ?? udp[0];
  const udp443 = udp.find((url) => portOf(url) === "443");
  const secure = tls.find((url) => portOf(url) === "443") ?? tcp.find((url) => portOf(url) === "443") ?? tls[0] ?? tcp.find((url) => portOf(url) === "80") ?? tcp[0];
  return [udpMain, udp443, secure].filter((url, index, items): url is string => Boolean(url) && items.indexOf(url) === index);
}

export function safeTurnServers(value: unknown): RTCIceServer[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate) => {
    if (!candidate || typeof candidate !== "object") return [];
    const raw = candidate as { urls?: unknown; username?: unknown; credential?: unknown };
    const candidateUrls = typeof raw.urls === "string" ? [raw.urls] : Array.isArray(raw.urls) ? raw.urls : [];
    const available = candidateUrls.filter((url): url is string => typeof url === "string" && /^turns?:turn\.cloudflare\.com:/i.test(url));
    if (!available.length || typeof raw.username !== "string" || typeof raw.credential !== "string") return [];
    const urls = pickTurnUrls(available);
    if (!urls.length) return [];
    return [{
      urls,
      username: raw.username,
      credential: raw.credential,
    } satisfies RTCIceServer];
  });
}
