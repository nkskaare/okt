import { useCallback, useEffect, useRef, useState } from "react";

const BARS = 48;

/** Browsers hide the microphone from pages that are neither on HTTPS nor on localhost. */
export const canListen = () => !!navigator.mediaDevices;

/** One voice message at a time, passed on with when the person began to speak. `levels` is how loud the microphone has been, newest last. */
export function useVoice(onMessage: (audio: Blob, startedAt: number) => void, onError: (message: string) => void) {
  const [levels, setLevels] = useState<number[] | null>(null);
  const stop = useRef<((send: boolean) => void) | null>(null);
  const callbacks = useRef({ onMessage, onError });
  callbacks.current = { onMessage, onError };

  const start = useCallback(async () => {
    if (stop.current) return;
    stop.current = () => {};
    try {
      if (!canListen()) throw new Error("The browser only allows the microphone over HTTPS or on localhost.");
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      let send = true;

      const context = new AudioContext();
      const analyser = context.createAnalyser();
      context.createMediaStreamSource(stream).connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      const meter = setInterval(() => {
        analyser.getFloatTimeDomainData(samples);
        const loudness = Math.sqrt(samples.reduce((sum, s) => sum + s * s, 0) / samples.length);
        setLevels((now) => [...(now ?? []).slice(1 - BARS), Math.min(1, loudness * 5)]);
      }, 80);

      recorder.ondataavailable = (e) => chunks.push(e.data);
      recorder.onstop = () => {
        clearInterval(meter);
        stream.getTracks().forEach((t) => t.stop());
        void context.close();
        stop.current = null;
        setLevels(null);
        if (send) callbacks.current.onMessage(new Blob(chunks, { type: recorder.mimeType || "audio/webm" }), startedAt);
      };
      stop.current = (wanted) => {
        send = wanted;
        if (recorder.state !== "inactive") recorder.stop();
      };
      setLevels([]);
      const startedAt = Date.now();
      recorder.start();
    } catch (e) {
      stop.current = null;
      const { name, message } = e as Error;
      callbacks.current.onError(name === "NotAllowedError" ? "The microphone is blocked. Allow it in the browser's settings for this page." : message);
    }
  }, []);
  useEffect(() => () => stop.current?.(false), []);

  return { levels, start, send: useCallback(() => stop.current?.(true), []), cancel: useCallback(() => stop.current?.(false), []) };
}
export const VOICE_BARS = BARS;
