"use client";

import { RiArrowLeftFill, RiArrowRightSFill, RiBroadcastFill, RiComputerFill, RiGlobalFill, RiHistoryFill, RiRefreshFill, RiStopFill, RiVolumeUpFill, RiWindowFill } from "@remixicon/react";
import { useId, useState } from "react";
import type { KeyboardEvent } from "react";
import type { CaptureSource, CaptureState } from "../concord-desktop";
import type { BrowserCaptureFps } from "../screen-capture";
import type { ScreenQualityProfile } from "../screen-quality";
import { Button, DIALOG_OPTION_CLASS, Dialog, IconButton, InlineLabel, TextInput } from "../ui";

export type DesktopTab = "screen" | "window";
export type DesktopQuality = 480 | 720 | 1080;
export type DesktopFps = 15 | 30 | 60;

/* Fonte de captura do app desktop — a lógica (listar, iniciar, parar) continua
 * em room-client.tsx; este modal só escolhe e dispara. */
export type DesktopShareControls = { sources: CaptureSource[]; tab: DesktopTab; onTabChange(tab: DesktopTab): void; loading: boolean; onRefresh(): void; diagnostic: string | null; selectedKey: string | null; selectedSource: CaptureSource | null; sourceKey(source: CaptureSource): string; onSelect(key: string): void; quality: DesktopQuality; onQuality(quality: DesktopQuality): void; fps: DesktopFps; onFps(fps: DesktopFps): void; captureState: CaptureState | null; starting: boolean; onStart(): void; onStop(): void; onBrowserFallback(): void };
export type WebShareControls = { profile: ScreenQualityProfile; onProfile(profile: ScreenQualityProfile): void; fps: BrowserCaptureFps; onFps(fps: BrowserCaptureFps): void; audio: boolean; onAudio(audio: boolean): void; onShare(): void; url: string; onUrl(url: string): void; lastUrl: string; onOpenAndShare(url: string): void };
type ScreenShareDialogProps = { open: boolean; onClose(): void; channelName: string; error: string; desktop: DesktopShareControls | null; web: WebShareControls };

const SECTION_LABEL = "text-xs font-bold uppercase tracking-wide text-stone-500 dark:text-stone-400";
const ALERT_CLASS = "rounded-lg bg-red-50 p-2.5 text-xs text-red-700 dark:bg-red-950/30 dark:text-red-300";
const DESKTOP_TABS: readonly { value: DesktopTab; label: string }[] = [{ value: "window", label: "Aplicativos" }, { value: "screen", label: "Telas" }];
const QUALITY_OPTIONS: readonly { value: DesktopQuality; label: string }[] = [{ value: 480, label: "480p" }, { value: 720, label: "720p" }, { value: 1080, label: "1080p" }];
const DESKTOP_FPS_OPTIONS: readonly { value: DesktopFps; label: string }[] = [{ value: 15, label: "15 FPS" }, { value: 30, label: "30 FPS" }, { value: 60, label: "60 FPS" }];
const PROFILE_OPTIONS: readonly { value: ScreenQualityProfile; label: string; hint: string }[] = [{ value: "clarity", label: "Nitidez", hint: "Máxima nitidez — até 8 Mbps" }, { value: "game", label: "Jogo", hint: "Jogo do Windows — áudio isolado, até 4,5 Mbps" }];
const BROWSER_FPS_OPTIONS: readonly { value: BrowserCaptureFps; label: string }[] = [{ value: 30, label: "30 FPS" }, { value: 60, label: "60 FPS" }];

/** Modal de transmissão no fluxo em dois passos: escolher a fonte (só no app
 * desktop — no navegador o seletor nativo faz esse papel) e depois ajustar a
 * transmissão. Montado só enquanto aberto, então sempre reabre no passo 1. */
