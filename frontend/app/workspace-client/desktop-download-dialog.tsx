"use client";

import { RiComputerFill, RiDownloadFill, RiTerminalBoxFill } from "@remixicon/react";
import { useEscapeClose } from "../overlay-utils";
import { Badge, Button, Dialog } from "../ui";
import type { DesktopDownloadChoice, DesktopPlatform } from "./desktop-version";

const PLATFORM_INFO: Record<DesktopPlatform, { name: string; detail: string; Icon: typeof RiComputerFill }> = {
  windows: { name: "Windows", detail: "Windows 10 e 11. Instalador que se atualiza sozinho, com captura do som de um jogo só.", Icon: RiComputerFill },
  linux: { name: "Linux", detail: "Ubuntu, Nobara e outras distribuições. Precisa do Google Chrome ou do Chromium instalado.", Icon: RiTerminalBoxFill },
};

const LINUX_INSTALL = "tar xzf Dispeak-linux-x86_64.tar.gz\ncd Dispeak-linux-x86_64-*/\n./install.sh";

/** Modal do botão "Baixar o app" da barra de servidores: uma opção por sistema, a do sistema detectado primeiro. */
export function DesktopDownloadDialog({ open, onClose, choice }: { open: boolean; onClose(): void; choice: DesktopDownloadChoice }) {
  useEscapeClose(open, onClose);
  return (
    <Dialog open={open} onClose={onClose} title="Baixar o Dispeak" description="Escolha a versão para o seu computador." size="md">
      <ul className="flex flex-col gap-3 pb-2">
        {choice.options.map(({ platform, url }) => {
          const { name, detail, Icon } = PLATFORM_INFO[platform];
          const recommended = platform === choice.recommended;
          return (
            <li key={platform} className={`rounded-xl border p-4 ${recommended ? "border-brand-500/60 bg-brand-500/5 dark:border-brand-400/50 dark:bg-brand-400/10" : "border-stone-200 dark:border-stone-700"}`}>
              <div className="flex items-start gap-4">
                <span className="mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-200"><Icon className="h-5 w-5" aria-hidden /></span>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-base/5 font-semibold text-stone-900 dark:text-stone-50">
                    {name}
                    {recommended && <Badge tone="brand" className="px-2 py-1">Seu sistema</Badge>}
                  </p>
                  <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">{detail}</p>
                </div>
                <Button variant={recommended ? "primary" : "secondary"} className="shrink-0" onClick={() => window.open(url, "_blank", "noopener")} aria-label={`Baixar para ${name}`}>
                  <RiDownloadFill className="h-4 w-4" aria-hidden />
                  Baixar
                </Button>
              </div>
              {platform === "linux" && (
                <div className="mt-3 sm:pl-14">
                  <p className="text-sm text-stone-500 dark:text-stone-400">Depois de baixar, no terminal:</p>
                  <pre className="thin-scroll mt-1.5 overflow-x-auto rounded-lg bg-stone-100 px-3 py-2 font-mono text-[13px]/5 text-stone-800 dark:bg-stone-950 dark:text-stone-200">{LINUX_INSTALL}</pre>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </Dialog>
  );
}
