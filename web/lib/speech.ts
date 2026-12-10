"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** Dictation with the browser's built-in speech recognition. Audio never reaches our servers. */
export function useDictation(onText: (text: string) => void) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const recognition = useRef<any>(null);
  const callback = useRef(onText);
  callback.current = onText;

  useEffect(() => {
    const Impl = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
    if (!Impl) return;
    setSupported(true);
    const r = new Impl();
    r.lang = navigator.language || "en-US";
    r.interimResults = true;
    r.continuous = false;
    r.onresult = (e: any) => {
      let text = "";
      for (const result of e.results) text += result[0].transcript;
      callback.current(text);
    };
    r.onend = () => setListening(false);
    r.onerror = () => setListening(false);
    recognition.current = r;
    return () => r.abort();
  }, []);

  const toggle = useCallback(() => {
    const r = recognition.current;
    if (!r) return;
    if (listening) return r.stop();
    try {
      r.start();
      setListening(true);
    } catch {}
  }, [listening]);

  return { supported, listening, toggle };
}
