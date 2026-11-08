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
