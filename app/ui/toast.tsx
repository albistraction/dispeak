"use client";

export function Toast({ children }: { children: React.ReactNode }) {
  if (!children) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-6 z-[1200] flex justify-center px-4">
      <div className="pointer-events-auto max-w-[calc(100vw-2rem)] rounded-full bg-stone-900/95 px-4 py-2.5 text-xs font-medium text-white shadow-xl dark:bg-stone-100 dark:text-stone-900">{children}</div>
    </div>
  );
}
