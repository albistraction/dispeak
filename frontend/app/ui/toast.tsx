"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { RiAlertFill, RiCheckboxCircleFill, RiCloseFill, RiErrorWarningFill, RiInformationFill, RiLoader4Fill } from "@remixicon/react";
import { Button, IconButton } from "./button";
import { NOTICE_DURATION_MS, toNotice, type Notice, type NoticeInput, type NoticeKind } from "./notice";

export type { Notice, NoticeInput, NoticeKind } from "./notice";

/* Só o ícone carrega a cor do tipo (sem círculo tingido nem faixa na borda do cartão); o texto diz o que houve. */
const KIND_ICON: Record<NoticeKind, string> = {
  info: "text-stone-500 dark:text-stone-400",
  loading: "text-brand-600 dark:text-brand-300",
  success: "text-brand-600 dark:text-brand-300",
  warning: "text-warn-600 dark:text-warn-300",
  error: "text-danger-600 dark:text-danger-400",
};

function NoticeIcon({ kind }: { kind: NoticeKind }) {
  const className = "h-5 w-5";
  if (kind === "loading") return <RiLoader4Fill className={`${className} motion-safe:animate-spin`} />;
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

/** O único aviso do app: cartão no topo, centralizado, acima de tudo (z 1200), com ícone por tipo, ação opcional e fechar. */
export function Toast({ notice, onDismiss }: { notice: Notice | null; onDismiss: () => void }) {
  return (
    <div className="app-toast-region pointer-events-none fixed inset-x-0 top-3 z-[1200] flex justify-center px-4" role="status" aria-live={notice?.kind === "error" ? "assertive" : "polite"} aria-atomic="true">
      {notice && <div key={`${notice.kind}:${notice.title}`} className={`app-toast pointer-events-auto relative flex w-full max-w-md items-start gap-3 overflow-hidden rounded-xl border border-stone-200 bg-white py-3 pl-3 pr-2 text-stone-900 shadow-lg shadow-stone-900/10 animate-toast-in dark:border-stone-700 dark:bg-stone-900 dark:text-stone-50`} data-kind={notice.kind}>
        <span className={`grid h-8 w-8 shrink-0 place-items-center ${KIND_ICON[notice.kind]}`} aria-hidden="true"><NoticeIcon kind={notice.kind} /></span>
        <div className="min-w-0 flex-1 py-1.5">
          <p className="text-sm font-semibold leading-5">{notice.title}</p>
          {notice.description && <p className="mt-0.5 text-sm leading-5 text-stone-600 dark:text-stone-400">{notice.description}</p>}
        </div>
        {notice.action && <Button size="sm" variant="secondary" className="mt-0.5 shrink-0" onClick={() => { notice.action?.onClick(); onDismiss(); }}>{notice.action.label}</Button>}
        <IconButton size="sm" className="shrink-0" aria-label="Fechar aviso" title="Fechar" onClick={onDismiss}><RiCloseFill className="h-5 w-5" /></IconButton>
      </div>}
    </div>
  );
}
