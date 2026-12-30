"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Button } from "../ui";
import type { E2eeCounters } from "./e2ee";
import { appendStreamLog, formatStreamLog, readStreamLogCounters, stepStreamLog, streamLogReaderIdle, type ScreenAudioSnapshot, type SharedAudioSnapshot, type StreamLogCounters, type StreamLogEntry } from "./stream-log";
import { STREAM_DEBUG_POLL_MS, computeStreamRates, formatStreamStats, readVideoStats, type StreamStatsSnapshot, type StreamStatsView } from "./stream-stats";
import { SCREEN_BOTTLENECK_LABELS, type ScreenBottleneck } from "./stream-health";
import { formatKbps } from "./network-diagnostics";
import { CEILING_REASON_LABELS, type CeilingReason } from "./voice-priority";

/** Painel de depuração por cima do vídeo da transmissão (para todos). Lê o getStats() da faixa a cada 1 s enquanto estiver montado
 *  e guarda um log por segundo (stream-log.ts): os segundos com problema saem no console (Concord: transmissão) e "Copiar log" copia tudo.
 *  `bottleneck` (só quando é a minha tela): o gargalo estável que room-client calcula no reajuste da transmissão (null = nenhum).
 *  `ceiling` (idem): o teto automático de bitrate (prioridade da voz / upload) e o motivo; null = sem teto. */
/*  `getScreenAudio` (tela de outra pessoa): o estado do som dela por segundo — campos `a*` de cada linha do log.
 *  `getSharedAudio` (minha tela): idem para o som que eu transmito. */
export function StreamDebugOverlay({ track, getReport, getE2eeStats, getScreenAudio, getSharedAudio, bottleneck, ceiling }: { track: MediaStreamTrack; getReport: (track: MediaStreamTrack) => Promise<RTCStatsReport | null>; getE2eeStats?: () => E2eeCounters | null; getScreenAudio?: () => Promise<ScreenAudioSnapshot | null>; getSharedAudio?: () => Promise<SharedAudioSnapshot | null>; bottleneck?: ScreenBottleneck | null; ceiling?: { kbps: number; reason: CeilingReason } | null }) {
  const [view, setView] = useState<StreamStatsView | null>(null);
  const [missing, setMissing] = useState(false);
  const [logSize, setLogSize] = useState({ seconds: 0, problems: 0 });
  const [copied, setCopied] = useState<"" | "ok" | "fail">("");
  const logRef = useRef<StreamLogEntry[]>([]);
  const lastCountersRef = useRef<StreamLogCounters | null>(null);
  const readReport = useEffectEvent((target: MediaStreamTrack) => getReport(target));
  const readE2ee = useEffectEvent(() => getE2eeStats?.() ?? null);
  // teto automático em vigor (só da minha tela) para a linha do log: o getStats não o conhece
  const readCeiling = useEffectEvent(() => ceiling?.kbps ?? null);
  const readScreenAudio = useEffectEvent(() => getScreenAudio ? getScreenAudio().catch(() => null) : Promise.resolve(undefined));
  const readSharedAudio = useEffectEvent(() => getSharedAudio ? getSharedAudio().catch(() => null) : Promise.resolve(undefined));
  useEffect(() => {
    let active = true;
    let previous: StreamStatsSnapshot | null = null;
    let reader = streamLogReaderIdle();
    logRef.current = []; // faixa nova, log novo (o contador da tela acompanha no próximo segundo)
    const tick = async () => {
      const [report, audio, sharedAudio] = await Promise.all([readReport(track).catch(() => null), readScreenAudio(), readSharedAudio()]);
      if (!active) return;
      const snapshot = report ? readVideoStats(report.values()) : null;
      const counters = report ? readStreamLogCounters(report.values(), readCeiling()) : null;
      if (counters) {
        // som da tela de outra pessoa (undefined = a fonte não tem: minha tela, webcam)
        const step = stepStreamLog(reader, counters, readE2ee(), audio, Date.now(), sharedAudio);
        reader = step.reader;
        const entry = step.entry;
        lastCountersRef.current = counters;
        if (entry) {
          const log = logRef.current;
          appendStreamLog(log, entry);
          if (entry.problem || entry.aProblem === true) console.debug("Concord: transmissão", JSON.stringify(entry));
          setLogSize({ seconds: log.length, problems: log.filter((item) => item.problem || item.aProblem === true).length });
        }
      }
      setMissing(!snapshot);
      if (!snapshot) return;
      setView(computeStreamRates(previous, snapshot));
      previous = snapshot;
    };
    void tick();
    const interval = window.setInterval(tick, STREAM_DEBUG_POLL_MS);
    return () => { active = false; window.clearInterval(interval); };
  }, [track]);
  // O frameRate das configurações da faixa é o teto negociado com a captura
  // (o que o navegador aceitou do pedido de 30/60), não o ritmo real.
  const requestedFps = track.getSettings().frameRate ?? null;
  const rows = view ? formatStreamStats(view, requestedFps) : [];
  async function copyLog() {
    const counters = lastCountersRef.current;
    const text = formatStreamLog(logRef.current, { userAgent: navigator.userAgent, codec: counters?.codec ?? null, implementation: counters?.implementation ?? null, hardware: counters?.hardware ?? null, requestedFps });
    try { await navigator.clipboard.writeText(text); setCopied("ok"); }
    catch { console.debug(`Concord: log da transmissão (a área de transferência recusou)\n${text}`); setCopied("fail"); }
    window.setTimeout(() => setCopied(""), 2500);
  }
  if (view?.direction === "outbound" && bottleneck !== undefined) rows.push({ label: "Gargalo", value: bottleneck ? SCREEN_BOTTLENECK_LABELS[bottleneck] : "nenhum" });
  if (view?.direction === "outbound" && ceiling !== undefined) rows.push({ label: "Teto auto", value: ceiling ? `${formatKbps(ceiling.kbps)} · ${CEILING_REASON_LABELS[ceiling.reason]}` : "livre" });
  return (
    <aside className="stream-debug-overlay pointer-events-none absolute right-3 top-14 z-[6] w-56 rounded-lg border border-white/10 bg-black/75 px-3 py-2 font-mono text-xs leading-4 text-stone-100 shadow-lg backdrop-blur" aria-label="Depuração da transmissão">
      <p className="mb-1 font-sans text-xs font-bold text-brand-300">Depuração · {view?.direction === "outbound" ? "envio" : view ? "recepção" : "…"}</p>
      {missing && !view ? <p className="text-stone-400">Sem estatísticas para esta faixa ainda.</p>
        : <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">{rows.map((row) => <div className="contents" key={row.label}><dt className="text-stone-400">{row.label}</dt><dd className="text-right tabular-nums">{row.value}</dd></div>)}</dl>}
      <div className="mt-2 flex items-center justify-between gap-2 font-sans">
        <span className="text-xs text-stone-400">Log: {logSize.seconds} s · {logSize.problems} com problema</span>
        <Button size="sm" className="pointer-events-auto" onClick={() => void copyLog()} disabled={logSize.seconds === 0}>{copied === "ok" ? "Copiado" : copied === "fail" ? "Veja o console" : "Copiar log"}</Button>
      </div>
    </aside>
  );
}