export function ScreenShareDialog(props: ScreenShareDialogProps) {
  if (!props.open) return null;
  return props.desktop ? <DesktopShareDialog {...props} desktop={props.desktop} /> : <WebShareDialog {...props} />;
}

function ChipGroup<T extends string | number>({ label, options, value, onChange }: { label: string; options: readonly { value: T; label: string; hint?: string }[]; value: T; onChange(value: T): void }) {
  const labelId = useId();
  return <div className="grid content-start gap-1.5"><span id={labelId} className={SECTION_LABEL}>{label}</span><div className="flex gap-1.5" role="group" aria-labelledby={labelId}>{options.map((option) => <button key={option.value} type="button" aria-pressed={option.value === value} data-tooltip={option.hint} className={`h-9 flex-1 rounded-lg px-3 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 ${option.value === value ? "bg-brand-500 text-white shadow-sm hover:bg-brand-600" : "bg-stone-100 text-stone-700 hover:bg-stone-200 dark:bg-white/5 dark:text-stone-200 dark:hover:bg-white/10"}`} onClick={() => onChange(option.value)}>{option.label}</button>)}</div></div>;
}

function VoiceChannelRow({ channelName }: { channelName: string }) {
  return <section className="grid gap-1.5" aria-label="Canal de voz"><span className={SECTION_LABEL}>Canal de voz</span><div className="flex h-10 items-center gap-2 rounded-lg bg-stone-100 px-3 text-sm font-medium text-stone-800 dark:bg-white/5 dark:text-stone-100"><RiVolumeUpFill className="h-4 w-4 shrink-0 text-stone-500 dark:text-stone-400" /><span className="truncate">{channelName}</span></div></section>;
}

function SourceKindIcon({ kind, className }: { kind: DesktopTab; className: string }) {
  return kind === "screen" ? <RiComputerFill className={className} /> : <RiWindowFill className={className} />;
}

function SourceIcon({ source }: { source: CaptureSource }) {
  return source.iconBase64 ? <img className="h-4 w-4 shrink-0" src={`data:image/png;base64,${source.iconBase64}`} alt="" /> : <SourceKindIcon kind={source.kind} className="h-4 w-4 shrink-0 text-stone-400 dark:text-stone-500" />;
}

function SourceThumbnail({ source, className = "" }: { source: CaptureSource; className?: string }) {
  return <span className={`grid aspect-video place-items-center overflow-hidden rounded-lg bg-stone-200 text-stone-400 dark:bg-stone-800 dark:text-stone-500 ${className}`}>{source.thumbnailBase64 ? <img className="h-full w-full object-cover" src={`data:image/jpeg;base64,${source.thumbnailBase64}`} alt="" /> : <SourceKindIcon kind={source.kind} className="h-6 w-6" />}</span>;
}

