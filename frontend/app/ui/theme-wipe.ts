import { flushSync } from "react-dom";

type ViewTransitionDocument = Document & { startViewTransition?: (update: () => void) => { ready: Promise<void>; finished: Promise<void> } };

/** Duração da tinta: troca de tema é rara e intencional, então ganha mais tempo que a UI comum (≤ 300 ms). */
const WIPE_MS = 560;

/**
 * Troca o tema como tinta se espalhando a partir de quem foi clicado. A página nova (View Transitions) aparece sob uma
 * máscara radial de borda macia que cresce do centro do gatilho até cobrir a tela; a velha fica embaixo, parada.
 * Sem suporte, sem gatilho, com movimento reduzido (sistema ou "Reduzir movimento") ou sem mudar de fato o tema,
 * só aplica. `apply` precisa deixar o novo `data-theme` no <html> ao terminar (o efeito do tema roda dentro do flushSync).
 */
export function wipeTheme(origin: Element | null, next: "light" | "dark", apply: () => void) {
  const root = document.documentElement;
  const doc = document as ViewTransitionDocument;
  const reduced = root.dataset.reduceMotion === "on" || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const box = origin?.getBoundingClientRect();
  if (!doc.startViewTransition || reduced || !box || root.getAttribute("data-theme") === next) { apply(); return; }
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  root.style.setProperty("--wipe-x", `${x}px`);
  root.style.setProperty("--wipe-y", `${y}px`);
  root.dataset.themeWipe = "";
  const transition = doc.startViewTransition(() => {
    flushSync(apply);
    root.setAttribute("data-theme", next);
  });
  transition.ready.then(() => {
    // Rápida no começo e desacelerando, como tinta que escorre e assenta. Anima só a máscara do instantâneo novo; `fill: forwards` segura a tela cheia até a transição acabar (sem ele, a
    // máscara voltava a zero por um quadro e a tela velha piscava).
    document.documentElement.animate({ "--wipe-r": ["0px", `${radius}px`] } as unknown as Keyframe[], { duration: WIPE_MS, easing: "cubic-bezier(0.23, 1, 0.32, 1)", fill: "forwards", pseudoElement: "::view-transition-new(root)" });
  }).catch(() => undefined);
  transition.finished.catch(() => undefined).finally(() => {
    delete root.dataset.themeWipe;
    root.style.removeProperty("--wipe-x");
    root.style.removeProperty("--wipe-y");
  });
}
