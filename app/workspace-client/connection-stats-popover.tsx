"use client";

import { RiCloseFill } from "@remixicon/react";
import type { VoiceConnectionStats } from "../room-client";
import { Button } from "../ui";

/** Uma amostra do ping da chamada (`latencyMs` nulo = sem medida naquele instante). */
export type PingSample = { at: number; latencyMs: number | null; packetLossPercent: number | null; status?: VoiceConnectionStats["status"] | null };

export type ConnectionQuality = "good" | "fair" | "poor";

/** Qualidade da voz como o Discord sinaliza no ícone: ping até 250 ms (e perda
    baixa) é bom, até 500 ms é instável (amarelo), acima disso ou com a
    conexão falhando/reconectando é ruim (vermelho). */
export function connectionQuality(sample: PingSample | undefined): ConnectionQuality {
  if (!sample) return "good";
  if (sample.status === "failed" || sample.status === "offline") return "poor";
  if (sample.status === "recovering" || sample.status === "connecting" || sample.status === "degraded") return "fair";
  const latency = sample.latencyMs ?? 0, loss = sample.packetLossPercent ?? 0;
  if (latency > 500 || loss >= 10) return "poor";
  if (latency > 250 || loss >= 3) return "fair";
  return "good";
}

/** Cor do ícone de sinal e do rótulo "Voz conectada" por qualidade (tokens do Concord). */
export const CONNECTION_QUALITY_TEXT: Record<ConnectionQuality, string> = {
  good: "text-brand-700 dark:text-brand-300",
  fair: "text-amber-600 dark:text-amber-400",
  poor: "text-red-600 dark:text-red-400",
};

/** Mesmas cores com `!`, para vencer a cor padrão do IconButton da doca. */
export const CONNECTION_QUALITY_ICON: Record<ConnectionQuality, string> = {
  good: "!text-brand-600 dark:!text-brand-300",
  fair: "!text-amber-600 dark:!text-amber-400",
  poor: "!text-red-600 dark:!text-red-400",
};

/** Janela do gráfico: os últimos 5 minutos, como no histórico de ping do Discord. */
export const PING_HISTORY_MS = 5 * 60 * 1000;

const STATUS_LABELS: Record<VoiceConnectionStats["status"], string> = { connected: "Conectada", degraded: "Instável", recovering: "Reconectando", failed: "Falhou", connecting: "Conectando", offline: "Offline", waiting: "Aguardando" };
const ROUTE_LABELS: Record<VoiceConnectionStats["route"], string> = { relay: "TURN", direct: "P2P direta", mixed: "P2P + TURN", unknown: "—" };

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
        <text x={LEFT - 6} y={y(value)} dy="0.32em" textAnchor="end" className="fill-stone-400 text-[10px] tabular-nums dark:fill-stone-500">{value} ms</text>
      </g>)}
      {lines.map((points, index) => <polyline key={index} points={points} fill="none" className="stroke-brand-500 dark:stroke-brand-400" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />)}
      {last && <circle cx={x(last.at)} cy={y(last.latencyMs!)} r="3" className="fill-brand-500 dark:fill-brand-400" />}
    </svg>
  );
}

/* Popover "Conexão de voz" no estilo do Discord: gráfico do ping no topo,
   ping médio / último ping / perda de pacotes logo abaixo, e os detalhes
   próprios do Concord (estado, rota, jitter, supressão) numa lista compacta. */
