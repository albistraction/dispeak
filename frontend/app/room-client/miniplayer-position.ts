/* Miniplayer flutuante (assistindo uma transmissão fora da sala de voz): arrastável, sempre inteiro dentro da janela
   e, ao soltar, encaixado no canto mais próximo. As margens de cima e de baixo deixam livres o cabeçalho de 49 e o
   composer do chat; o canto escolhido fica lembrado. */

export type MiniplayerCorner = "top-left" | "top-right" | "bottom-left" | "bottom-right";
export type Point = { x: number; y: number };
export type Size = { width: number; height: number };
export type Insets = { top: number; right: number; bottom: number; left: number };

export const MINIPLAYER_CORNER_KEY = "dispeak-miniplayer-corner";
export const MINIPLAYER_DEFAULT_CORNER: MiniplayerCorner = "bottom-right";
export const MINIPLAYER_EDGE = 8;
export const MINIPLAYER_INSETS: Insets = { top: 64, right: 16, bottom: 96, left: 16 };
const CORNERS: readonly MiniplayerCorner[] = ["top-left", "top-right", "bottom-left", "bottom-right"];

export function parseMiniplayerCorner(raw: string | null): MiniplayerCorner { return CORNERS.includes(raw as MiniplayerCorner) ? raw as MiniplayerCorner : MINIPLAYER_DEFAULT_CORNER; }

/** 16:9, ~22% da largura da janela, entre 240 e 400 de largura; nunca mais largo que a janela menos as bordas. */
export function miniplayerSize(viewport: Size): Size {
  const width = Math.round(Math.max(160, Math.min(400, Math.max(240, viewport.width * 0.22), viewport.width - MINIPLAYER_EDGE * 2)));
  return { width, height: Math.round(width * 9 / 16) };
}

/** Prende a posição (canto superior esquerdo) para o miniplayer inteiro caber na janela, com `edge` de folga. */
export function clampMiniplayer(position: Point, size: Size, viewport: Size, edge = MINIPLAYER_EDGE): Point {
  const maxX = Math.max(edge, viewport.width - size.width - edge);
  const maxY = Math.max(edge, viewport.height - size.height - edge);
  return { x: Math.round(Math.min(maxX, Math.max(edge, position.x))), y: Math.round(Math.min(maxY, Math.max(edge, position.y))) };
}

export function cornerPosition(corner: MiniplayerCorner, size: Size, viewport: Size, insets: Insets = MINIPLAYER_INSETS): Point {
  const x = corner.endsWith("left") ? insets.left : viewport.width - size.width - insets.right;
  const y = corner.startsWith("top") ? insets.top : viewport.height - size.height - insets.bottom;
  return clampMiniplayer({ x, y }, size, viewport);
}

/** Canto mais próximo do centro do miniplayer ao soltar o arraste. */
export function nearestCorner(position: Point, size: Size, viewport: Size): MiniplayerCorner {
  const centerX = position.x + size.width / 2, centerY = position.y + size.height / 2;
  return `${centerY < viewport.height / 2 ? "top" : "bottom"}-${centerX < viewport.width / 2 ? "left" : "right"}` as MiniplayerCorner;
}

/** Arraste por teclado: as setas levam o miniplayer ao canto vizinho naquela direção (nada acontece na borda). */
export function cornerFromKey(corner: MiniplayerCorner, key: string): MiniplayerCorner | null {
  const [vertical, horizontal] = corner.split("-") as ["top" | "bottom", "left" | "right"];
  if (key === "ArrowUp" && vertical === "bottom") return `top-${horizontal}`;
  if (key === "ArrowDown" && vertical === "top") return `bottom-${horizontal}`;
  if (key === "ArrowLeft" && horizontal === "right") return `${vertical}-left`;
  if (key === "ArrowRight" && horizontal === "left") return `${vertical}-right`;
  return null;
}

/** Um clique não é arraste: só conta depois de mover mais que `threshold` px. */
export const isDrag = (start: Point, current: Point, threshold = 4) => Math.hypot(current.x - start.x, current.y - start.y) > threshold;
