import { useLayoutEffect, useRef, useState } from "react";
import type { Locale } from "./i18n";
import { ProviderRequestError } from "./provider-transport";
import { transcribeVoice } from "./voice-transcription";

const formats = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
type Phase = "idle" | "starting" | "recording" | "transcribing";
type Options = { enabled: boolean; chatId: string; locale: Locale; key: string; draft: string; onDraft: (text: string) => void; onNotice: (text: string) => void; input: React.RefObject<HTMLTextAreaElement | null> };

export function useVoiceInput(options: Options) {
  const latest = useRef(options);
  latest.current = options;
  const [phase, setPhase] = useState<Phase>("idle");
  const [seconds, setSeconds] = useState(0);
  const state = useRef<{ generation: number; stream?: MediaStream; recorder?: MediaRecorder; timer?: ReturnType<typeof setInterval>; abort?: AbortController }>({ generation: 0 });
  const supported = typeof window !== "undefined" && window.isSecureContext && Boolean(navigator.mediaDevices?.getUserMedia) && typeof MediaRecorder !== "undefined";

  function release() {
    const current = state.current;
    if (current.timer) clearInterval(current.timer);
    current.timer = undefined;
    current.stream?.getTracks().forEach((track) => track.stop());
    current.stream = undefined;
  }
  function cancel(update = true) {
    const current = state.current;
    current.generation++;
    current.abort?.abort();
    current.abort = undefined;
    const recorder = current.recorder;
    current.recorder = undefined;
    if (recorder && recorder.state !== "inactive") recorder.stop();
    release();
    if (update) { setPhase("idle"); setSeconds(0); }
  }
  useLayoutEffect(() => {
    setPhase("idle");
    setSeconds(0);
    const pagehide = () => cancel();
    window.addEventListener("pagehide", pagehide);
    return () => { window.removeEventListener("pagehide", pagehide); cancel(false); };
  }, [options.chatId]);

  useLayoutEffect(() => {
    if (!options.enabled) cancel();
  }, [options.enabled]);

  function stop() {
    const recorder = state.current.recorder;
    if (recorder?.state === "recording") {
      recorder.stop();
      release();
      setPhase("transcribing");
    }
  }
  async function start() {
    if (phase !== "idle") return;
    if (!latest.current.key) { latest.current.onNotice("Add or unlock an OpenAI key in Settings → AI providers to use voice input."); return; }
    const current = state.current;
    const generation = ++current.generation;
    const key = latest.current.key;
    const locale = latest.current.locale;
    setPhase("starting");
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch (error) {
      if (generation !== current.generation) return;
      setPhase("idle");
      latest.current.onNotice(error instanceof DOMException && (error.name === "NotFoundError" || error.name === "DevicesNotFoundError") ? "No microphone found." : "Microphone access was denied or unavailable.");
      return;
    }
    if (generation !== current.generation) { stream.getTracks().forEach((track) => track.stop()); return; }
    current.stream = stream;
    const type = formats.find((format) => MediaRecorder.isTypeSupported(format));
    let recorder: MediaRecorder;
    try {
      if (!type) throw new Error("No supported audio format");
      recorder = new MediaRecorder(stream, { mimeType: type });
      current.recorder = recorder;
      const chunks: Blob[] = [];
      recorder.addEventListener("dataavailable", (event) => { if (event.data.size) chunks.push(event.data); });
      recorder.addEventListener("error", () => {
        if (generation !== current.generation) return;
        cancel();
        latest.current.onNotice("Voice recording failed. Please try again.");
      });
      recorder.addEventListener("stop", () => {
        if (generation !== current.generation) return;
        current.recorder = undefined;
        release();
        const blob = new Blob(chunks, { type: recorder.mimeType || type });
        if (!blob.size) { setPhase("idle"); latest.current.onNotice("No speech was transcribed."); return; }
        const controller = new AbortController();
        current.abort = controller;
        setPhase("transcribing");
        void transcribeVoice(blob, key, locale, controller.signal).then((text) => {
          if (generation !== current.generation) return;
          if (!text) { latest.current.onNotice("No speech was transcribed."); return; }
          const { draft, onDraft, input } = latest.current;
          const result = draft + (draft && !/\s$/.test(draft) ? " " : "") + text;
          onDraft(result);
          requestAnimationFrame(() => {
            if (generation !== current.generation) return;
            input.current?.focus();
            input.current?.setSelectionRange(result.length, result.length);
          });
        }).catch((error: unknown) => {
          if (generation !== current.generation || controller.signal.aborted) return;
          latest.current.onNotice(error instanceof ProviderRequestError ? error.message : "Voice transcription failed. Please try again.");
        }).finally(() => {
          if (generation === current.generation) { current.abort = undefined; setPhase("idle"); }
        });
      });
      recorder.start();
      const started = Date.now();
      setSeconds(0);
      setPhase("recording");
      current.timer = setInterval(() => {
        const elapsed = Math.min(60, Math.floor((Date.now() - started) / 1000));
        setSeconds(elapsed);
        if (elapsed >= 60) stop();
      }, 250);
    } catch {
      cancel();
      latest.current.onNotice("Voice recording failed. Please try again.");
    }
  }
  return { supported, phase, seconds, start, stop, cancel };
}
