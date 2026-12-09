import { useLayoutEffect, useRef, useState } from "react";
import type { Message, ProviderId } from "./types";
import { ProviderRequestError } from "./provider-transport";
import {
  buildLiveRequest,
  CONNECTION_FAILED,
  initialVoiceCallEvents,
  liveHttpError,
  reduceVoiceEvent,
  type VoiceCallEvents,
} from "./voice-call";

type Phase = "idle" | "connecting" | "live" | "ending";
type Options = {
  chatId: string;
  key: string;
  provider: ProviderId;
  messages: readonly Message[];
  onNotice: (text: string) => void;
  onTranscript: (
    chatId: string,
    parentId: string | null,
    events: VoiceCallEvents,
    seconds: number,
  ) => void;
};
type Call = {
  generation: number;
  phase: Phase;
  events: VoiceCallEvents;
  chatId: string;
  parentId: string | null;
  started: number;
  stream?: MediaStream;
  pc?: RTCPeerConnection;
  channel?: RTCDataChannel;
  audio?: HTMLAudioElement;
  context?: AudioContext;
  analyser?: AnalyserNode;
  timer?: ReturnType<typeof setInterval>;
  disconnect?: ReturnType<typeof setTimeout>;
  closeTimer?: ReturnType<typeof setTimeout>;
  abort?: AbortController;
};
export function useVoiceCall(options: Options) {
  const latest = useRef(options);
  latest.current = options;
  const call = useRef<Call>({
    generation: 0,
    phase: "idle",
    events: initialVoiceCallEvents(),
    chatId: "",
    parentId: null,
    started: 0,
  });
  const [phase, setPhase] = useState<Phase>("idle");
  const [seconds, setSeconds] = useState(0);
  const [remaining, setRemaining] = useState(600);
  const [turns, setTurns] = useState<VoiceCallEvents["turns"]>([]);
  const [muted, setMuted] = useState(false);
  const [level, setLevel] = useState(0);
  const supported =
    typeof window !== "undefined" &&
    window.isSecureContext &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof RTCPeerConnection !== "undefined";
  function release() {
    const c = call.current;
    if (c.phase === "idle") return;
    const elapsed = c.started ? Math.floor((Date.now() - c.started) / 1000) : 0;
    const transcript = c.events;
    c.generation++;
    c.phase = "idle";
    c.abort?.abort();
    if (c.timer) clearInterval(c.timer);
    if (c.disconnect) clearTimeout(c.disconnect);
    if (c.closeTimer) clearTimeout(c.closeTimer);
    c.channel?.close();
    c.pc?.close();
    c.stream?.getTracks().forEach((track) => track.stop());
    c.audio?.remove();
    void c.context?.close().catch(() => {});
    c.channel = undefined;
    c.pc = undefined;
    c.stream = undefined;
    c.audio = undefined;
    c.context = undefined;
    c.analyser = undefined;
    if (transcript.turns.some((turn) => turn.text.trim()))
      latest.current.onTranscript(
        c.chatId,
        c.parentId,
        transcript,
        transcript.seconds ?? elapsed,
      );
    c.timer = undefined;
    c.disconnect = undefined;
    c.closeTimer = undefined;
    c.abort = undefined;
    setPhase("idle");
    setSeconds(0);
    setRemaining(600);
    setTurns([]);
    setMuted(false);
    setLevel(0);
  }
  function end(immediate = false) {
    const c = call.current;
    if (c.phase === "idle") return;
    if (c.phase !== "ending") {
      c.phase = "ending";
      setPhase("ending");
      try {
        if (c.channel?.readyState === "open")
          c.channel.send(JSON.stringify({ type: "session.close" }));
      } catch {
        /* close locally */
      }
    }
    if (immediate || !c.channel || c.channel.readyState !== "open") {
      release();
      return;
    }
    if (!c.closeTimer) c.closeTimer = setTimeout(() => release(), 3000);
  }
  useLayoutEffect(() => {
    const pagehide = () => end(true);
    window.addEventListener("pagehide", pagehide);
    return () => {
      window.removeEventListener("pagehide", pagehide);
      end(true);
    };
  }, [options.chatId]);
  async function start() {
    const c = call.current;
    if (c.phase !== "idle") return;
    if (!latest.current.key) {
      latest.current.onNotice(
        "Add or unlock an OpenAI key in Settings → AI providers to use voice calls.",
      );
      return;
    }
    const snapshot = latest.current;
    const generation = ++c.generation;
    c.phase = "connecting";
    c.chatId = snapshot.chatId;
    c.parentId = snapshot.messages.at(-1)?.id ?? null;
    c.events = initialVoiceCallEvents();
    c.started = 0;
    setPhase("connecting");
    setSeconds(0);
    setTurns([]);
    setMuted(false);
    const active = () =>
      c.generation === generation && c.phase !== "idle" && c.phase !== "ending";
    const startedAt = Date.now();
    c.timer = setInterval(() => {
      setRemaining(
        Math.max(0, Math.ceil((600000 - (Date.now() - startedAt)) / 1000)),
      );
      if (c.started) setSeconds(Math.floor((Date.now() - c.started) / 1000));
      if (Date.now() - startedAt >= 600000) {
        end();
        return;
      }
      if (
        c.analyser &&
        !matchMedia("(prefers-reduced-motion: reduce)").matches
      ) {
        const data = new Uint8Array(c.analyser.fftSize);
        c.analyser.getByteTimeDomainData(data);
        let peak = 0;
        for (const value of data) peak = Math.max(peak, Math.abs(value - 128));
        setLevel(Math.min(1, peak / 64));
      }
    }, 250);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!active()) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      c.stream = stream;
      try {
        c.context = new AudioContext();
        c.analyser = c.context.createAnalyser();
        c.context.createMediaStreamSource(stream).connect(c.analyser);
      } catch {
        /* meter is optional */
      }
      const pc = new RTCPeerConnection();
      c.pc = pc;
      for (const track of stream.getAudioTracks()) pc.addTrack(track, stream);
      const audio = document.createElement("audio");
      audio.autoplay = true;
      audio.hidden = true;
      audio.setAttribute("playsinline", "");
      document.body.append(audio);
      c.audio = audio;
      pc.ontrack = (event) => {
        audio.srcObject = event.streams[0] ?? new MediaStream([event.track]);
        void audio.play().catch(() => {});
      };
      pc.onconnectionstatechange = () => {
        if (c.generation !== generation || c.phase === "idle") return;
        if (
          pc.connectionState === "failed" ||
          pc.connectionState === "disconnected"
        ) {
          if (!c.disconnect)
            c.disconnect = setTimeout(() => {
              if (active()) end();
            }, 10000);
        } else if (c.disconnect) {
          clearTimeout(c.disconnect);
          c.disconnect = undefined;
        }
      };
      const channel = pc.createDataChannel("oai-events");
      c.channel = channel;
      channel.onmessage = (message) => {
        if (c.generation !== generation) return;
        let event: unknown;
        try {
          event = JSON.parse(message.data);
        } catch {
          return;
        }
        c.events = reduceVoiceEvent(c.events, event);
        setTurns(c.events.turns);
        if (c.events.closed) {
          release();
          return;
        }
        if (
          event &&
          typeof event === "object" &&
          (event as { type?: string }).type === "error"
        ) {
          latest.current.onNotice("Voice call failed. Please try again.");
          end();
          return;
        }
        if (c.events.started && c.phase === "connecting") {
          c.phase = "live";
          c.started = Date.now();
          setPhase("live");
        }
      };
      const offer = await pc.createOffer();
      if (!active()) return;
      await pc.setLocalDescription(offer);
      if (!active()) return;
      const request = buildLiveRequest(
        snapshot.key,
        pc.localDescription?.sdp ?? offer.sdp ?? "",
        snapshot.provider,
        snapshot.messages,
      );
      const controller = new AbortController();
      c.abort = controller;
      let response: Response;
      try {
        response = await fetch(request.url, {
          ...request.init,
          signal: controller.signal,
        });
      } catch {
        if (!active()) return;
        throw new ProviderRequestError(CONNECTION_FAILED, "network");
      }
      if (!active()) return;
      if (!response.ok) throw await liveHttpError(response, controller.signal);
      const result = (await response.json()) as {
        transport?: { sdp?: unknown };
      };
      if (!active()) return;
      if (typeof result.transport?.sdp !== "string")
        throw new Error("Invalid live session response");
      await pc.setRemoteDescription({
        type: "answer",
        sdp: result.transport.sdp,
      });
    } catch (error) {
      if (!active()) return;
      latest.current.onNotice(
        error instanceof ProviderRequestError
          ? error.message
          : error instanceof DOMException &&
              (error.name === "NotAllowedError" ||
                error.name === "NotFoundError")
            ? "Microphone access was denied or unavailable."
            : "Voice call failed. Please try again.",
      );
      release();
    }
  }
  function toggleMute() {
    const c = call.current;
    const tracks = c.stream?.getAudioTracks() ?? [];
    const next = tracks.some((track) => track.enabled);
    tracks.forEach((track) => {
      track.enabled = !next;
    });
    setMuted(next);
  }
  return {
    supported,
    phase,
    seconds,
    remaining,
    turns,
    muted,
    level,
    start,
    end,
    toggleMute,
  };
}
