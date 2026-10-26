"use client";

import { CSSProperties, FormEvent, forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { RiBugFill } from "@remixicon/react";
import { ApiError, api } from "./api-client";
import { useEscapeClose } from "./overlay-utils";
import { playUiSound, primeUiSounds } from "./ui-sounds";
import { Button, Dialog, FormError, TextArea, TextInput, Toast } from "./ui";

const RUN_IN_MS = 650;
const SQUASH_MS = 220;
const WAIT_MS = 1100;
const UNSQUASH_MS = 300;
const RUN_OUT_MS = 650;
const DUST_ANGLES = [-35, 90, 210];

type AnimPhase = "run-in" | "squash" | "waiting" | "unsquash" | "run-out";
type Point = { x: number; y: number };

const viewportCenter = (): Point => ({ x: window.innerWidth / 2, y: window.innerHeight / 2 });

export type BugReportHandle = { open(anchor: HTMLElement): void };

/* O gatilho mora nos headerActions, que podem estar montados em mais de um cabeçalho ao mesmo tempo
   (a conversa privada fica com display:none no modo servidores) — a casa do inseto é o que está visível. */
function triggerCenter(anchor: HTMLElement | null): Point | null {
  for (const element of [anchor, ...document.querySelectorAll<HTMLElement>(".bug-report-trigger")]) {
    if (!element?.isConnected) continue;
    const rect = element.getBoundingClientRect();
    if (rect.width && rect.height) return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }
  return null;
}

/** Modal "Reportar bug" + animação, montado uma vez no WorkspaceClient (perto
 * do <Toast>). O gatilho é um IconButton de 32 nos headerActions (antes das
 * notificações), que chama `open(anchor)` pelo handle — não existe mais botão
 * flutuante `fixed` por cima do composer. Toda identidade (nome/e-mail/id) vem do usuário autenticado no
 * backend; o formulário só coleta título e descrição.
 *
 * A animação (inseto corre até o centro, é achatado como num desenho
 * animado, deixa uma marca de tinta discreta, "desachata" de volta e corre
 * pro botão do cabeçalho) só acontece quando o report É ENVIADO com sucesso — fechar sem
 * reportar (Cancelar, clique no backdrop, Esc) fecha na hora, sem festa. O
 * inseto nunca fica invisível durante a sequência (fica achatado, mas
 * visível) — a primeira versão escondia o inseto dentro de um efeito e isso
 * lia como "a tela travou"; aqui sempre há algo acontecendo em cena.
 *
 * A sequência roda como uma função assíncrona comum (chamada por um handler,
 * não por um `useEffect`) para que cada troca de estado fique dentro de um
 * callback de timer/rAF em vez do corpo síncrono de um efeito — é só assim
 * que dá pra encadear várias fases sem cair na regra `set-state-in-effect`. */
export const BugReportWidget = forwardRef<BugReportHandle, { onCelebratingChange?: (active: boolean) => void }>(function BugReportWidget({ onCelebratingChange }, ref) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState("");
  const [phase, setPhase] = useState<AnimPhase | null>(null);
  const [bugPos, setBugPos] = useState<Point>({ x: 0, y: 0 });
  const [smudgeVisible, setSmudgeVisible] = useState(false);
  const [dustBurst, setDustBurst] = useState(0);
  const anchorRef = useRef<HTMLElement | null>(null);
  const mountedRef = useRef(true);
  const timersRef = useRef<number[]>([]);
  const rafsRef = useRef<number[]>([]);

  function closeModal() {
    setOpen(false);
    setError("");
  }

  useEscapeClose(open, closeModal);
  useImperativeHandle(ref, () => ({ open: (anchor) => { anchorRef.current = anchor; primeUiSounds(); setOpen(true); } }), []);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(""), 4200);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  // Desmontagem real do componente (não a cada fase) — cancela qualquer
  // timer/rAF pendente da corrida e impede setState depois de desmontado.
  useEffect(() => () => {
    mountedRef.current = false;
    timersRef.current.forEach((id) => window.clearTimeout(id));
    rafsRef.current.forEach((id) => cancelAnimationFrame(id));
  }, []);

  function wait(ms: number) {
    return new Promise<void>((resolve) => { timersRef.current.push(window.setTimeout(resolve, ms)); });
  }
  function nextFrame() {
    return new Promise<void>((resolve) => { rafsRef.current.push(requestAnimationFrame(() => resolve())); });
  }

  async function runCelebration() {
    const home = triggerCenter(anchorRef.current);
    if (!home) return;
    primeUiSounds();
    onCelebratingChange?.(true);

    // Fase 1 — corrida até o centro da tela.
    setBugPos(home);
    setSmudgeVisible(false);
    setPhase("run-in");
    playUiSound("bug-scurry");
    await nextFrame();
    if (!mountedRef.current) return;
    setBugPos(viewportCenter());
    await wait(RUN_IN_MS);
    if (!mountedRef.current) return;

    // Fase 2 — achatamento no impacto: marca de tinta e poeira aparecem.
    setPhase("squash");
    playUiSound("bug-squash");
    setSmudgeVisible(true);
    setDustBurst((n) => n + 1);
    await wait(SQUASH_MS);
    if (!mountedRef.current) return;

    // Fase 3 — fica achatado (visível, não desaparece) por um instante.
    setPhase("waiting");
    await wait(WAIT_MS);
    if (!mountedRef.current) return;

    // Fase 4 — desachata de volta à forma normal; a marca desaparece com ele.
    setPhase("unsquash");
    playUiSound("bug-unsquash");
    setSmudgeVisible(false);
    await wait(UNSQUASH_MS);
    if (!mountedRef.current) return;

    // Fase 5 — corre de volta pra posição real do botão (relida: a janela pode ter mudado de tamanho).
    setPhase("run-out");
    playUiSound("bug-scurry");
    setBugPos(triggerCenter(anchorRef.current) ?? home);
    await wait(RUN_OUT_MS);
    if (!mountedRef.current) return;
    setPhase(null);
    onCelebratingChange?.(false);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (sending) return;
    setError("");
    setSending(true);
    try {
      await api<{ message: string }>("/api/bug-reports", { method: "POST", body: JSON.stringify({ title, description }) });
      setTitle("");
      setDescription("");
      setOpen(false);
      setNotice("Bug reportado. Obrigado por ajudar a melhorar o Concord!");
      void runCelebration();
    } catch (caught) { setError(caught instanceof ApiError ? caught.message : "Não foi possível enviar o report."); }
    finally { setSending(false); }
  }

  const squashedNow = phase === "squash" || phase === "waiting";

  return (
    <>
      <Dialog open={open} onClose={closeModal} closeDisabled={sending} title="Reportar um bug" description="Conte o que deu errado. A identificação da sua conta vai junto automaticamente." labelledBy="bug-report-title" footer={<>
        <Button type="button" variant="ghost" onClick={closeModal} disabled={sending}>Cancelar</Button>
        <Button type="submit" form="bug-report-form" variant="primary" disabled={sending}>{sending ? "Enviando…" : "Enviar"}</Button>
      </>}>
        <form id="bug-report-form" className="grid gap-4" onSubmit={submit}>
          <label className="grid gap-2 text-sm/[18px] font-medium text-stone-600 dark:text-stone-300">Título<TextInput value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Resuma o problema em poucas palavras" minLength={3} maxLength={120} required /></label>
          <label className="grid gap-2 text-sm/[18px] font-medium text-stone-600 dark:text-stone-300">Descrição<TextArea value={description} onChange={(event) => setDescription(event.target.value)} placeholder="O que aconteceu, o que você esperava e como reproduzir" rows={5} minLength={10} maxLength={4000} required /></label>
          <FormError>{error}</FormError>
        </form>
      </Dialog>
      {phase && typeof document !== "undefined" && createPortal(<>
        <div aria-hidden className={`bug-smudge pointer-events-none z-[1300] ${smudgeVisible ? "bug-smudge-visible" : ""}`} style={{ left: bugPos.x, top: bugPos.y }} />
        {dustBurst > 0 && DUST_ANGLES.map((angle) => (
          <span key={`${dustBurst}-${angle}`} aria-hidden className="bug-dust pointer-events-none z-[1301]" style={{ left: bugPos.x, top: bugPos.y, "--dust-angle": `${angle}deg` } as CSSProperties} />
        ))}
        <div aria-hidden className="bug-runner pointer-events-none z-[1302]" style={{ left: bugPos.x, top: bugPos.y }}>
          <RiBugFill className={`h-7 w-7 text-brand-500 drop-shadow-lg dark:text-brand-300 ${phase === "run-in" || phase === "run-out" ? "animate-bug-scurry" : ""} ${phase === "squash" ? "animate-bug-squash" : ""} ${phase === "unsquash" ? "animate-bug-unsquash" : ""} ${squashedNow && phase !== "squash" ? "scale-x-[1.85] scale-y-[.16]" : ""}`} />
        </div>
      </>, document.body)}
      <Toast>{notice}</Toast>
    </>
  );
});
