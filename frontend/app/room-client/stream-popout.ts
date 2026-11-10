/* Janela separada de uma transmissão ("Abrir em outra janela"): a página abre um about:blank do mesmo
   documento e desenha o player nele por portal, com o MESMO MediaStream (srcObject) — nenhum caminho novo
   de rede ou mídia. O nome da janela começa com POPOUT_NAME_PREFIX: o Dispeak Desktop só hospeda dentro do
   app as janelas com esse prefixo e URL about:blank (WebViewHost/PopoutWindowPolicy.cs); o resto vai para
   o navegador padrão. */

export const POPOUT_NAME_PREFIX = "dispeak-popout-";
export const POPOUT_CLOSED_POLL_MS = 500;
export const POPOUT_MAX_WIDTH = 1280;
export const POPOUT_MIN_WIDTH = 480;

export type PopoutScreen = { availWidth: number; availHeight: number; availLeft?: number; availTop?: number };
export type PopoutSourceInfo = { kind: "screen" | "camera" | "sync"; hasStream: boolean };

/** Nome estável por fonte (abrir de novo foca a mesma janela); só [A-Za-z0-9_-], como o desktop confere. */
export function popoutWindowName(sourceId: string) { return `${POPOUT_NAME_PREFIX}${sourceId.replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 96)}`; }

/** Só fonte com MediaStream vai para outra janela: tela ou webcam. A sessão sincronizada toca num <video>/iframe próprio. */
export const popoutEligible = (source: PopoutSourceInfo | null | undefined) => Boolean(source && source.hasStream && source.kind !== "sync");

/** 60% da área útil do monitor da janela principal, em 16:9, centralizada nele. */
export function popoutFeatures(screen: PopoutScreen) {
  const availWidth = Math.max(320, screen.availWidth || 0), availHeight = Math.max(240, screen.availHeight || 0);
  const width = Math.round(Math.min(POPOUT_MAX_WIDTH, Math.max(POPOUT_MIN_WIDTH, availWidth * 0.6), availWidth));
  const height = Math.round(Math.min(width * 9 / 16, availHeight));
  const left = Math.round((screen.availLeft ?? 0) + (availWidth - width) / 2);
  const top = Math.round((screen.availTop ?? 0) + (availHeight - height) / 2);
  return `popup=yes,width=${width},height=${height},left=${left},top=${top}`;
}

export const popoutDocumentTitle = (label: string) => `${label.trim() || "Transmissão"} — Dispeak`;

/** Janelas que precisam fechar: a fonte terminou (ou deixou de ser assistida) ou a pessoa saiu da chamada. */
export function popoutsToClose(openIds: readonly string[], availableIds: ReadonlySet<string>, connected: boolean) { return openIds.filter((id) => !connected || !availableIds.has(id)); }