function DesktopShareDialog({ onClose, channelName, error, desktop }: ScreenShareDialogProps & { desktop: DesktopShareControls }) {
  const [step, setStep] = useState<"sources" | "settings">("sources");
  const baseId = useId();
  const selected = desktop.selectedSource;
  const settings = step === "settings" && selected !== null;
  const capturing = desktop.captureState?.state === "Capturing";
  const tabId = (tab: DesktopTab) => `${baseId}-tab-${tab}`;
  function switchTabByKey(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const next = desktop.tab === "window" ? "screen" : "window";
    desktop.onTabChange(next);
    document.getElementById(tabId(next))?.focus();
  }
  const status = <>
    {capturing && <small className="text-xs text-stone-500 dark:text-stone-400">Transmitindo — nível de áudio: {Math.round((desktop.captureState?.audioLevel ?? 0) * 100)}%</small>}
    {desktop.captureState?.state === "Failed" && <p className={ALERT_CLASS} role="alert">{desktop.captureState.reason}</p>}
    {error && <p className={ALERT_CLASS} role="alert">{error}</p>}
  </>;
  const primary = capturing
    ? <Button variant="danger" onClick={desktop.onStop}><RiStopFill className="h-4 w-4" /> Parar transmissão</Button>
    : settings && <Button variant="primary" disabled={!selected || desktop.starting} onClick={desktop.onStart}><RiBroadcastFill className="h-4 w-4" /> {desktop.starting ? "Iniciando…" : "Ao vivo"}</Button>;
  const footer = <>
    {!settings && <button type="button" className="mr-auto rounded text-sm font-medium text-stone-500 underline-offset-2 transition-colors hover:text-stone-800 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 dark:text-stone-400 dark:hover:text-stone-100" onClick={desktop.onBrowserFallback}>Usar captura do navegador</button>}
    <Button onClick={onClose}>Cancelar</Button>
    {primary}
  </>;
  if (settings && selected) return (
    <Dialog open onClose={onClose} size="lg" title="Configurações da transmissão" headerStart={<IconButton size="sm" aria-label="Voltar para as fontes" title="Voltar para as fontes" onClick={() => setStep("sources")}><RiArrowLeftFill className="h-5 w-5" /></IconButton>} footer={footer}>
      <div className="grid gap-5">
        <section className="grid gap-1.5" aria-labelledby={`${baseId}-streaming`}>
          <h2 id={`${baseId}-streaming`} className={SECTION_LABEL}>Transmitindo</h2>
          <div className="flex flex-col gap-3 rounded-lg border border-stone-200 bg-stone-50 p-3 sm:flex-row sm:items-center dark:border-stone-800 dark:bg-white/5">
            <SourceThumbnail source={selected} className="w-full shrink-0 sm:w-64" />
            <div className="grid min-w-0 flex-1 justify-items-start gap-1">
              <span className="flex w-full min-w-0 items-center gap-1.5 text-base/5 font-semibold text-stone-900 dark:text-stone-50"><SourceIcon source={selected} /><span className="truncate">{selected.processName}</span></span>
              {selected.windowTitle && selected.windowTitle !== selected.processName && <small className="w-full truncate text-xs text-stone-500 dark:text-stone-400" data-tooltip={selected.windowTitle}>{selected.windowTitle}</small>}
              <small className="text-xs text-stone-500 dark:text-stone-400">{selected.kind === "screen" ? "Tela inteira" : "Janela do aplicativo"}</small>
              <Button size="sm" className="mt-1.5" onClick={() => setStep("sources")}>Alterar</Button>
            </div>
          </div>
        </section>
        <VoiceChannelRow channelName={channelName} />
        <section className="grid gap-2" aria-labelledby={`${baseId}-quality`}>
          <h2 id={`${baseId}-quality`} className="text-sm font-semibold text-stone-900 dark:text-stone-50">Qualidade da transmissão</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <ChipGroup label="Resolução" options={QUALITY_OPTIONS} value={desktop.quality} onChange={desktop.onQuality} />
            <ChipGroup label="Taxa de quadros" options={DESKTOP_FPS_OPTIONS} value={desktop.fps} onChange={desktop.onFps} />
          </div>
        </section>
        {status}
      </div>
    </Dialog>
  );
  return (
    <Dialog open onClose={onClose} size="lg" title="Compartilhar tela" footer={footer}>
      <div className="grid gap-3">
        <div className="flex items-end gap-4 border-b border-stone-200 dark:border-stone-800">
          <div className="flex gap-5" role="tablist" aria-label="Tipo de fonte">
            {DESKTOP_TABS.map((tab) => <button key={tab.value} id={tabId(tab.value)} type="button" role="tab" aria-selected={desktop.tab === tab.value} aria-controls={`${baseId}-panel`} tabIndex={desktop.tab === tab.value ? 0 : -1} className={`-mb-px h-9 border-b-2 px-0.5 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 ${desktop.tab === tab.value ? "border-brand-500 text-stone-900 dark:text-stone-50" : "border-transparent text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-100"}`} onClick={() => desktop.onTabChange(tab.value)} onKeyDown={switchTabByKey}>{tab.label}</button>)}
          </div>
          <IconButton size="sm" className="mb-0.5 ml-auto" aria-label="Atualizar lista" title="Atualizar lista" disabled={desktop.loading} onClick={desktop.onRefresh}><RiRefreshFill className={`h-4 w-4 ${desktop.loading ? "animate-spin motion-reduce:animate-none" : ""}`} /></IconButton>
        </div>
        <div id={`${baseId}-panel`} role="tabpanel" aria-labelledby={tabId(desktop.tab)} aria-busy={desktop.loading} className="thin-scroll -mx-1.5 grid max-h-[min(52vh,26rem)] gap-2 overflow-y-auto px-1.5 py-1">
          {desktop.sources.length === 0 && !desktop.loading && <p className="grid justify-items-center gap-2 rounded-lg bg-stone-100 px-4 py-8 text-center text-sm text-stone-500 dark:bg-white/5 dark:text-stone-400"><SourceKindIcon kind={desktop.tab} className="h-6 w-6 text-stone-400 dark:text-stone-500" /><span>Nenhuma {desktop.tab === "screen" ? "tela" : "janela"} encontrada.{desktop.tab === "window" && " Abra o app que quer transmitir e"} Clique em Atualizar lista.</span></p>}
          {desktop.sources.length === 0 && !desktop.loading && desktop.diagnostic && <p className={ALERT_CLASS} role="alert">Diagnóstico: {desktop.diagnostic}</p>}
          {desktop.sources.length === 0 && desktop.loading && <p className="py-8 text-center text-sm text-stone-500 dark:text-stone-400">Procurando {desktop.tab === "screen" ? "telas" : "janelas"}…</p>}
          <div className="grid grid-cols-2 gap-x-2 gap-y-3 sm:grid-cols-3">
            {desktop.sources.map((source) => {
              const key = desktop.sourceKey(source);
              const isSelected = key === desktop.selectedKey;
              return (
                <button key={key} type="button" aria-label={`Transmitir ${source.processName}${source.windowTitle && source.windowTitle !== source.processName ? ` — ${source.windowTitle}` : ""}`} aria-pressed={isSelected} data-tooltip={source.windowTitle || undefined} className="group grid min-w-0 gap-2 rounded-lg p-1.5 text-left transition-colors hover:bg-stone-100 focus-visible:outline-none dark:hover:bg-white/5" onClick={() => { desktop.onSelect(key); setStep("settings"); }}>
                  <SourceThumbnail source={source} className={`w-full ring-2 transition-shadow ${isSelected ? "ring-brand-500" : "ring-transparent group-focus-visible:ring-brand-500"}`} />
                  <span className="flex min-w-0 items-center gap-1.5 px-0.5 text-sm font-medium text-stone-800 dark:text-stone-100"><SourceIcon source={source} /><span className="truncate">{source.processName}</span></span>
                </button>
              );
            })}
          </div>
        </div>
        {status}
      </div>
    </Dialog>
  );
}

