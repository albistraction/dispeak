// Cor de cada botão "instantâneo" do soundboard. Lógica pura (sem React) para
// ser testável — ver tests/soundboard.test.mjs. As classes ficam escritas por
// extenso para o Tailwind encontrá-las no código-fonte.

/** Paleta própria do Concord: matizes que funcionam nos dois temas (o botão é
    um objeto colorido, igual no claro e no escuro — só o entorno muda). Sem
    violeta/índigo, para nunca encostar em cor de marca de terceiros. */
export const SOUNDBOARD_TONES = [
  "from-brand-200 via-brand-500 to-brand-800 shadow-brand-900/40",
  "from-red-300 via-red-500 to-red-800 shadow-red-900/40",
  "from-amber-200 via-amber-400 to-amber-700 shadow-amber-900/40",
  "from-rose-200 via-rose-500 to-rose-800 shadow-rose-900/40",
  "from-sky-200 via-sky-500 to-sky-800 shadow-sky-900/40",
  "from-orange-200 via-orange-500 to-orange-800 shadow-orange-900/40",
  "from-pink-200 via-pink-500 to-pink-800 shadow-pink-900/40",
  "from-cyan-200 via-cyan-500 to-cyan-800 shadow-cyan-900/40",
] as const;

/** Índice estável (FNV-1a de 32 bits sobre a chave): o mesmo som tem sempre a mesma cor, em qualquer máquina. */
export function soundboardToneIndex(key: string, size: number = SOUNDBOARD_TONES.length): number {
  if (size <= 0) return 0;
  let hash = 0x811c9dc5;
  for (let index = 0; index < key.length; index++) {
    hash ^= key.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) % size;
}

export function soundboardTone(key: string): string {
  return SOUNDBOARD_TONES[soundboardToneIndex(key)];
}
