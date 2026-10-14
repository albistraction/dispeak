"use client";

import { CSSProperties, FormEvent, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { RiBugFill } from "@remixicon/react";
import { ApiError, api } from "./api-client";
import { useEscapeClose } from "./overlay-utils";
import { playUiSound, primeUiSounds } from "./ui-sounds";
import { Button, Dialog, FormError, TextArea, TextInput, Toast } from "./ui";

const RUN_IN_MS = 650;
const VORTEX_OPEN_MS = 420;
const WAIT_MS = 1100;
const VORTEX_CLOSE_MS = 300;
const POP_MS = 320;
const RUN_OUT_MS = 650;
const SPARK_ANGLES = [0, 45, 90, 135, 180, 225, 270, 315];

type AnimPhase = "run-in" | "vortex-open" | "waiting" | "vortex-close" | "pop-out" | "run-out";
type Point = { x: number; y: number };

const viewportCenter = (): Point => ({ x: window.innerWidth / 2, y: window.innerHeight / 2 });

/** Botão flutuante "Reportar bug" + modal, autocontido (não depende de
 * estado do WorkspaceClient — só é montado uma vez dentro dele, perto do
 * <Toast>). Toda identidade (nome/e-mail/id) vem do usuário autenticado no
 * backend; o formulário só coleta título e descrição.
 *
 * A animação (inseto corre até o centro, entra girando num pequeno portal,
 * some por um instante e estoura de volta pra fora antes de correr pro
 * botão) só acontece quando o report É ENVIADO com sucesso — fechar sem
 * reportar (Cancelar, clique no backdrop, Esc) fecha na hora, sem festa.
 *
 * A sequência roda como uma função assíncrona comum (chamada por um handler,
 * não por um `useEffect`) para que cada troca de estado fique dentro de um
 * callback de timer/rAF em vez do corpo síncrono de um efeito — é só assim
 * que dá pra encadear várias fases sem cair na regra `set-state-in-effect`. */
export function BugReportWidget() {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState("");
  const [phase, setPhase] = useState<AnimPhase | null>(null);
  const [bugPos, setBugPos] = useState<Point>({ x: 0, y: 0 });
  const [vortexOpen, setVortexOpen] = useState(false);
  const [runnerVisible, setRunnerVisible] = useState(false);
  const [sparkBurst, setSparkBurst] = useState(0);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const mountedRef = useRef(true);
  const timersRef = useRef<number[]>([]);
  const rafsRef = useRef<number[]>([]);

  function closeModal() {
    setOpen(false);
    setError("");
  }

  useEscapeClose(open, closeModal);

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
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    const home = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    const center = viewportCenter();
    primeUiSounds();

    // Fase 1 — corrida até o centro da tela.
    setBugPos(home);
    setVortexOpen(false);
    setPhase("run-in");
    playUiSound("bug-scurry");
    setRunnerVisible(true);
    await nextFrame();
    if (!mountedRef.current) return;
    setBugPos(center);
    await wait(RUN_IN_MS);
    if (!mountedRef.current) return;

    // Fase 2 — o portal abre girando e o inseto é "puxado" (encolhe girando).
    setPhase("vortex-open");
    playUiSound("bug-portal-open");
    setRunnerVisible(false);
    await nextFrame();
    if (!mountedRef.current) return;
    setVortexOpen(true);
    await wait(VORTEX_OPEN_MS);
    if (!mountedRef.current) return;

    // Fase 3 — o portal continua girando sozinho por um instante, sem o inseto.
    setPhase("waiting");
    await wait(WAIT_MS);
    if (!mountedRef.current) return;

    // Fase 4 — o portal se fecha e estoura algumas faíscas.
    setPhase("vortex-close");
    playUiSound("bug-portal-close");
    setVortexOpen(false);
    setSparkBurst((n) => n + 1);
    await wait(VORTEX_CLOSE_MS);
    if (!mountedRef.current) return;

    // Fase 5 — o inseto estoura de volta pra fora, no mesmo ponto do portal.
    setPhase("pop-out");
    setRunnerVisible(true);
    await wait(POP_MS);
    if (!mountedRef.current) return;

    // Fase 6 — corre de volta pra posição real do botão.
    setPhase("run-out");
    playUiSound("bug-scurry");
    setBugPos(home);
    await wait(RUN_OUT_MS);
    if (!mountedRef.current) return;
    setPhase(null);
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

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => { primeUiSounds(); setOpen(true); }}
        className={`fixed bottom-6 right-6 z-[900] grid h-14 w-14 place-items-center rounded-full bg-brand-500 text-white shadow-2xl transition-[opacity,transform] hover:scale-105 hover:bg-brand-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 dark:bg-brand-600 dark:hover:bg-brand-500 ${phase ? "pointer-events-none opacity-0" : "animate-bug-pulse"}`}
        aria-label="Reportar um bug"
        data-tooltip="Reportar um bug"
      >
        <RiBugFill className="h-6 w-6" />
      </button>
      <Dialog open={open} onClose={closeModal} closeDisabled={sending} title="Reportar um bug" labelledBy="bug-report-title">
        <form className="grid gap-3.5 p-5" onSubmit={submit}>
          <label className="grid gap-1.5 text-xs font-semibold text-stone-600 dark:text-stone-300">Título<TextInput value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Resuma o problema em poucas palavras" minLength={3} maxLength={120} required /></label>
          <label className="grid gap-1.5 text-xs font-semibold text-stone-600 dark:text-stone-300">Descrição<TextArea value={description} onChange={(event) => setDescription(event.target.value)} placeholder="O que aconteceu, o que você esperava e como reproduzir" rows={5} minLength={10} maxLength={4000} required /></label>
          <FormError>{error}</FormError>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={closeModal} disabled={sending}>Cancelar</Button>
            <Button type="submit" variant="primary" disabled={sending}>{sending ? "Enviando…" : "Enviar"}</Button>
          </div>
        </form>
      </Dialog>
      {phase && typeof document !== "undefined" && createPortal(<>
        <div aria-hidden className={`bug-vortex pointer-events-none z-[1300] ${vortexOpen ? "bug-vortex-open" : ""}`} style={{ left: bugPos.x, top: bugPos.y }} />
        {sparkBurst > 0 && SPARK_ANGLES.map((angle) => (
          <span key={`${sparkBurst}-${angle}`} aria-hidden className="bug-spark pointer-events-none z-[1301]" style={{ left: bugPos.x, top: bugPos.y, "--spark-angle": `${angle}deg` } as CSSProperties} />
        ))}
        <div
          aria-hidden
          className={`bug-runner pointer-events-none z-[1302] ${phase === "pop-out" ? "animate-bug-pop" : ""}`}
          style={{ left: bugPos.x, top: bugPos.y }}
        >
          <RiBugFill className={`h-7 w-7 text-brand-300 drop-shadow-lg transition-[opacity,transform] duration-300 ${runnerVisible ? "scale-100 opacity-100 animate-bug-scurry" : "scale-0 opacity-0"}`} />
        </div>
      </>, document.body)}
      <Toast>{notice}</Toast>
    </>
  );
}
