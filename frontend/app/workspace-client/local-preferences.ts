/* Leitura das preferências locais (localStorage) usadas como valor INICIAL de estado. Antes cada uma era lida num
   efeito de montagem seguido de setState (um render a mais e o aviso react-hooks/set-state-in-effect); agora entram
   no useState(() => …). O WorkspaceClient só monta no navegador, depois da checagem de sessão, então não há
   hidratação para divergir; sem `window` (SSR/teste) cada leitor devolve o padrão. As chaves não mudam (FE-06).
   Sem import de valor (só tipos) para rodar direto no node --test; a leitura das configurações de voz, que precisa de
   normalizeVoiceSettings, fica no próprio workspace-client.tsx. */
type StorageLike = Pick<Storage, "getItem">;
export type Theme = "light" | "dark";

export const THEME_KEY = "dispeak-theme";
export const SIDEBAR_COLLAPSED_KEY = "dispeak-sidebar-collapsed";
export const JOIN_MIC_MUTED_KEY = "dispeak-join-mic-muted";
export const JOIN_OUTPUT_MUTED_KEY = "dispeak-join-output-muted";
export const MICROPHONE_DEVICE_KEY = "dispeak-microphone-device";
export const MASTER_VOLUME_KEY = "dispeak-master-volume";
export const MEMBER_VOLUMES_KEY = "dispeak-member-volumes";
export const MIC_GAIN_KEY = "dispeak-mic-gain";

function browserStorage(): StorageLike | null {
  try { return typeof window !== "undefined" ? window.localStorage : null; } catch { return null; /* armazenamento bloqueado pelo navegador: vale o padrão */ }
}
function read(storage: StorageLike | null, key: string): string | null {
  try { return storage?.getItem(key) ?? null; } catch { return null; /* idem */ }
}
export const prefersDarkScheme = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-color-scheme: dark)").matches;

/** Tema salvo; sem escolha salva, segue o esquema de cor do sistema. */
export function resolveTheme(saved: string | null, prefersDark: boolean): Theme {
  return saved === "dark" || saved === "light" ? saved : prefersDark ? "dark" : "light";
}
export const readTheme = (storage = browserStorage(), prefersDark = prefersDarkScheme()) => resolveTheme(read(storage, THEME_KEY), prefersDark);
/** Escolha de tema das configurações: "system" quando não há tema salvo (a chave ausente já segue o sistema). */
export function readThemeChoice(storage = browserStorage()): Theme | "system" {
  const saved = read(storage, THEME_KEY);
  return saved === "dark" || saved === "light" ? saved : "system";
}
/** Tela de login: sem escolha salva, abre escura (independe do sistema); uma escolha salva continua valendo. */
export const readLoginTheme = (storage = browserStorage()) => resolveTheme(read(storage, THEME_KEY), true);

export const readSidebarCollapsed = (storage = browserStorage()) => read(storage, SIDEBAR_COLLAPSED_KEY) === "1";

/** Largura salva da lista de canais, presa ao intervalo; sem valor salvo (ou 0/inválido), o padrão. */
export function readChannelListWidth(key: string, min: number, max: number, fallback: number, storage = browserStorage()): number {
  const saved = Number(read(storage, key));
  return saved ? Math.min(max, Math.max(min, saved)) : fallback;
}

/** Entrar com som mudo implica entrar com microfone mudo (mesma regra do toggle de entrada). */
export function readJoinMuted(storage = browserStorage()): { micMuted: boolean; outputMuted: boolean } {
  const outputMuted = read(storage, JOIN_OUTPUT_MUTED_KEY) === "1";
  return { outputMuted, micMuted: outputMuted || read(storage, JOIN_MIC_MUTED_KEY) === "1" };
}

export const readMicrophoneDevice = (storage = browserStorage()) => read(storage, MICROPHONE_DEVICE_KEY) ?? "";

export function readMasterVolume(storage = browserStorage()): number {
  const saved = Number(read(storage, MASTER_VOLUME_KEY) ?? Number.NaN);
  return Number.isFinite(saved) && saved > 0 ? Math.min(1, saved) : 1;
}

export function readMemberVolumes(storage = browserStorage()): Record<string, number> {
  try {
    const saved: unknown = JSON.parse(read(storage, MEMBER_VOLUMES_KEY) ?? "{}");
    return saved && typeof saved === "object" && !Array.isArray(saved) ? saved as Record<string, number> : {};
  } catch { return {}; /* JSON corrompido: mantém o padrão vazio */ }
}

export function readMicGain(storage = browserStorage()): number {
  const saved = Number(read(storage, MIC_GAIN_KEY) ?? Number.NaN);
  return Number.isFinite(saved) && saved >= 0 ? Math.min(2, saved) : 1;
}

/** Assinatura para useSyncExternalStore: tema salvo em outra aba ou mudança do esquema de cor do sistema. */
export function subscribeTheme(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const onStorage = (event: StorageEvent) => { if (event.key === null || event.key === THEME_KEY) onChange(); };
  const media = typeof window.matchMedia === "function" ? window.matchMedia("(prefers-color-scheme: dark)") : null;
  window.addEventListener("storage", onStorage);
  media?.addEventListener("change", onChange);
  return () => { window.removeEventListener("storage", onStorage); media?.removeEventListener("change", onChange); };
}