export function ConnectionStatsPopover({ stats, loading, samples, now, onClose, onRetry }: { stats: VoiceConnectionStats | null; loading: boolean; samples: PingSample[]; now: number; onClose(): void; onRetry(): void }) {
  const average = averagePing(samples);
  const statusTone = stats?.status === "connected" ? "text-brand-700 dark:text-brand-300" : stats?.status === "failed" ? "text-red-600 dark:text-red-400" : "text-amber-700 dark:text-amber-300";
  const peersWithIssues = stats?.perPeer.filter((peer) => peer.status !== "connected") ?? [];
  return (
    <div className="connection-stats-popover absolute bottom-full left-2 z-[600] mb-2 w-[288px] max-w-[calc(100vw-5.5rem)] overflow-hidden rounded-lg border border-stone-200 bg-white text-stone-900 shadow-2xl dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100" role="dialog" aria-label="Estatísticas da conexão">
      <header className="flex items-center justify-between px-4 pb-1 pt-3">
        <b className={`text-sm font-semibold ${statusTone}`}>{loading && !stats ? "Medindo conexão…" : `Voz ${STATUS_LABELS[stats?.status ?? "waiting"].toLowerCase()}`}</b>
        <button type="button" onClick={onClose} aria-label="Fechar estatísticas" className="grid h-6 w-6 place-items-center rounded text-stone-400 hover:bg-stone-100 hover:text-stone-700 dark:hover:bg-white/5 dark:hover:text-stone-200"><RiCloseFill className="h-4 w-4" /></button>
      </header>
      <div className="px-3 pt-1"><PingChart samples={samples} now={now} /></div>
      <dl className="grid gap-1 px-4 pb-3 pt-2 text-sm/5">
        <div className="flex justify-between gap-3"><dt className="text-stone-500 dark:text-stone-400">Ping médio</dt><dd className="font-semibold tabular-nums">{average == null ? "—" : `${average} ms`}</dd></div>
        <div className="flex justify-between gap-3"><dt className="text-stone-500 dark:text-stone-400">Último ping</dt><dd className="font-semibold tabular-nums">{stats?.latencyMs == null ? "—" : `${stats.latencyMs} ms`}</dd></div>
        <div className="flex justify-between gap-3"><dt className="text-stone-500 dark:text-stone-400">Perda de pacotes</dt><dd className="font-semibold tabular-nums">{stats?.packetLossPercent == null ? "—" : `${stats.packetLossPercent.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} %`}</dd></div>
      </dl>
      <dl className="grid gap-1 border-t border-stone-200 px-4 py-2.5 text-xs/4 dark:border-stone-800">
        <div className="flex justify-between gap-3"><dt className="text-stone-500 dark:text-stone-400">Participantes</dt><dd className="tabular-nums">{stats?.peers ?? 0}</dd></div>
        <div className="flex justify-between gap-3"><dt className="text-stone-500 dark:text-stone-400">Jitter</dt><dd className="tabular-nums">{stats?.jitterMs == null ? "—" : `${stats.jitterMs} ms`}</dd></div>
        <div className="flex justify-between gap-3"><dt className="text-stone-500 dark:text-stone-400">Rota</dt><dd className="truncate">{ROUTE_LABELS[stats?.route ?? "unknown"]}{stats?.protocol ? ` · ${stats.protocol}` : ""}</dd></div>
        <div className="flex justify-between gap-3"><dt className="text-stone-500 dark:text-stone-400">Supressão de ruído</dt><dd className="truncate">{stats?.suppression ?? "—"}</dd></div>
      </dl>
      {peersWithIssues.length > 0 && <div className="border-t border-stone-200 px-4 py-2.5 text-xs dark:border-stone-800">
        <small className="mb-1.5 block text-stone-500 dark:text-stone-400">Participantes com problema</small>
        <ul className="space-y-1">{peersWithIssues.map((peer) => <li key={peer.userId} className="flex items-center justify-between gap-2"><span className="truncate">{peer.displayName}</span><b className={peer.status === "failed" ? "text-red-600 dark:text-red-400" : "text-amber-700 dark:text-amber-300"}>{peer.status === "failed" ? "Falhou" : peer.status === "recovering" ? "Reconectando" : "Conectando"}</b></li>)}</ul>
      </div>}
      {stats?.status === "failed" && <div className="border-t border-stone-200 px-4 py-3 dark:border-stone-800"><Button size="sm" className="w-full" onClick={onRetry}>Tentar novamente</Button></div>}
    </div>
  );
}
