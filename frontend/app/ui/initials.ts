/** Iniciais de pessoa ou servidor sem foto: primeira letra das duas primeiras palavras; nome de uma palavra só, as duas primeiras letras. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? words.slice(0, 2).map((word) => [...word][0]).join("") : [...(words[0] ?? "")].slice(0, 2).join("");
  return letters.toLocaleUpperCase("pt-BR") || "?";
}
