/* Logo do Concord: três barras inclinadas em degrau, com a curva no topo, nos três tons de verde-oliva. A mais escura
   (#2A2A25) some no stone-800 do tema escuro; ali entra public/concord-mark-dark.png, a mesma escala
   subida de tom. Segue o tema da página ([data-theme]). Sem hook: também serve no layout (server component). */
export function BrandMark({ className = "" }: { className?: string }) {
  return <>
    <img src="/concord-mark.png?v=12" alt="" className={`object-contain dark:hidden ${className}`} />
    <img src="/concord-mark-dark.png?v=12" alt="" className={`hidden object-contain dark:block ${className}`} />
  </>;
}
