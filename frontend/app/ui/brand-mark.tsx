/* Logo do Concord. A perninha de baixo é tinta quase preta (#2A2A25): no stone-800 do tema escuro
   ela some e o logo parece ter só duas. No escuro entra public/concord-mark-dark.png, a mesma escala
   de verde-oliva subida de tom (a de baixo continua a mais escura, só que visível).
   Segue o tema da página ([data-theme]). Sem hook: também serve no layout (server component). */
export function BrandMark({ className = "" }: { className?: string }) {
  return <>
    <img src="/concord-mark.png?v=2" alt="" className={`object-contain dark:hidden ${className}`} />
    <img src="/concord-mark-dark.png?v=2" alt="" className={`hidden object-contain dark:block ${className}`} />
  </>;
}
