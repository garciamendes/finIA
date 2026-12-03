"use client";

import { SerwistProvider } from "@serwist/turbopack/react";
import { ThemeProvider } from "next-themes";
import type { ReactNode } from "react";
import { SplashScreen } from "@/components/layout/splash-screen";
import { Toaster } from "@/components/ui/sonner";

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    // reloadOnOnline is off: the offline queue syncs on the "online" event, and a
    // reload would throw away whatever the user is typing.
    <SerwistProvider swUrl="/serwist/sw.js" disable={process.env.NODE_ENV === "development"} reloadOnOnline={false}>
      <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
        {/* After ThemeProvider's own script, so the splash paints in the right theme. */}
        <SplashScreen />
        {children}
        <Toaster />
      </ThemeProvider>
    </SerwistProvider>
  );
}
