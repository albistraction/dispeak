/* Logo do Concord. A perninha de baixo é tinta quase preta (#2A2A25): sobre superfície escura
   (stone-800 do tema escuro, brand-700) ela some e o logo parece ter só duas. Sobre fundo escuro
   entra a variante com essa perninha em tinta clara (public/concord-mark-dark.png).
   surface="auto" segue o tema da página ([data-theme]); "dark" é para superfície que é escura
   nos dois temas. Sem hook: também serve no layout (server component). */
export function BrandMark({ className = "", surface = "auto" }: { className?: string; surface?: "auto" | "dark" }) {
  if (surface === "dark") return <img src="/concord-mark-dark.png" alt="" className={`object-contain ${className}`} />;
  return <>
    <img src="/concord-mark.png" alt="" className={`object-contain dark:hidden ${className}`} />
    <img src="/concord-mark-dark.png" alt="" className={`hidden object-contain dark:block ${className}`} />
  </>;
}
