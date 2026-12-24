/* Preferências do aplicativo (Configurações → Aparência, Acessibilidade, Mensagens e mídia, Notificações, Atalhos,
   Privacidade, Avançado), todas locais ao navegador: um único JSON em localStorage["dispeak-app-preferences"],
   normalizado campo a campo (valor inválido ou ausente cai no padrão, campo desconhecido é descartado). O tema
   continua na chave própria "dispeak-theme" (FE-06; ausente = segue o sistema). Sem import de valor: roda direto no
   node --test e é lido também por ui-sounds.ts. Quem renderiza assina por useAppPreferences (use-app-preferences.ts). */
import type { UiSound } from "../ui-sounds";
import type { Theme } from "./local-preferences";

type StorageLike = Pick<Storage, "getItem">;
type WritableStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export const APP_PREFERENCES_KEY = "dispeak-app-preferences";
/** Evento da mesma aba (o `storage` só chega às outras abas). */
export const APP_PREFERENCES_EVENT = "dispeak-app-preferences-change";

export type ThemeChoice = Theme | "system";
export type MessageDisplay = "cozy" | "compact";
export type StickerAnimation = "always" | "hover" | "never";
/** Grupos antigos (até 2026-11-12) de "Sons do aplicativo": só lidos para migrar a escolha salva para os sons individuais. */
export type UiSoundGroup = "voice" | "stream" | "mute" | "message" | "call" | "bug";
/** Cada som tem o próprio interruptor (como na aba de notificações do Fluxer); os três do inseto ficam num só. */
export type UiSoundToggle = Exclude<UiSound, "bug-scurry" | "bug-squash" | "bug-unsquash"> | "bug";

export type AppPreferences = {
  chatFontSize: number;
  messageDisplay: MessageDisplay;
  messageGroupSpacing: number;
  reduceMotion: boolean;
  gifAutoplay: boolean;
  stickerAnimation: StickerAnimation;
  underlineLinks: boolean;
  showEmbeds: boolean;
  showInlineMedia: boolean;
  showReactions: boolean;
  convertEmoticons: boolean;
  showTypingIndicator: boolean;
  sendTypingIndicator: boolean;
  use24HourClock: boolean;
  desktopNotifications: boolean;
  notificationPreview: boolean;
  uiSoundVolume: number;
  uiSounds: Record<UiSoundToggle, boolean>;
  keyboardShortcuts: boolean;
  developerMode: boolean;
};

export const CHAT_FONT_SIZES = [12, 14, 15, 16, 18, 20] as const;
export const MESSAGE_GROUP_SPACINGS = [0, 4, 8, 17, 24] as const;
/** Ordem e seções da lista em Configurações → Notificações. */
export const UI_SOUND_SECTIONS: { title: string; toggles: UiSoundToggle[] }[] = [
  { title: "Mensagens", toggles: ["message", "message-direct", "mention"] },
  { title: "Voz", toggles: ["voice-enter", "voice-leave", "user-join", "user-leave", "mic-mute", "mic-unmute", "audio-mute", "audio-unmute"] },
  { title: "Transmissões", toggles: ["stream-start", "stream-stop", "viewer-join", "viewer-leave"] },
  { title: "Chamadas", toggles: ["call-ring", "call-outgoing", "call-connected", "call-disconnected"] },
  { title: "Outros", toggles: ["bug"] },
];
export const UI_SOUND_TOGGLES: UiSoundToggle[] = UI_SOUND_SECTIONS.flatMap((section) => section.toggles);
/** Grupo antigo de cada interruptor: quem tinha desligado "Ligações" continua sem os sons de ligação. */
const LEGACY_GROUP_OF: Record<UiSoundToggle, UiSoundGroup> = {
  "message": "message", "message-direct": "message", "mention": "message",
  "voice-enter": "voice", "voice-leave": "voice", "user-join": "voice", "user-leave": "voice",
  "mic-mute": "mute", "mic-unmute": "mute", "audio-mute": "mute", "audio-unmute": "mute",
  "stream-start": "stream", "stream-stop": "stream", "viewer-join": "stream", "viewer-leave": "stream",
  "call-ring": "call", "call-outgoing": "call", "call-connected": "call", "call-disconnected": "call",
  "bug": "bug",
};

export const DEFAULT_APP_PREFERENCES: AppPreferences = {
  chatFontSize: 16,
  messageDisplay: "cozy",
  messageGroupSpacing: 17,
  reduceMotion: false,
  gifAutoplay: true,
  stickerAnimation: "always",
  underlineLinks: true,
  showEmbeds: true,
  showInlineMedia: true,
  showReactions: true,
  convertEmoticons: false,
  showTypingIndicator: true,
  sendTypingIndicator: true,
  use24HourClock: true,
  desktopNotifications: false,
  notificationPreview: true,
  uiSoundVolume: 100,
  uiSounds: Object.fromEntries(UI_SOUND_TOGGLES.map((toggle) => [toggle, true])) as Record<UiSoundToggle, boolean>,
  keyboardShortcuts: true,
  developerMode: false,
};

