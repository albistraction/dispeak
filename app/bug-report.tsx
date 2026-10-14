"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { RiBugFill } from "@remixicon/react";
import { ApiError, api } from "./api-client";
import { useEscapeClose } from "./overlay-utils";
import { playUiSound, primeUiSounds } from "./ui-sounds";
import { Button, Dialog, FormError, TextArea, TextInput, Toast } from "./ui";

const RUN_IN_MS = 650;
const PORTAL_OPEN_MS = 480;
const WAIT_MS = 1750;
const PORTAL_CLOSE_MS = 480;
const RUN_OUT_MS = 650;

type AnimPhase = "run-in" | "portal-open" | "waiting" | "portal-close" | "run-out";
type Point = { x: number; y: number };

const viewportCenter = (): Point => ({ x: window.innerWidth / 2, y: window.innerHeight / 2 });

/** Botão flutuante "Reportar bug" + modal, autocontido (não depende de
 * estado do WorkspaceClient — só é montado uma vez dentro dele, perto do
 * <Toast>). Toda identidade (nome/e-mail/id) vem do usuário autenticado no
 * backend; o formulário só coleta título e descrição.
 *
 * Fechar o modal — por sucesso, Cancelar, clique no backdrop ou Esc — sempre
 * dispara a mesma animação via createPortal: o inseto corre do botão real
 * (posição lida por getBoundingClientRect no instante do fechamento) até o
 * centro da tela, "abre um portal" preto que cresce a partir dali, some
 * dentro dele por alguns segundos e volta entrando pela lateral direita até
 * encaixar de novo na posição do botão.
 *
 * A sequência roda como uma função assíncrona comum (chamada por um handler,
 * não por um `useEffect`) para que cada troca de estado fique dentro de um
 * callback de timer/rAF em vez do corpo síncrono de um efeito — é só assim
 * que dá pra encadear 5 fases sem cair na regra `set-state-in-effect`. */
export function BugReportWidget() {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState("");
  const [phase, setPhase] = useState<AnimPhase | null>(null);
  const [bugPos, setBugPos] = useState<Point>({ x: 0, y: 0 });
  const [portalOpen, setPortalOpen] = useState(false);
  const [runnerVisible, setRunnerVisible] = useState(false);
  const [instantJump, setInstantJump] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const mountedRef = useRef(true);
  const timersRef = useRef<number[]>([]);
  const rafsRef = useRef<number[]>([]);

  useEscapeClose(open, () => closeWithAnimation());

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

  async function runCloseSequence(home: Point) {
    // Fase 1 — corrida até o centro da tela.
    setPhase("run-in");
    playUiSound("bug-scurry");
    setRunnerVisible(true);
    await nextFrame();
    if (!mountedRef.current) return;
    setBugPos(viewportCenter());
    await wait(RUN_IN_MS);
    if (!mountedRef.current) return;

    // Fase 2 — o portal se abre (clip-path crescendo) e o inseto encolhe.
    setPhase("portal-open");
    playUiSound("bug-portal-open");
    setRunnerVisible(false);
    await nextFrame();
    if (!mountedRef.current) return;
    setPortalOpen(true);
    await wait(PORTAL_OPEN_MS);
    if (!mountedRef.current) return;

    // Fase 3 — espera com a tela preta, "o inseto sumiu por um tempo".
    setPhase("waiting");
    await wait(WAIT_MS);
    if (!mountedRef.current) return;

    // Fase 4 (início) — o portal se fecha revelando o app de novo.
    setPhase("portal-close");
    playUiSound("bug-portal-close");
    setPortalOpen(false);
    await wait(PORTAL_CLOSE_MS);
    if (!mountedRef.current) return;

    // Fase 4 (retorno) — reaparece pela borda direita e corre até encaixar
    // de volta na posição real do botão. O salto até a borda precisa ser
    // instantâneo (sem a transição de left/top), senão a mesma transição
    // usada na ida arrastaria o inseto visivelmente até lá.
    setPhase("run-out");
    playUiSound("bug-scurry");
    setInstantJump(true);
    setBugPos({ x: window.innerWidth + 60, y: window.innerHeight / 2 });
    setRunnerVisible(true);
    await nextFrame();
    await nextFrame();
    if (!mountedRef.current) return;
    setInstantJump(false);
    setBugPos(home);
    await wait(RUN_OUT_MS);
    if (!mountedRef.current) return;
    setPhase(null);
  }

  function closeWithAnimation() {
    setOpen(false);
    setError("");
    if (phase) return; // animação de um fechamento anterior ainda rodando
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    const home = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    setBugPos(home);
    setPortalOpen(false);
    primeUiSounds();
    void runCloseSequence(home);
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
      closeWithAnimation();
      setNotice("Bug reportado. Obrigado por ajudar a melhorar o Concord!");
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
      <Dialog open={open} onClose={closeWithAnimation} closeDisabled={sending} title="Reportar um bug" labelledBy="bug-report-title">
        <form className="grid gap-3.5 p-5" onSubmit={submit}>
          <label className="grid gap-1.5 text-xs font-semibold text-stone-600 dark:text-stone-300">Título<TextInput value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Resuma o problema em poucas palavras" minLength={3} maxLength={120} required /></label>
          <label className="grid gap-1.5 text-xs font-semibold text-stone-600 dark:text-stone-300">Descrição<TextArea value={description} onChange={(event) => setDescription(event.target.value)} placeholder="O que aconteceu, o que você esperava e como reproduzir" rows={5} minLength={10} maxLength={4000} required /></label>
          <FormError>{error}</FormError>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={closeWithAnimation} disabled={sending}>Cancelar</Button>
            <Button type="submit" variant="primary" disabled={sending}>{sending ? "Enviando…" : "Enviar"}</Button>
          </div>
        </form>
      </Dialog>
      {phase && typeof document !== "undefined" && createPortal(<>
        <div aria-hidden className={`bug-portal-veil pointer-events-none z-[1300] ${portalOpen ? "bug-portal-veil-open" : ""}`} />
        <div aria-hidden className="bug-runner pointer-events-none z-[1301]" style={{ left: bugPos.x, top: bugPos.y, transition: instantJump ? "none" : undefined }}>
          <RiBugFill className={`h-7 w-7 text-brand-300 drop-shadow-lg transition-[opacity,transform] duration-300 ${runnerVisible ? "scale-100 opacity-100 animate-bug-scurry" : "scale-0 opacity-0"}`} />
        </div>
      </>, document.body)}
      <Toast>{notice}</Toast>
    </>
  );
}
