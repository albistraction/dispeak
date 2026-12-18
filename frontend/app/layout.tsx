import type { Metadata } from "next";
import { headers } from "next/headers";
import { LEGACY_STORAGE_MIGRATION_SCRIPT } from "./legacy-storage";
import { configFromEnv, RUNTIME_CONFIG_META, serializeRuntimeConfig } from "./runtime-config";
import { TooltipProvider } from "./ui/tooltip-provider";
import "./globals.css";

// Renderizado a cada requisição: a meta dispeak-config reflete API_URL/MEDIA_CDN_URL do processo em execução,
// nunca um valor congelado no build (ADR 0002).
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const title = "Dispeak: assista junto com seus amigos, conversando por voz";
  const description = "Sala privada para grupos pequenos, com voz, chat, tela compartilhada e o vídeo no mesmo ponto para todos. A pausa é votada pela sala. Sem anúncio e sem analytics.";
  /* Prévia de compartilhamento: captura real da landing (public/og.png, 1200×630). URL absoluta a partir do host da
     requisição, porque os leitores de prévia não resolvem caminho relativo. */
  const headerStore = await headers();
  const host = headerStore.get("x-forwarded-host") ?? headerStore.get("host");
  const proto = headerStore.get("x-forwarded-proto") ?? (host?.startsWith("localhost") ? "http" : "https");
  const ogImage = host ? `${proto}://${host}/og.png` : "/og.png";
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
    openGraph: { title, description, type: "website", locale: "pt_BR", images: [{ url: ogImage, width: 1200, height: 630, alt: "A landing do Dispeak com a demonstração da votação de pausa" }] },
    twitter: { card: "summary_large_image", title, description, images: [ogImage] },
  };
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR">
      <head>
        {/* Cor da barra do navegador no celular: o fundo da página em cada tema (stone-50 / stone-900). */}
        <meta name="theme-color" content="#f8fbf9" media="(prefers-color-scheme: light)" />
        <meta name="theme-color" content="#0f0f12" media="(prefers-color-scheme: dark)" />
        <link rel="preload" href="/fonts/atkinson-hyperlegible-next-latin-wght-normal.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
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
