"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Toast as HeroToast, ToastQueue } from "@heroui/react";
import { RiAlertFill, RiCheckboxCircleFill, RiErrorWarningFill, RiInformationFill } from "@remixicon/react";
import { Spinner } from "./spinner";
import { NOTICE_DURATION_MS, toNotice, type Notice, type NoticeInput, type NoticeKind } from "./notice";

export type { Notice, NoticeInput, NoticeKind } from "./notice";

const KIND_VARIANT = { info: "accent", loading: "accent", success: "success", warning: "warning", error: "danger" } as const;

function NoticeIcon({ kind }: { kind: NoticeKind }) {
  const className = "h-5 w-5";
  if (kind === "loading") return <Spinner size="sm" />;
  if (kind === "success") return <RiCheckboxCircleFill className={className} />;
  if (kind === "warning") return <RiAlertFill className={className} />;
  if (kind === "error") return <RiErrorWarningFill className={className} />;
  return <RiInformationFill className={className} />;
}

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

/** O único aviso do app, sobre o Toast da HeroUI (ADR 0008): no topo, centralizado, acima de tudo (z 1200), com ícone
 * Remix por tipo, ação opcional e fechar. Quem manda no tempo de vida é o useNotice: o toast da HeroUI não expira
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
      indicator: <NoticeIcon kind={notice.kind} />,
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
