"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

/** Minimal typing for the Web Speech API (not in lib.dom for every TS version). */
type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult:
    | ((event: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void)
    | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
type RecognitionCtor = new () => Recognition;

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const subscribe = () => () => {};

/**
 * The app installed on an iPhone or iPad Home Screen: WebKit exposes
 * `webkitSpeechRecognition` there but the service is not available (WebKit bug
 * 225298), so it aborts or never starts. The keyboard's dictation works.
 */
function iosInstalledApp(): boolean {
  if (typeof window === "undefined") return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  const ios = /iPad|iPhone|iPod/.test(nav.userAgent) || (nav.platform === "MacIntel" && nav.maxTouchPoints > 1);
  return ios && (nav.standalone === true || window.matchMedia?.("(display-mode: standalone)").matches === true);
}

/** Recognition that has not started after this long is treated as unavailable. */
const START_TIMEOUT_MS = 2_500;

/** `unavailable`: this browser or installed app cannot listen; the keyboard's dictation is the way. */
export type SpeechError = "denied" | "no_speech" | "failed" | "unavailable";

/**
 * Dictation through the browser's speech recognition (Safari and Chrome send
 * the audio to Apple/Google; nothing goes to our server). `onFinal` gets the
 * whole phrase once the user stops talking.
 */
export function useSpeech({
  lang,
  onFinal,
  onError,
}: {
  lang: string;
  onFinal: (text: string) => void;
  onError: (error: SpeechError) => void;
}) {
  const supported = useSyncExternalStore(
    subscribe,
    () => recognitionCtor() !== null && !iosInstalledApp(),
    () => false,
  );
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const current = useRef<Recognition | null>(null);
  const handlers = useRef({ onFinal, onError });
  useEffect(() => {
    handlers.current = { onFinal, onError };
  });

  const stopping = useRef(false);
  const stop = useCallback(() => {
    stopping.current = true;
    current.current?.stop();
  }, []);

  const start = useCallback(() => {
    const Ctor = recognitionCtor();
    if (current.current) return;
    if (!Ctor || iosInstalledApp()) {
      handlers.current.onError("unavailable");
      return;
    }
    stopping.current = false;
    const rec = new Ctor();
    rec.lang = lang;
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    let finalText = "";
    let lastHeard = "";
    let failed = false;
    let started = false;
    // Some browsers (iOS web views) never start and never say why: give up instead of hanging.
    const watchdog = setTimeout(() => {
      if (started || current.current !== rec) return;
      failed = true;
      rec.abort();
      handlers.current.onError("unavailable");
    }, START_TIMEOUT_MS);
    rec.onstart = () => {
      started = true;
    };
    rec.onresult = (event) => {
      started = true;
      let live = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i]!;
        if (result.isFinal) finalText += result[0].transcript;
        else live += result[0].transcript;
      }
      lastHeard = (finalText + live).trim();
      setInterim(lastHeard);
    };
    rec.onerror = (event) => {
      if (failed) return;
      failed = true;
      // Words already heard are still used when it ends (onend).
      if (lastHeard) return;
      // An abort the user did not ask for (Safari does this when the service is unavailable) is a failure too.
      if (event.error === "aborted" && stopping.current) return;
      handlers.current.onError(
        event.error === "not-allowed"
          ? "denied"
          : event.error === "service-not-allowed" || event.error === "aborted"
            ? "unavailable"
            : event.error === "no-speech"
              ? "no_speech"
              : "failed",
      );
    };
    rec.onend = () => {
      clearTimeout(watchdog);
      current.current = null;
      setListening(false);
      setInterim("");
      // Safari sometimes ends without marking the phrase final: use what was heard.
      const text = finalText.trim() || lastHeard;
      if (text) handlers.current.onFinal(text);
      else if (!failed) handlers.current.onError("no_speech");
    };
    current.current = rec;
    setListening(true);
    try {
      rec.start();
    } catch {
      clearTimeout(watchdog);
      current.current = null;
      setListening(false);
      handlers.current.onError("unavailable");
    }
  }, [lang]);

  useEffect(() => () => current.current?.abort(), []);

  return { supported, listening, interim, start, stop };
}
