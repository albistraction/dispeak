"use client";

import { useEffect, useState } from "react";
import { RiAlertFill, RiCloseFill, RiFileCopyFill, RiSpeedUpFill } from "@remixicon/react";
import type { VoiceConnectionStats } from "../room-client";
import { QUALITY_LIMITATION_TEXT, ROUTE_TYPE_LABELS, connectionTestAdvice, formatKbps, linkQuality, pingSpreadMessage, sortPeersByQuality, summarizeVoiceRtt, type ConnectionTestResult, type LinkQuality } from "../room-client/network-diagnostics";
import { CEILING_REASON_LABELS } from "../room-client/voice-priority";
import { Button } from "../ui";

/** Uma amostra do ping da chamada (`latencyMs` nulo = sem medida naquele instante). */
export type PingSample = { at: number; latencyMs: number | null; packetLossPercent: number | null; status?: VoiceConnectionStats["status"] | null };

export type ConnectionQuality = LinkQuality;

/** Qualidade da voz sinalizada no ícone: ping até 250 ms (e perda
    baixa) é bom, até 500 ms é instável (amarelo), acima disso ou com a
    conexão falhando/reconectando é ruim (vermelho). A régua é a mesma da
    lista por pessoa (linkQuality em room-client/network-diagnostics.ts). */
export function connectionQuality(sample: PingSample | undefined): ConnectionQuality {
  if (!sample) return "good";
  if (sample.status === "failed" || sample.status === "offline") return "poor";
  if (sample.status === "recovering" || sample.status === "connecting" || sample.status === "degraded") return "fair";
  return linkQuality(sample.latencyMs, sample.packetLossPercent);
}

/** Cor do ícone de sinal e do rótulo "Voz conectada" por qualidade (tokens do Concord). */
export const CONNECTION_QUALITY_TEXT: Record<ConnectionQuality, string> = {
  good: "text-brand-700 dark:text-brand-300",
  fair: "text-warn-600 dark:text-warn-400",
  poor: "text-danger-600 dark:text-danger-400",
};

/** Mesmas cores com `!`, para vencer a cor padrão do IconButton da doca. */
export const CONNECTION_QUALITY_ICON: Record<ConnectionQuality, string> = {
  good: "!text-brand-600 dark:!text-brand-300",
  fair: "!text-warn-600 dark:!text-warn-400",
  poor: "!text-danger-600 dark:!text-danger-400",
};

/** Quantas das quatro barras acendem por qualidade. */
const SIGNAL_BARS_LIT: Record<ConnectionQuality, number> = { good: 4, fair: 2, poor: 1 };

/** Sinal da chamada na doca: quatro barras que acendem pela qualidade, na cor do token do estado (currentColor).
 *  As apagadas ficam no mesmo tom com pouca opacidade; a troca anima só a opacidade. */
export function SignalBars({ quality, className = "" }: { quality: ConnectionQuality; className?: string }) {
  const lit = SIGNAL_BARS_LIT[quality];
  return <svg className={className} viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
    {[5, 8.5, 12, 15.5].map((height, index) => <rect key={height} x={2 + index * 4.5} y={17.5 - height} width="3" height={height} rx="1" className={`transition-opacity duration-220 ease-out ${index < lit ? "opacity-100" : "opacity-25"}`} />)}
  </svg>;
}

/** Janela do gráfico: os últimos 5 minutos. */
export const PING_HISTORY_MS = 5 * 60 * 1000;

const STATUS_LABELS: Record<VoiceConnectionStats["status"], string> = { connected: "Conectada", degraded: "Instável", recovering: "Reconectando", failed: "Falhou", connecting: "Conectando", offline: "Offline", waiting: "Aguardando" };
const ROUTE_LABELS: Record<VoiceConnectionStats["route"], string> = { relay: "TURN", direct: "P2P direta", mixed: "P2P + TURN", unknown: "—" };
const PEER_STATUS_LABELS = { connecting: "Conectando", recovering: "Reconectando", failed: "Falhou" } as const;
/** Duração aproximada do teste (room-client: pings + sessão SFU + 7 s de envio), só para a barra de progresso. */
const CONNECTION_TEST_ESTIMATE_MS = 10_000;

/** Teto do eixo em degraus redondos (50, 100, 150…) com folga acima do maior ping. */
export function pingAxisMax(samples: PingSample[]): number {
  const highest = Math.max(0, ...samples.map((sample) => sample.latencyMs ?? 0));
  return Math.max(50, Math.ceil((highest * 1.15) / 50) * 50);
}

