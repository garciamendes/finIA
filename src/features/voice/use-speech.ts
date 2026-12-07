"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

/** Minimal typing for the Web Speech API (not in lib.dom for every TS version). */
type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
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

export type SpeechError = "denied" | "no_speech" | "failed";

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
    () => recognitionCtor() !== null,
    () => false,
  );
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const current = useRef<Recognition | null>(null);
  const handlers = useRef({ onFinal, onError });
  useEffect(() => {
    handlers.current = { onFinal, onError };
  });

  const stop = useCallback(() => current.current?.stop(), []);

  const start = useCallback(() => {
    const Ctor = recognitionCtor();
    if (!Ctor || current.current) return;
    const rec = new Ctor();
    rec.lang = lang;
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    let finalText = "";
    let failed = false;
    rec.onresult = (event) => {
      let live = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i]!;
        if (result.isFinal) finalText += result[0].transcript;
        else live += result[0].transcript;
      }
      setInterim((finalText + live).trim());
    };
    rec.onerror = (event) => {
      failed = true;
      if (event.error === "aborted") return;
      handlers.current.onError(
        event.error === "not-allowed" || event.error === "service-not-allowed"
          ? "denied"
          : event.error === "no-speech"
            ? "no_speech"
            : "failed",
      );
    };
    rec.onend = () => {
      current.current = null;
      setListening(false);
      setInterim("");
      const text = finalText.trim();
      if (text) handlers.current.onFinal(text);
      else if (!failed) handlers.current.onError("no_speech");
    };
    current.current = rec;
    setListening(true);
    try {
      rec.start();
    } catch {
      current.current = null;
      setListening(false);
      handlers.current.onError("failed");
    }
  }, [lang]);

  useEffect(() => () => current.current?.abort(), []);

  return { supported, listening, interim, start, stop };
}
