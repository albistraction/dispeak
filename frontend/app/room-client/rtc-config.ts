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

/** Só os servidores STUN de uma configuração em uso (o SFU usa o mesmo STUN da malha, nunca o TURN dela). */
export function stunServersOf(config: RTCConfiguration): RTCIceServer[] {
  return safeStunServers(config.iceServers);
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

export function safeTurnServers(value: unknown): RTCIceServer[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate) => {
    if (!candidate || typeof candidate !== "object") return [];
    const raw = candidate as { urls?: unknown; username?: unknown; credential?: unknown };
    const candidateUrls = typeof raw.urls === "string" ? [raw.urls] : Array.isArray(raw.urls) ? raw.urls : [];
    const available = candidateUrls.filter((url): url is string => typeof url === "string" && /^turns?:turn\.cloudflare\.com:/i.test(url));
    if (!available.length || typeof raw.username !== "string" || typeof raw.credential !== "string") return [];
    const udp = available.find((url) => /^turn:/i.test(url) && /transport=udp/i.test(url));
    const secureTcp = available.find((url) => /^turns:/i.test(url));
    const plainTcp = available.find((url) => /^turn:/i.test(url) && /transport=tcp/i.test(url));
    const urls = [udp, secureTcp ?? plainTcp].filter((url, index, items): url is string => Boolean(url) && items.indexOf(url) === index);
    if (!urls.length) return [];
    return [{
      urls,
      username: raw.username,
      credential: raw.credential,
    } satisfies RTCIceServer];
  });
}