export function averagePing(samples: PingSample[]): number | null {
  const values = samples.map((sample) => sample.latencyMs).filter((value): value is number => value != null);
  return values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : null;
}

// Geometria do gráfico (viewBox): área de plotagem à direita dos rótulos do eixo.
const W = 256, H = 104, LEFT = 40, TOP = 8, BOTTOM = 8;

function PingChart({ samples, now }: { samples: PingSample[]; now: number }) {
  const max = pingAxisMax(samples);
  const x = (at: number) => LEFT + ((at - (now - PING_HISTORY_MS)) / PING_HISTORY_MS) * (W - LEFT);
  const y = (ms: number) => TOP + (1 - ms / max) * (H - TOP - BOTTOM);
  // Amostra sem medida quebra a linha, em vez de ligar dois trechos por cima do buraco.
  const segments: PingSample[][] = [];
  for (const sample of samples) {
    if (sample.latencyMs == null) { if (segments.at(-1)?.length) segments.push([]); continue; }
    if (!segments.length) segments.push([]);
    segments.at(-1)!.push(sample);
  }
  const lines = segments.filter((segment) => segment.length).map((segment) => segment.map((sample) => `${x(sample.at).toFixed(1)},${y(sample.latencyMs!).toFixed(1)}`).join(" "));
  const last = [...samples].reverse().find((sample) => sample.latencyMs != null);
  return (
    <svg className="block h-auto w-full" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Histórico de ping dos últimos 5 minutos, escala até ${max} ms`}>
      {[max, max / 2, 0].map((value) => <g key={value}>
        <line x1={LEFT} x2={W} y1={y(value)} y2={y(value)} className="stroke-stone-200 dark:stroke-white/10" strokeWidth="1" strokeDasharray={value ? "3 3" : undefined} />
        <text x={LEFT - 6} y={y(value)} dy="0.32em" textAnchor="end" className="fill-stone-400 text-xs tabular-nums dark:fill-stone-500">{value} ms</text>
      </g>)}
      {lines.map((points, index) => <polyline key={index} points={points} fill="none" className="stroke-brand-500 dark:stroke-brand-400" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />)}
      {last && <circle cx={x(last.at)} cy={y(last.latencyMs!)} r="3" className="fill-brand-500 dark:fill-brand-400" />}
    </svg>
  );
}

const ms = (value: number | null | undefined) => value == null ? "—" : `${Math.round(value)} ms`;
const SECTION_CLASS = "border-t border-stone-200 px-4 py-2.5 text-xs/4 dark:border-stone-800";
const SECTION_TITLE_CLASS = "mb-1.5 block text-xs font-semibold text-stone-500 dark:text-stone-400";
const ROW_CLASS = "flex justify-between gap-3";
const LABEL_CLASS = "shrink-0 text-stone-500 dark:text-stone-400";

/* Popover "Conexão de voz": gráfico do ping no topo,
   ping médio / último ping / perda de pacotes logo abaixo; depois, de onde
   vem a latência (voz P2P, SFU, servidor), cada pessoa da malha com o seu
   ping e rota (pior primeiro), a transmissão própria quando houver e o
   "Testar conexão". */
export function ConnectionStatsPopover({ stats, loading, samples, now, onClose, onRetry, onRunTest, onCopyDiagnostics }: { stats: VoiceConnectionStats | null; loading: boolean; samples: PingSample[]; now: number; onClose(): void; onRetry(): void; onRunTest(): Promise<ConnectionTestResult> | undefined; onCopyDiagnostics(): Promise<string> | undefined }) {
  const average = averagePing(samples);
  const statusTone = stats?.status === "connected" ? "text-brand-700 dark:text-brand-300" : stats?.status === "failed" ? "text-danger-600 dark:text-danger-400" : "text-warn-700 dark:text-warn-300";
  const peers = sortPeersByQuality(stats?.perPeer ?? []);
  const voice = summarizeVoiceRtt(peers);
  const spread = pingSpreadMessage(peers);
  const transmission = stats?.transmission ?? null;
  return (
    <div className="connection-stats-popover absolute bottom-full left-2 z-[600] animate-menu-in origin-bottom-left mb-2 max-h-[calc(100dvh-7rem)] w-80 max-w-[calc(100vw-5.5rem)] overflow-y-auto overscroll-contain rounded-lg border border-stone-200 bg-white text-stone-900 shadow-2xl dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100" role="dialog" aria-label="Estatísticas da conexão">
      <header className="flex items-center justify-between px-4 pb-1 pt-3">
        <b className={`text-sm font-semibold ${statusTone}`}>{loading && !stats ? "Medindo conexão…" : `Voz ${STATUS_LABELS[stats?.status ?? "waiting"].toLowerCase()}`}</b>
        <button type="button" onClick={onClose} aria-label="Fechar estatísticas" className="grid h-6 w-6 place-items-center rounded text-stone-400 hover:bg-stone-100 hover:text-stone-700 dark:hover:bg-white/5 dark:hover:text-stone-200"><RiCloseFill className="h-4 w-4" /></button>
      </header>
      <div className="px-3 pt-1"><PingChart samples={samples} now={now} /></div>
      <dl className="grid gap-1 px-4 pb-3 pt-2 text-sm/5">
        <div className={ROW_CLASS}><dt className={LABEL_CLASS}>Ping médio</dt><dd className="font-semibold tabular-nums">{average == null ? "—" : `${average} ms`}</dd></div>
        <div className={ROW_CLASS}><dt className={LABEL_CLASS}>Último ping</dt><dd className="font-semibold tabular-nums">{ms(stats?.latencyMs)}</dd></div>
        <div className={ROW_CLASS}><dt className={LABEL_CLASS}>Perda de pacotes</dt><dd className="font-semibold tabular-nums">{stats?.packetLossPercent == null ? "—" : `${stats.packetLossPercent.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} %`}</dd></div>
      </dl>
      {spread && <p className={`-mt-1 px-4 pb-3 text-xs/4 ${CONNECTION_QUALITY_TEXT[linkQuality(voice.worst?.rttMs ?? null, voice.worst?.lossPercent ?? null)]}`} role="status">{spread}</p>}
      <div className={SECTION_CLASS}>
        <small className={SECTION_TITLE_CLASS}>Latência</small>
        <dl className="grid gap-1">
          <div className={ROW_CLASS}><dt className={LABEL_CLASS}>Voz (P2P)</dt><dd className="truncate tabular-nums">{voice.averageMs == null ? "—" : <>média {voice.averageMs} ms{peers.length > 1 && voice.worst && <> · pior <span className={`font-semibold ${CONNECTION_QUALITY_TEXT[linkQuality(voice.worst.rttMs, voice.worst.lossPercent)]}`}>{voice.worst.rttMs} ms</span></>}</>}</dd></div>
          <div className={ROW_CLASS}><dt className={LABEL_CLASS}>Transmissão (SFU)</dt><dd className="truncate tabular-nums">{stats?.sfu ? `${ms(stats.sfu.rttMs)} · ${[stats.sfu.publishing && "enviando", stats.sfu.watching && "assistindo"].filter(Boolean).join(" e ")}` : <span className="text-stone-400 dark:text-stone-500">sem uso agora</span>}</dd></div>
          <div className={ROW_CLASS}><dt className={LABEL_CLASS}>Servidor</dt><dd className="tabular-nums">{ms(stats?.serverRttMs)}</dd></div>
        </dl>
      </div>
      {peers.length > 0 && <div className={SECTION_CLASS}>
        <small className={SECTION_TITLE_CLASS}>Por pessoa</small>
        <ul className="space-y-1.5">{peers.map((peer) => {
          const quality = peer.status === "connected" ? linkQuality(peer.rttMs, peer.lossPercent) : peer.status === "failed" ? "poor" : "fair";
          return <li key={peer.userId} className="flex items-start justify-between gap-3">
            <span className="min-w-0"><span className="block truncate text-sm/5 text-stone-800 dark:text-stone-100">{peer.displayName}</span><span className="block truncate text-stone-500 dark:text-stone-400">{peer.route ? ROUTE_TYPE_LABELS[peer.route] : "Rota desconhecida"}</span></span>
            <span className="shrink-0 text-right"><b className={`block text-sm/5 font-semibold tabular-nums ${CONNECTION_QUALITY_TEXT[quality]}`}>{peer.status === "connected" ? ms(peer.rttMs) : PEER_STATUS_LABELS[peer.status]}</b><span className="block tabular-nums text-stone-500 dark:text-stone-400">perda {peer.lossPercent == null ? "—" : `${peer.lossPercent.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} %`} · jitter {ms(peer.jitterMs)}</span></span>
          </li>;
        })}</ul>
      </div>}
      {transmission && <div className={SECTION_CLASS}>
        <small className={SECTION_TITLE_CLASS}>Sua transmissão</small>
        {transmission.saturating && <p className="mb-2 flex gap-2 rounded-md bg-warn-50 p-2 text-warn-800 dark:bg-warn-950/30 dark:text-warn-200" role="alert"><RiAlertFill className="mt-px h-4 w-4 shrink-0" /><span><b className="block font-semibold">Sua transmissão pode estar saturando seu upload.</b>O ping da voz subiu enquanto você transmite. O Dispeak está baixando a taxa da tela para a voz passar na frente.</span></p>}
        <dl className="grid gap-1">
          <div className={ROW_CLASS}><dt className={LABEL_CLASS}>Envio{transmission.viaSfu ? "" : " (por pessoa)"}</dt><dd className="tabular-nums">{transmission.sendKbps == null ? "—" : formatKbps(transmission.sendKbps)}</dd></div>
          <div className={ROW_CLASS}><dt className={LABEL_CLASS}>Limitação</dt><dd className="truncate">{transmission.limitation ? QUALITY_LIMITATION_TEXT[transmission.limitation] ?? transmission.limitation : "—"}</dd></div>
          {transmission.availableKbps != null && <div className={ROW_CLASS}><dt className={LABEL_CLASS}>Upload estimado</dt><dd className="tabular-nums">{formatKbps(transmission.availableKbps)}</dd></div>}
          <div className={ROW_CLASS}><dt className={LABEL_CLASS}>Teto automático</dt><dd className="truncate tabular-nums">{transmission.ceilingKbps == null ? "Livre" : `${formatKbps(transmission.ceilingKbps)}${transmission.ceilingReason ? ` · ${CEILING_REASON_LABELS[transmission.ceilingReason]}` : ""}`}</dd></div>
        </dl>
      </div>}
      <dl className={`grid gap-1 ${SECTION_CLASS}`}>
        <div className={ROW_CLASS}><dt className={LABEL_CLASS}>Jitter</dt><dd className="tabular-nums">{ms(stats?.jitterMs)}</dd></div>
        <div className={ROW_CLASS}><dt className={LABEL_CLASS}>Rota</dt><dd className="truncate">{ROUTE_LABELS[stats?.route ?? "unknown"]}{stats?.protocol ? ` · ${stats.protocol}` : ""}</dd></div>
        <div className={ROW_CLASS}><dt className={LABEL_CLASS}>Supressão de ruído</dt><dd className="truncate">{stats?.suppression ?? "—"}</dd></div>
      </dl>
      <ConnectionTestPanel onRunTest={onRunTest} />
      <DiagnosticsCopyPanel onCopy={onCopyDiagnostics} />
      {stats?.status === "failed" && <div className="border-t border-stone-200 px-4 py-3 dark:border-stone-800"><Button size="sm" className="w-full" onClick={onRetry}>Tentar novamente</Button></div>}
    </div>
  );
}

/* "Testar conexão": roda no RoomClient (~10 s) e mostra o resultado com uma recomendação em linguagem simples. O
   estado fica aqui: fechar o popover no meio descarta só a exibição (o teste termina e limpa a sessão sozinho). */
function ConnectionTestPanel({ onRunTest }: { onRunTest(): Promise<ConnectionTestResult> | undefined }) {
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [result, setResult] = useState<ConnectionTestResult | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (startedAt === null) return;
    let active = true;
    const interval = window.setInterval(() => { if (active) setElapsed(Date.now() - startedAt); }, 250);
    return () => { active = false; window.clearInterval(interval); };
  }, [startedAt]);
  async function run() {
    const pending = onRunTest();
    if (!pending) { setFailed(true); return; }
    setFailed(false);
    setResult(null);
    setElapsed(0);
    setStartedAt(Date.now());
    try { setResult(await pending); } catch { setFailed(true); }
    finally { setStartedAt(null); }
  }
  const running = startedAt !== null;
  const advice = result ? connectionTestAdvice(result) : null;
  const progress = Math.min(95, Math.round((elapsed / CONNECTION_TEST_ESTIMATE_MS) * 100));
  return (
    <div className={SECTION_CLASS}>
      <Button size="sm" className="w-full" disabled={running} onClick={() => void run()}><RiSpeedUpFill className="h-4 w-4" />{running ? `Testando… ${Math.max(1, Math.ceil((CONNECTION_TEST_ESTIMATE_MS - elapsed) / 1000))} s` : result ? "Testar de novo" : "Testar conexão"}</Button>
      {running && <div className="mt-2 h-1 overflow-hidden rounded-full bg-stone-200 dark:bg-stone-800" role="progressbar" aria-label="Progresso do teste de conexão" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}><div className="h-full origin-left rounded-full bg-brand-500 transition-transform duration-220 ease-out dark:bg-brand-400" style={{ transform: `scaleX(${progress / 100})` }} /></div>}
      {!running && !result && !failed && <p className="mt-1.5 text-stone-500 dark:text-stone-400">Mede ping, upload e rota em uns 10 s. Bom antes de transmitir; durante o teste a sua voz pode atrasar um pouco.</p>}
      {failed && <p className="mt-1.5 text-danger-600 dark:text-danger-400" role="alert">Não deu para testar agora. Confira se a voz está conectada e tente de novo.</p>}
      {result && advice && <div className="mt-2" aria-live="polite">
        <b className={`block text-sm/5 font-semibold ${CONNECTION_QUALITY_TEXT[advice.tone]}`}>{advice.headline}</b>
        <dl className="mt-1.5 grid gap-1">
          <div className={ROW_CLASS}><dt className={LABEL_CLASS}>Servidor</dt><dd className="tabular-nums">{ms(result.serverRttMs)}</dd></div>
          <div className={ROW_CLASS}><dt className={LABEL_CLASS}>SFU (transmissão)</dt><dd className="tabular-nums">{ms(result.sfuRttMs)}</dd></div>
          <div className={ROW_CLASS}><dt className={LABEL_CLASS}>Upload{result.uploadSource === "transmission" ? " (pela transmissão)" : ""}</dt><dd className="tabular-nums">{result.uploadKbps == null ? "—" : `${result.uploadAtLeast ? "pelo menos " : ""}${formatKbps(result.uploadKbps)}`}</dd></div>
          {result.bloatMs != null && <div className={ROW_CLASS}><dt className={LABEL_CLASS}>Ping com upload cheio</dt><dd className="tabular-nums">+{Math.round(result.bloatMs)} ms</dd></div>}
          <div className={ROW_CLASS}><dt className={LABEL_CLASS}>Rota da voz</dt><dd className="truncate">{result.route ? ROUTE_TYPE_LABELS[result.route] : "—"}</dd></div>
        </dl>
        {advice.tips.length > 0 && <ul className="mt-2 list-disc space-y-1 pl-4 text-stone-600 dark:text-stone-300">{advice.tips.map((tip) => <li key={tip}>{tip}</li>)}</ul>}
      </div>}
    </div>
  );
}

/* "Copiar diagnóstico": o relatório de room-client/diagnostics-report.ts (números do getStats, sem IP, nome nem
   conteúdo) vai para a área de transferência, para colar num relato de bug. Nada é enviado sozinho. */
function DiagnosticsCopyPanel({ onCopy }: { onCopy(): Promise<string> | undefined }) {
  const [state, setState] = useState<"idle" | "copying" | "copied" | "failed">("idle");
  async function copy() {
    const pending = onCopy();
    if (!pending) { setState("failed"); return; }
    setState("copying");
    try {
      await navigator.clipboard.writeText(await pending);
      setState("copied");
    } catch { setState("failed"); }
  }
  return (
    <div className={SECTION_CLASS}>
      <Button size="sm" variant="ghost" className="w-full" disabled={state === "copying"} onClick={() => void copy()}><RiFileCopyFill className="h-4 w-4" />{state === "copied" ? "Diagnóstico copiado" : "Copiar diagnóstico técnico"}</Button>
      <p className={`mt-1.5 ${state === "failed" ? "text-danger-600 dark:text-danger-400" : "text-stone-500 dark:text-stone-400"}`} role={state === "failed" ? "alert" : undefined}>{state === "failed" ? "Não deu para copiar. Confira se a voz está conectada e tente de novo." : "Números da conexão para anexar a um relato de problema. Sem nomes, endereços nem áudio."}</p>
    </div>
  );
}
