import type { Metadata } from "next";
import { headers } from "next/headers";
import { TooltipProvider } from "./ui/tooltip-provider";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "localhost:3000";
  const protocol = requestHeaders.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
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