/** Qual interruptor de "Sons do aplicativo" liga cada som. */
export function uiSoundToggleOf(sound: UiSound): UiSoundToggle {
  return sound === "bug-scurry" || sound === "bug-squash" || sound === "bug-unsquash" ? "bug" : sound;
}

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const pickBoolean = (value: unknown, fallback: boolean) => typeof value === "boolean" ? value : fallback;
const pickOption = <T extends string | number>(value: unknown, options: readonly T[], fallback: T) => options.includes(value as T) ? value as T : fallback;

/** Normaliza o JSON salvo (ou qualquer valor) para preferências completas e válidas. */
export function normalizeAppPreferences(raw: unknown): AppPreferences {
  const source = isRecord(raw) ? raw : {};
  const defaults = DEFAULT_APP_PREFERENCES;
  const sounds = isRecord(source.uiSounds) ? source.uiSounds : {};
  const volume = Number(source.uiSoundVolume);
  return {
    chatFontSize: pickOption(source.chatFontSize, CHAT_FONT_SIZES, defaults.chatFontSize),
    messageDisplay: pickOption(source.messageDisplay, ["cozy", "compact"] as const, defaults.messageDisplay),
    messageGroupSpacing: pickOption(source.messageGroupSpacing, MESSAGE_GROUP_SPACINGS, defaults.messageGroupSpacing),
    reduceMotion: pickBoolean(source.reduceMotion, defaults.reduceMotion),
    gifAutoplay: pickBoolean(source.gifAutoplay, defaults.gifAutoplay),
    stickerAnimation: pickOption(source.stickerAnimation, ["always", "hover", "never"] as const, defaults.stickerAnimation),
    underlineLinks: pickBoolean(source.underlineLinks, defaults.underlineLinks),
    showEmbeds: pickBoolean(source.showEmbeds, defaults.showEmbeds),
    showInlineMedia: pickBoolean(source.showInlineMedia, defaults.showInlineMedia),
    showReactions: pickBoolean(source.showReactions, defaults.showReactions),
    convertEmoticons: pickBoolean(source.convertEmoticons, defaults.convertEmoticons),
    showTypingIndicator: pickBoolean(source.showTypingIndicator, defaults.showTypingIndicator),
    sendTypingIndicator: pickBoolean(source.sendTypingIndicator, defaults.sendTypingIndicator),
    use24HourClock: pickBoolean(source.use24HourClock, defaults.use24HourClock),
    desktopNotifications: pickBoolean(source.desktopNotifications, defaults.desktopNotifications),
    notificationPreview: pickBoolean(source.notificationPreview, defaults.notificationPreview),
    uiSoundVolume: Number.isFinite(volume) && source.uiSoundVolume !== null && source.uiSoundVolume !== "" ? Math.round(Math.min(100, Math.max(0, volume))) : defaults.uiSoundVolume,
    // interruptor individual salvo > grupo antigo salvo (migração) > padrão
    uiSounds: Object.fromEntries(UI_SOUND_TOGGLES.map((toggle) => [toggle, pickBoolean(sounds[toggle], pickBoolean(sounds[LEGACY_GROUP_OF[toggle]], defaults.uiSounds[toggle]))])) as Record<UiSoundToggle, boolean>,
    keyboardShortcuts: pickBoolean(source.keyboardShortcuts, defaults.keyboardShortcuts),
    developerMode: pickBoolean(source.developerMode, defaults.developerMode),
  };
}

export function parseAppPreferences(saved: string | null): AppPreferences {
  if (!saved) return DEFAULT_APP_PREFERENCES;
  try { return normalizeAppPreferences(JSON.parse(saved)); } catch { return DEFAULT_APP_PREFERENCES; /* JSON corrompido: vale o padrão */ }
}

function browserStorage(): WritableStorage | null {
  try { return typeof window !== "undefined" ? window.localStorage : null; } catch { return null; /* armazenamento bloqueado pelo navegador: vale o padrão */ }
}
function readRaw(storage: StorageLike | null): string | null {
  try { return storage?.getItem(APP_PREFERENCES_KEY) ?? null; } catch { return null; /* idem */ }
}

/* cache pelo texto salvo: useSyncExternalStore exige o mesmo objeto enquanto nada mudou, e ui-sounds lê a cada som */
let cachedRaw: string | null | undefined;
let cachedValue = DEFAULT_APP_PREFERENCES;
export function readAppPreferences(storage: StorageLike | null = browserStorage()): AppPreferences {
  const raw = readRaw(storage);
  if (raw !== cachedRaw) { cachedRaw = raw; cachedValue = parseAppPreferences(raw); }
  return cachedValue;
}

