/**
 * A partir desta versão o app desktop instala atualização sozinho (tela de início
 * ao abrir); a faixa de "baixar o instalador" só vale para as anteriores.
 */
export const SELF_UPDATING_DESKTOP_VERSION = "1.0.3";

export function needsManualDesktopUpdate(installed: string): boolean {
  return isNewerVersion(SELF_UPDATING_DESKTOP_VERSION, installed);
}

/** "1.2.3" > "1.2.10"? Comparação numérica por parte; texto inválido nunca é "mais novo". */
export function isNewerVersion(candidate: string, installed: string): boolean {
  const parse = (value: string) => value.split(/[-+]/)[0].split(".").map((part) => (/^\d+$/.test(part) ? Number(part) : Number.NaN));
  const next = parse(candidate), current = parse(installed);
  if ([...next, ...current].some((part) => !Number.isInteger(part) || part < 0)) return false;
  for (let index = 0; index < Math.max(next.length, current.length); index++) {
    const difference = (next[index] ?? 0) - (current[index] ?? 0);
    if (difference !== 0) return difference > 0;
  }
  return false;
}

export type DesktopPlatform = "windows" | "linux";
export type DesktopDownload = { platform: DesktopPlatform; url: string };
/** Opções do modal "Baixar o Dispeak": a do sistema detectado vem primeiro e é a recomendada. */
export type DesktopDownloadChoice = { recommended: DesktopPlatform; options: DesktopDownload[] };

/**
 * Sistema de quem abriu o site, para o botão "Baixar o app": só Windows e Linux têm
 * app. Android e ChromeOS também se dizem Linux e ficam de fora, como Mac e iPhone.
 * `platform` é `navigator.userAgentData.platform` (ou `navigator.platform`).
 */
export function detectDesktopPlatform(platform: string, userAgent: string): DesktopPlatform | null {
  const text = `${platform} ${userAgent}`;
  if (/android|cros|chrome os|iphone|ipad/i.test(text)) return null;
  if (/^win/i.test(platform.trim()) || /windows/i.test(userAgent)) return "windows";
  if (/linux/i.test(text)) return "linux";
  return null;
}

/** Links https do manifesto, o do sistema detectado primeiro. Sem link para o sistema detectado, sem botão. */
export function desktopDownloadOptions(manifest: { downloadUrl?: string; linuxDownloadUrl?: string | null }, platform: DesktopPlatform | null): DesktopDownloadChoice | null {
  const all: DesktopDownload[] = [];
  if (manifest.downloadUrl?.startsWith("https://")) all.push({ platform: "windows", url: manifest.downloadUrl });
  if (manifest.linuxDownloadUrl?.startsWith("https://")) all.push({ platform: "linux", url: manifest.linuxDownloadUrl });
  if (!platform || !all.some((option) => option.platform === platform)) return null;
  return { recommended: platform, options: [...all.filter((o) => o.platform === platform), ...all.filter((o) => o.platform !== platform)] };
}
