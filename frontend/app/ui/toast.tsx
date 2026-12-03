"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Toast as HeroToast, ToastQueue } from "@heroui/react";
import { NOTICE_DURATION_MS, toNotice, type Notice, type NoticeInput } from "./notice";

export type { Notice, NoticeInput, NoticeKind } from "./notice";

const KIND_VARIANT = { info: "accent", loading: "accent", success: "success", warning: "warning", error: "danger" } as const;

/** Estado do aviso de uma tela: `setNotice("…")` (ou `{ kind, title, description, action }`) mostra, some sozinho conforme o tipo (o de carregamento fica até ser trocado). */
export function useNotice(): [Notice | null, (input: NoticeInput) => void, () => void] {
  const [notice, setNoticeState] = useState<Notice | null>(null);
  const timerRef = useRef<number | null>(null);
  const setNotice = useCallback((input: NoticeInput) => {
    const next = toNotice(input);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = next ? window.setTimeout(() => { timerRef.current = null; setNoticeState(null); }, NOTICE_DURATION_MS[next.kind]) : null;
    setNoticeState(next);
  }, []);
  const dismissNotice = useCallback(() => setNotice(""), [setNotice]);
  useEffect(() => () => { if (timerRef.current !== null) window.clearTimeout(timerRef.current); }, []);
  return [notice, setNotice, dismissNotice];
}

/** O único aviso do app: o Toast da HeroUI com a aparência dela (ADR 0008), no topo, centralizado, acima de tudo
 * (z 1200), com o ícone do tipo, ação opcional e fechar. Quem manda no tempo de vida é o useNotice: o toast da HeroUI não expira
 * sozinho (timeout 0) e é fechado quando o aviso troca ou some. */
export function Toast({ notice, onDismiss }: { notice: Notice | null; onDismiss: () => void }) {
  /* fila própria de cada tela que mostra aviso (workspace e sala ficam montadas juntas): a global repetiria o aviso */
  const [queue] = useState(() => new ToastQueue({ maxVisibleToasts: 1 }));
  const dismissRef = useRef(onDismiss);
  useEffect(() => { dismissRef.current = onDismiss; });

  useEffect(() => {
    if (!notice) return;
    let replaced = false;
    const id = queue.add({
      title: notice.title,
      description: notice.description,
      variant: KIND_VARIANT[notice.kind],
      isLoading: notice.kind === "loading",
      actionProps: notice.action ? { children: notice.action.label, onPress: () => { notice.action?.onClick(); dismissRef.current(); } } : undefined,
    }, {
      timeout: 0,
      /* fechado pela pessoa (botão Fechar): limpa o aviso; fechado aqui por troca de aviso: não mexe no próximo */
      onClose: () => { if (!replaced) dismissRef.current(); },
    });
    return () => { replaced = true; queue.close(id); };
  }, [notice, queue]);

  return <HeroToast.Provider placement="top" queue={queue} className="app-toast-region z-[1200]" />;
}