function WebShareDialog({ onClose, channelName, error, web }: ScreenShareDialogProps) {
  const baseId = useId();
  const profileHint = web.profile === "game" ? "Prioriza quadros estáveis e reduz a resolução antes de congelar quando a rede aperta." : "Mantém 1080p e mais detalhe; exige mais GPU e upload do transmissor.";
  return (
    <Dialog open onClose={onClose} size="md" title="Configurações da transmissão" description="Ao entrar ao vivo, o navegador pede para você escolher a tela, janela ou guia." footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" onClick={web.onShare}><RiBroadcastFill className="h-4 w-4" /> Ao vivo</Button></>}>
      <div className="grid gap-5">
        <VoiceChannelRow channelName={channelName} />
        <section className="grid gap-2" aria-labelledby={`${baseId}-quality`}>
          <h2 id={`${baseId}-quality`} className="text-sm font-semibold text-stone-900 dark:text-stone-50">Qualidade da transmissão</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <ChipGroup label="Perfil" options={PROFILE_OPTIONS} value={web.profile} onChange={web.onProfile} />
            <ChipGroup label="Taxa de quadros" options={BROWSER_FPS_OPTIONS} value={web.fps} onChange={web.onFps} />
          </div>
          <small className="text-xs text-stone-500 dark:text-stone-400"><b className="font-semibold text-stone-700 dark:text-stone-200">{PROFILE_OPTIONS.find((option) => option.value === web.profile)?.hint}.</b> {profileHint}{web.fps === 60 && " 60 FPS exige mais do computador."}</small>
        </section>
        <InlineLabel className="items-start gap-3 rounded-lg border border-stone-200 p-3 text-sm dark:border-stone-800"><input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-brand-500" checked={web.audio} onChange={(event) => web.onAudio(event.target.checked)} /><span className="grid gap-0.5"><b className="font-semibold text-stone-800 dark:text-stone-100">Compartilhar áudio da fonte</b><small className="text-xs font-normal text-stone-500 dark:text-stone-400">O Concord tenta capturar somente o áudio da janela escolhida e pede ao navegador que retire as vozes desta chamada — o isolamento depende do suporte do navegador.</small></span></InlineLabel>
        {web.profile === "game" && <small className="rounded-lg bg-amber-50 p-2.5 text-xs text-amber-800 dark:bg-amber-950/20 dark:text-amber-200"><b>Jogo fora do navegador:</b> tente primeiro a <b>janela do jogo</b>; o Concord pedirá apenas o áudio dela. Se o navegador não oferecer essa faixa, <b>Tela inteira</b> é o fallback, mas inclui Discord e todos os sons do Windows.</small>}
        {error && <p className={ALERT_CLASS} role="alert">{error}</p>}
        <details className="group rounded-lg border border-stone-200 dark:border-stone-800">
          <summary className="flex h-11 cursor-pointer list-none items-center gap-2 rounded-lg px-3 text-sm font-medium text-stone-700 transition-colors hover:bg-stone-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 dark:text-stone-200 dark:hover:bg-white/5 [&::-webkit-details-marker]:hidden"><RiGlobalFill className="h-4 w-4 shrink-0 text-stone-400 dark:text-stone-500" />Abrir um site antes de transmitir<RiArrowRightSFill className="ml-auto h-5 w-5 shrink-0 text-stone-400 transition-transform group-open:rotate-90 motion-reduce:transition-none dark:text-stone-500" /></summary>
          <div className="grid gap-2.5 px-3 pb-3 pt-1">
            <small className="text-xs text-stone-500 dark:text-stone-400">Opcional — abre o site em outra guia e depois chama o seletor.</small>
            <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); web.onOpenAndShare(web.url); }}>
              <TextInput className="flex-1" id="share-url" name="url" type="text" inputMode="url" aria-label="Endereço do site" placeholder="youtube.com/watch?v=…" value={web.url} onChange={(event) => web.onUrl(event.target.value)} autoComplete="off" />
              <Button variant="primary" type="submit">Abrir e transmitir</Button>
            </form>
            {web.lastUrl && <button type="button" className={DIALOG_OPTION_CLASS} onClick={() => web.onOpenAndShare(web.lastUrl)}><RiHistoryFill className="h-5 w-5 shrink-0 text-stone-500 dark:text-stone-400" /><span className="min-w-0 flex-1"><span className="block">Abrir novamente</span><small className="block truncate text-xs font-normal text-stone-500 dark:text-stone-400">{web.lastUrl.replace(/^https?:\/\//, "").slice(0, 58)}</small></span><RiArrowRightSFill className="h-5 w-5 shrink-0 text-stone-400" /></button>}
          </div>
        </details>
      </div>
    </Dialog>
  );
}
