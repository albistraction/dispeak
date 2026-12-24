/* Janela separada de uma transmissão ("Abrir em outra janela"): a página abre um about:blank do mesmo
   documento e desenha o player nele por portal, com o MESMO MediaStream (srcObject) — nenhum caminho novo
   de rede ou mídia. O nome da janela começa com POPOUT_NAME_PREFIX: o Dispeak Desktop só hospeda dentro do
   app as janelas com esse prefixo e URL about:blank (WebViewHost/PopoutWindowPolicy.cs); o resto vai para
   o navegador padrão. */

export const POPOUT_NAME_PREFIX = "dispeak-popout-";
export const POPOUT_CLOSED_POLL_MS = 500;
export const POPOUT_MAX_WIDTH = 1280;
export const POPOUT_MIN_WIDTH = 480;
export const POPOUT_CASCADE_STEP = 48;

export type PopoutScreen = { availWidth: number; availHeight: number; availLeft?: number; availTop?: number };
export type PopoutSourceInfo = { kind: "screen" | "camera" | "sync"; hasStream: boolean };

/** Nome estável por fonte (abrir de novo foca a mesma janela); só [A-Za-z0-9_-], como o desktop confere. */
export function popoutWindowName(sourceId: string) { return `${POPOUT_NAME_PREFIX}${sourceId.replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 96)}`; }

/** Só fonte com MediaStream vai para outra janela: tela ou webcam. A sessão sincronizada toca num <video>/iframe próprio. */
export const popoutEligible = (source: PopoutSourceInfo | null | undefined) => Boolean(source && source.hasStream && source.kind !== "sync");

/** Primeiro lugar livre da cascata (0 = centro): fechar uma do meio libera o lugar dela. */
export function nextPopoutSlot(usedSlots: Iterable<number>) { const used = new Set(usedSlots); let slot = 0; while (used.has(slot)) slot += 1; return slot; }

/** 60% da área útil do monitor da janela principal, em 16:9, centralizada nele. Com outra já aberta (`slot` > 0) desce em
 *  diagonal: no mesmo lugar, a segunda cobria a primeira por inteiro e parecia que só uma tinha aberto. */
export function popoutFeatures(screen: PopoutScreen, slot = 0) {
  const availWidth = Math.max(320, screen.availWidth || 0), availHeight = Math.max(240, screen.availHeight || 0);
  const width = Math.round(Math.min(POPOUT_MAX_WIDTH, Math.max(POPOUT_MIN_WIDTH, availWidth * 0.6), availWidth));
  const height = Math.round(Math.min(width * 9 / 16, availHeight));
  const left = Math.round((screen.availLeft ?? 0) + (availWidth - width) / 2);
  const top = Math.round((screen.availTop ?? 0) + (availHeight - height) / 2);
  const places = Math.floor(Math.min(availWidth - width, availHeight - height) / 2 / POPOUT_CASCADE_STEP) + 1;
  const shift = (slot % places) * POPOUT_CASCADE_STEP;
  return `popup=yes,width=${width},height=${height},left=${left + shift},top=${top + shift}`;
}

export const popoutDocumentTitle = (label: string) => `${label.trim() || "Transmissão"} — Dispeak`;

/** Janelas que precisam fechar: a fonte terminou (ou deixou de ser assistida) ou a pessoa saiu da chamada. */
export function popoutsToClose(openIds: readonly string[], availableIds: ReadonlySet<string>, connected: boolean) { return openIds.filter((id) => !connected || !availableIds.has(id)); }

/** Fechar o palco ou o miniplayer para de assistir as telas dele, nunca as que estão abertas em outra janela: essas
 *  seguem até a própria janela fechar (ou "Parar de assistir" nela). */
export function screensToStopWatching(watchedIds: readonly string[], poppedOutIds: ReadonlySet<string>) { return watchedIds.filter((id) => !poppedOutIds.has(id)); }

/** O que vai para o miniplayer ao sair da sala de voz: a fonte ampliada ou, na grade, a primeira tela assistida —
 *  nunca uma que já está em outra janela (seria um segundo player da mesma fonte). "" = nada (o palco só fecha). */
export function miniplayerSourceFor(state: { selected: string; syncAvailable: boolean; liveSourceIds: ReadonlySet<string>; gridOpen: boolean; remoteScreenIds: readonly string[]; poppedOutIds: ReadonlySet<string> }) {
  if (state.selected === "sync") return state.syncAvailable ? "sync" : "";
  if (state.selected && state.liveSourceIds.has(state.selected)) return state.poppedOutIds.has(state.selected) ? "" : state.selected;
  return state.gridOpen ? state.remoteScreenIds.find((id) => !state.poppedOutIds.has(id)) ?? "" : "";
}

/** Plano B quando a janela separada não abre no app desktop: o <video> que já toca esta transmissão vai para o
 *  Picture-in-Picture. Só um vídeo com o mesmo MediaStream e com quadro (readyState ≥ 1) serve. */
export function popoutPictureInPictureTarget<T extends { srcObject: unknown; readyState: number; requestPictureInPicture?: unknown }>(videos: Iterable<T>, stream: unknown): T | null {
  if (!stream) return null;
  for (const video of videos) if (video.srcObject === stream && video.readyState >= 1 && typeof video.requestPictureInPicture === "function") return video;
  return null;
}
