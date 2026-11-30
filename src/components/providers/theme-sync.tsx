"use client";

import { useTheme } from "next-themes";
import { useEffect } from "react";

/** Applies the theme saved in the profile when it differs from this device's. */
export function ThemeSync({ theme }: { theme: "light" | "dark" | "system" }) {
  const { theme: current, setTheme } = useTheme();
  useEffect(() => {
    if (current && current !== theme) setTheme(theme);
    // Only on first mount/profile change: user changes go through Settings.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme]);
  return null;
}
