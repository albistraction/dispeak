"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { RiAlertFill, RiCheckboxCircleFill, RiCloseFill, RiErrorWarningFill, RiInformationFill, RiLoader4Fill } from "@remixicon/react";
import { Button, IconButton } from "./button";
import { NOTICE_DURATION_MS, toNotice, type Notice, type NoticeInput, type NoticeKind } from "./notice";

export type { Notice, NoticeInput, NoticeKind } from "./notice";

const KIND_ICON: Record<NoticeKind, string> = {
  info: "bg-brand-100 text-brand-700 dark:bg-brand-900/60 dark:text-brand-200",
  loading: "bg-brand-100 text-brand-700 dark:bg-brand-900/60 dark:text-brand-200",
  success: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300",
  warning: "bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-300",
  error: "bg-red-100 text-red-700 dark:bg-red-900/50 dark:text-red-300",
};
const KIND_EDGE: Record<NoticeKind, string> = {
  info: "before:bg-brand-500", loading: "before:bg-brand-500", success: "before:bg-emerald-500", warning: "before:bg-amber-500", error: "before:bg-red-500",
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
      {notice && <div key={`${notice.kind}:${notice.title}`} className={`app-toast pointer-events-auto relative flex w-[min(28rem,calc(100vw-2rem))] items-start gap-3 overflow-hidden rounded-xl border border-stone-200 bg-white py-3 pl-4 pr-2 text-stone-900 shadow-2xl before:absolute before:inset-y-0 before:left-0 before:w-1 animate-toast-in dark:border-stone-700 dark:bg-stone-900 dark:text-stone-50 ${KIND_EDGE[notice.kind]}`} data-kind={notice.kind}>
        <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full ${KIND_ICON[notice.kind]}`} aria-hidden="true"><NoticeIcon kind={notice.kind} /></span>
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
