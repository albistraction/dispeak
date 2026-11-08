"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { STREAM_DEBUG_POLL_MS, computeStreamRates, formatStreamStats, readVideoStats, type StreamStatsSnapshot, type StreamStatsView } from "./stream-stats";
import { SCREEN_BOTTLENECK_LABELS, type ScreenBottleneck } from "./stream-health";
import { formatKbps } from "./network-diagnostics";
import { CEILING_REASON_LABELS, type CeilingReason } from "./voice-priority";

/** Painel de depuração por cima do vídeo da transmissão (só administradores — quem decide é room-client.tsx). Lê o getStats() da faixa a cada 1 s enquanto estiver montado.
 *  `bottleneck` (só quando é a minha tela): o gargalo estável que room-client calcula no reajuste da transmissão (null = nenhum).
 *  `ceiling` (idem): o teto automático de bitrate (prioridade da voz / upload) e o motivo; null = sem teto. */
export function StreamDebugOverlay({ track, getReport, bottleneck, ceiling }: { track: MediaStreamTrack; getReport: (track: MediaStreamTrack) => Promise<RTCStatsReport | null>; bottleneck?: ScreenBottleneck | null; ceiling?: { kbps: number; reason: CeilingReason } | null }) {
  const [view, setView] = useState<StreamStatsView | null>(null);
  const [missing, setMissing] = useState(false);
  const readReport = useEffectEvent((target: MediaStreamTrack) => getReport(target));
  useEffect(() => {
    let active = true;
    let previous: StreamStatsSnapshot | null = null;
    const tick = async () => {
      const report = await readReport(track).catch(() => null);
      if (!active) return;
      const snapshot = report ? readVideoStats(report.values()) : null;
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
  if (view?.direction === "outbound" && bottleneck !== undefined) rows.push({ label: "Gargalo", value: bottleneck ? SCREEN_BOTTLENECK_LABELS[bottleneck] : "nenhum" });
  if (view?.direction === "outbound" && ceiling !== undefined) rows.push({ label: "Teto auto", value: ceiling ? `${formatKbps(ceiling.kbps)} · ${CEILING_REASON_LABELS[ceiling.reason]}` : "livre" });
  return (
    <aside className="stream-debug-overlay pointer-events-none absolute right-3 top-14 z-[6] w-56 rounded-lg border border-white/10 bg-black/75 px-3 py-2 font-mono text-[11px] leading-4 text-stone-100 shadow-lg backdrop-blur" aria-label="Depuração da transmissão">
      <p className="mb-1 font-sans text-[10px] font-bold uppercase tracking-wide text-brand-300">Depuração · {view?.direction === "outbound" ? "envio" : view ? "recepção" : "…"}</p>
      {missing && !view ? <p className="text-stone-400">Sem estatísticas para esta faixa ainda.</p>
        : <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">{rows.map((row) => <div className="contents" key={row.label}><dt className="text-stone-400">{row.label}</dt><dd className="text-right tabular-nums">{row.value}</dd></div>)}</dl>}
    </aside>
  );
}
