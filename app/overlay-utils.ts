import type { PointerEvent as ReactPointerEvent } from "react";

export function dismissOnBackdrop(
  event: ReactPointerEvent<HTMLElement>,
  dismiss: () => void,
) {
  if (event.target === event.currentTarget) dismiss();
}
