"use client";

import { RiCloseFill, RiDownloadFill } from "@remixicon/react";
import { useEffect, useState } from "react";
import { apiUrl } from "../api-client";
import { ensureConcordDesktopBridge } from "../concord-desktop";
import { isNewerVersion, needsManualDesktopUpdate } from "./desktop-version";

type DesktopManifest = { version: string; downloadUrl: string };

const CHECK_INTERVAL_MS = 30 * 60 * 1000;
const VERSION_WAIT_MS = 10_000;

async function waitForDesktopVersion(): Promise<string> {
  const bridge = ensureConcordDesktopBridge();
  if (!bridge) return "";
  const deadline = Date.now() + VERSION_WAIT_MS;
  // As capabilities chegam por mensagem nativa logo depois do load; até lá getVersion() é "".
  while (!bridge.getVersion() && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 300));
  return bridge.getVersion();
}

/* Faixa "atualização disponível" do app desktop. Existe sobretudo para as
   instalações 0.7.40 (que se apresentam como 1.0.0): elas não têm o feed de
   atualização embutido, então o caminho delas é abrir o instalador novo no
   navegador — o app antigo manda qualquer link externo para o navegador padrão.
   O instalador do Velopack atualiza a instalação existente no lugar, mantendo o
   login. Versões novas também se atualizam sozinhas; a faixa só adianta. */
export function DesktopUpdateBanner() {
  const [update, setUpdate] = useState<DesktopManifest | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [opened, setOpened] = useState(false);

  useEffect(() => {
    if (!ensureConcordDesktopBridge()) return;
    let active = true;
    const check = async () => {
      try {
        const installed = await waitForDesktopVersion();
        // 1.0.3+ se atualiza sozinho ao abrir: a faixa do instalador só confundiria.
        if (!installed || !needsManualDesktopUpdate(installed)) return;
        const response = await fetch(`${apiUrl()}/api/desktop/manifest`, { cache: "no-store" });
        if (!response.ok) return;
        const manifest = (await response.json()) as DesktopManifest;
        if (active && manifest.downloadUrl?.startsWith("https://") && isNewerVersion(manifest.version, installed)) setUpdate(manifest);
      } catch { /* sem rede ou backend fora: tenta de novo no próximo ciclo */ }
    };
    void check();
    const interval = window.setInterval(() => void check(), CHECK_INTERVAL_MS);
    return () => { active = false; window.clearInterval(interval); };
  }, []);

  if (!update || dismissed) return null;
  return (
    <div className="desktop-update-banner relative flex h-8 shrink-0 items-center justify-center gap-3 bg-brand-600 px-10 text-sm/5 font-medium text-white dark:bg-brand-700" role="status">
      <span className="truncate">{opened ? "Abra o instalador baixado no navegador para concluir a atualização." : `Uma nova versão do Dispeak está disponível (${update.version}).`}</span>
      {!opened && <button type="button" className="inline-flex h-6 shrink-0 items-center gap-1.5 rounded-[4px] border border-white/70 px-2.5 text-xs font-semibold hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white" onClick={() => { window.open(update.downloadUrl, "_blank", "noopener"); setOpened(true); }}><RiDownloadFill className="h-3.5 w-3.5" aria-hidden="true" />Atualizar</button>}
      <button type="button" className="absolute right-2 inline-flex h-6 w-6 items-center justify-center rounded-[4px] hover:bg-white/15" aria-label="Dispensar aviso de atualização" data-tooltip="Dispensar" onClick={() => setDismissed(true)}><RiCloseFill className="h-4 w-4" /></button>
    </div>
  );
}
