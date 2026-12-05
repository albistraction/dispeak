import type { Metadata } from "next";
import { LEGACY_STORAGE_MIGRATION_SCRIPT } from "./legacy-storage";
import { configFromEnv, RUNTIME_CONFIG_META, serializeRuntimeConfig } from "./runtime-config";
import { TooltipProvider } from "./ui/tooltip-provider";
import "./globals.css";

// Renderizado a cada requisição: a meta dispeak-config reflete API_URL/MEDIA_CDN_URL do processo em execução,
// nunca um valor congelado no build (ADR 0002).
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const title = "Dispeak — voz, tela e conversa entre amigos";
  const description = "Sala privada sem analytics, com voz WebRTC, chat P2P, votação de pausa e compartilhamento 1080p a 30 fps com áudio.";
  return {
    title,
    description,
    // O PNG grande (1448×1086, não quadrado) era recusado como ícone de aba por alguns navegadores.
    // favicon.ico (16/32/48) cobre todos, inclusive quem só pede /favicon.ico; o SVG troca a
    // variante pelo tema do navegador onde há suporte; apple-touch-icon é o da tela inicial do iOS.
    icons: {
      icon: [{ url: "/favicon.ico?v=12", sizes: "48x48" }, { url: "/icon.svg?v=12", type: "image/svg+xml" }],
      shortcut: "/favicon.ico?v=12",
      apple: { url: "/apple-touch-icon.png?v=12", sizes: "180x180" },
    },
    openGraph: { title, description, type: "website", locale: "pt_BR" },
    twitter: { card: "summary_large_image", title, description },
  };
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR">
      <head>
        <meta name={RUNTIME_CONFIG_META} content={serializeRuntimeConfig(configFromEnv(process.env))} />
        {/* Antes de qualquer JS do cliente: preferências "concord-*" da marca antiga viram "dispeak-*" (app/legacy-storage.ts). */}
        <script dangerouslySetInnerHTML={{ __html: LEGACY_STORAGE_MIGRATION_SCRIPT }} />
      </head>
      <body>
        {/* Splash estático (puro HTML/CSS) visível no primeiro paint, antes do JS
            do cliente carregar. app/page.tsx remove este nó assim que monta. */}
        <div id="boot-splash" className="boot-splash" aria-hidden="true">
          {/* Antes do JS não existe [data-theme]: a variante segue prefers-color-scheme, como o fundo do splash. */}
          <picture>
            <source srcSet="/concord-mark-dark.png?v=12" media="(prefers-color-scheme: dark)" />
            <img src="/concord-mark.png?v=12" alt="" className="h-14 w-14 animate-brand-breathe object-contain" />
          </picture>
        </div>
        {children}
        <TooltipProvider />
      </body>
    </html>
  );
}
