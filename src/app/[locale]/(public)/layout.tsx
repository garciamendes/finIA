import type { ReactNode } from "react";

export default function PublicLayout({ children }: { children: ReactNode }) {
  return (
    <main
      id="main"
      className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-8 pt-[calc(var(--safe-top)+2rem)] px-safe pb-[calc(var(--safe-bottom)+2rem)]"
    >
      {children}
    </main>
  );
}