/** Aplica um patch, grava e avisa a própria aba. Devolve as preferências resultantes. */
export function updateAppPreferences(patch: Partial<AppPreferences>, storage: WritableStorage | null = browserStorage()): AppPreferences {
  const next = normalizeAppPreferences({ ...readAppPreferences(storage), ...patch });
  try { storage?.setItem(APP_PREFERENCES_KEY, JSON.stringify(next)); } catch { /* armazenamento cheio ou bloqueado: a escolha vale só nesta sessão */ cachedRaw = JSON.stringify(next); cachedValue = next; }
  if (typeof window !== "undefined") window.dispatchEvent(new Event(APP_PREFERENCES_EVENT));
  return next;
}

export function resetAppPreferences(storage: WritableStorage | null = browserStorage()) {
  try { storage?.removeItem(APP_PREFERENCES_KEY); } catch { /* idem */ }
  cachedRaw = undefined;
  if (typeof window !== "undefined") window.dispatchEvent(new Event(APP_PREFERENCES_EVENT));
}

export function subscribeAppPreferences(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const onStorage = (event: StorageEvent) => { if (event.key === null || event.key === APP_PREFERENCES_KEY) onChange(); };
  window.addEventListener("storage", onStorage);
  window.addEventListener(APP_PREFERENCES_EVENT, onChange);
  return () => { window.removeEventListener("storage", onStorage); window.removeEventListener(APP_PREFERENCES_EVENT, onChange); };
}

/** Volume final de um som da interface (0 quando o interruptor dele está desligado). */
export function uiSoundGain(sound: UiSound, preferences: AppPreferences): number {
  return preferences.uiSounds[uiSoundToggleOf(sound)] ? preferences.uiSoundVolume / 100 : 0;
}

/* Emoticons de texto viram emoji ao enviar. Só trocam palavras inteiras (separadas por espaço), então "http://",
   "12:30" e "a:b" ficam como estão. */
const EMOTICONS: Record<string, string> = {
  ":)": "🙂", ":-)": "🙂", "(:": "🙂", ":D": "😄", ":-D": "😄", "xD": "😆", "XD": "😆", ";)": "😉", ";-)": "😉",
  ":(": "🙁", ":-(": "🙁", ":'(": "😢", ":P": "😛", ":p": "😛", ":-P": "😛", ":O": "😮", ":o": "😮", ":|": "😐",
  ":/": "😕", ":-/": "😕", "B)": "😎", "<3": "❤️", "</3": "💔", ":*": "😘", ">:(": "😠",
};
export function convertEmoticons(text: string): string {
  return text.split(/(\s+)/).map((part) => Object.hasOwn(EMOTICONS, part) ? EMOTICONS[part] : part).join("");
}

/** Hora curta das mensagens, em 24 h (padrão do pt-BR) ou 12 h. */
export function formatClockTime(value: string | Date, use24Hour: boolean): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", hour12: !use24Hour });
}

/** Quando a notificação chegou: a hora se foi hoje, senão o dia e o mês. */
export function formatNotificationTime(value: string, use24Hour: boolean, now = new Date()): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toDateString() === now.toDateString() ? formatClockTime(date, use24Hour) : date.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

/* Atalhos globais (Configurações → Atalhos de teclado). Ctrl+Alt em vez de Ctrl+Shift: Ctrl+Shift+M é do próprio
   navegador (troca de perfil) e não chega à página. Comparação por `code` (posição da tecla), igual em qualquer layout. */
export type ShortcutId = "toggle-mic" | "toggle-output" | "open-settings";
export type ShortcutEvent = { code: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean; repeat?: boolean };
export const KEYBOARD_SHORTCUTS: { id: ShortcutId; keys: string[]; label: string; code: string; alt: boolean }[] = [
  { id: "toggle-mic", keys: ["Ctrl", "Alt", "M"], label: "Ligar ou desligar o microfone", code: "KeyM", alt: true },
  { id: "toggle-output", keys: ["Ctrl", "Alt", "D"], label: "Ligar ou desligar o som (ensurdecer)", code: "KeyD", alt: true },
  { id: "open-settings", keys: ["Ctrl", ","], label: "Abrir as configurações", code: "Comma", alt: false },
];
/** Atalhos fixos que já existiam no app (não desligam com a preferência). */
export const BUILT_IN_SHORTCUTS: { keys: string[]; label: string }[] = [
  { keys: ["Esc"], label: "Fechar a janela, menu ou camada aberta" },
  { keys: ["Esc"], label: "Voltar da transmissão ampliada para a grade da chamada" },
  { keys: ["Enter"], label: "Enviar a mensagem" },
  { keys: ["Esc"], label: "Cancelar a edição de uma mensagem" },
];
export function matchShortcut(event: ShortcutEvent): ShortcutId | null {
  if (event.repeat || !event.ctrlKey || event.metaKey || event.shiftKey) return null;
  return KEYBOARD_SHORTCUTS.find((shortcut) => shortcut.code === event.code && shortcut.alt === event.altKey)?.id ?? null;
}
