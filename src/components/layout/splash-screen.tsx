"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { APP_NAME } from "@/lib/config";

/**
 * Animated launch screen: the wallet draws itself, a coin drops in and the app
 * name pops up, then it fades away on its own (pure CSS, so it never waits on
 * JavaScript or data). Tapping skips it. Decorative only, so it is hidden from
 * assistive technology.
 */
export function SplashScreen() {
  const t = useTranslations("app");
  const [skipped, setSkipped] = useState(false);
  if (skipped) return null;

  return (
    <div className="splash" aria-hidden onClick={() => setSkipped(true)} data-testid="splash">
      <div className="splash-glow" />
      <div className="splash-logo">
        <span className="splash-coin">$</span>
        <svg viewBox="0 0 512 512" width="104" height="104" className="splash-tile">
          <rect width="512" height="512" rx="112" fill="var(--primary, #4f46e5)" />
          <g
            fill="none"
            stroke="var(--primary-foreground, #fff)"
            strokeWidth="28"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path
              className="splash-wallet"
              pathLength={1}
              d="M136 184h220a40 40 0 0 1 40 40v128a40 40 0 0 1-40 40H156a40 40 0 0 1-40-40V164a40 40 0 0 1 40-40h176"
            />
            <circle className="splash-dot" cx="336" cy="288" r="10" fill="var(--primary-foreground, #fff)" />
          </g>
        </svg>
      </div>
      <p className="splash-name">{APP_NAME}</p>
      <p className="splash-tagline">{t("tagline")}</p>
      <div className="splash-dots">
        <span />
        <span />
        <span />
      </div>
    </div>
  );
}
