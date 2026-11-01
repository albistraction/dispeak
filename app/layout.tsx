import type { Metadata } from "next";
import { configFromEnv, RUNTIME_CONFIG_META, serializeRuntimeConfig } from "./runtime-config";
import { TooltipProvider } from "./ui/tooltip-provider";
import "./globals.css";

// Renderizado a cada requisição: a meta concord-config reflete API_URL/MEDIA_CDN_URL do processo em execução,
// nunca um valor congelado no build (ADR 0002).
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const title = "Concord — voz, tela e conversa entre amigos";
  const description = "Sala privada sem analytics, com voz WebRTC, chat P2P, votação de pausa e compartilhamento 1080p a 30 fps com áudio.";
  return {
    title,
    description,
    icons: { icon: "/concord-mark.png", shortcut: "/concord-mark.png" },
    openGraph: { title, description, type: "website", locale: "pt_BR" },
    twitter: { card: "summary_large_image", title, description },
  };
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR">
      <head>
        <meta name={RUNTIME_CONFIG_META} content={serializeRuntimeConfig(configFromEnv(process.env))} />
      </head>
      <body>
        {/* Splash estático (puro HTML/CSS) visível no primeiro paint, antes do JS
            do cliente carregar. app/page.tsx remove este nó assim que monta. */}
        <div id="boot-splash" className="boot-splash" aria-hidden="true">
          <img src="/concord-mark.png" alt="" className="h-14 w-14 animate-brand-breathe object-contain" />
        </div>
        {children}
        <TooltipProvider />
      </body>
    </html>
  );
}
