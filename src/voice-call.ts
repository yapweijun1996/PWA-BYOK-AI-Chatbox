import type { Message, ProviderId } from "./types";
import { providerErrorHint, readProviderError } from "./provider-error-hints";
import { ProviderRequestError } from "./provider-transport";

export const LIVE_URL = "https://api.openai.com/v1/live/sessions";
export const CONNECTION_FAILED =
  "Connection failed. Check your connection and whether this provider permits browser requests (CORS).";
export type VoiceTurn = {
  role: "user" | "assistant";
  text: string;
  start: number;
  end: number;
};
export type VoiceCallEvents = {
  turns: VoiceTurn[];
  started: boolean;
  closed?: string;
  seconds?: number;
};
export const initialVoiceCallEvents = (): VoiceCallEvents => ({
  turns: [],
  started: false,
});
export function buildLiveRequest(
  key: string,
  sdp: string,
  provider: ProviderId,
  messages: readonly Message[],
) {
  const base =
    "You are Luma Chat's voice assistant. Reply briefly and naturally in the user's language.";
  const history =
    provider === "openai"
      ? messages
          .filter(
            (m) =>
              (m.role === "user" || m.role === "assistant") && m.content.trim(),
          )
          .slice(-12)
          .map((m) => `${m.role}: ${m.content.slice(0, 1000)}`)
          .join("\n")
      : "";
  return {
    url: LIVE_URL,
    init: {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        session: {
          model: "gpt-live-1.1",
          store: false,
          instructions: history
            ? `${base}\n\nRecent conversation:\n${history}`
            : base,
          audio: { output: { voice: "marin" } },
        },
        transport: { type: "webrtc", sdp },
      }),
    },
  };
}
export function reduceVoiceEvent(
  state: VoiceCallEvents,
  event: unknown,
): VoiceCallEvents {
  if (!event || typeof event !== "object") return state;
  const value = event as Record<string, unknown>;
  if (value.type === "session.started") return { ...state, started: true };
  if (value.type === "session.closed") {
    const usage = value.usage as { seconds?: unknown } | undefined;
    return {
      ...state,
      closed:
        typeof value.reason === "string" ? value.reason : "connection_lost",
      seconds: typeof usage?.seconds === "number" ? usage.seconds : undefined,
    };
  }
  const role =
    value.type === "session.input_transcript.delta"
      ? "user"
      : value.type === "session.output_transcript.delta"
        ? "assistant"
        : undefined;
  if (
    !role ||
    typeof value.delta !== "string" ||
    !value.delta ||
    typeof value.start_ms !== "number" ||
    typeof value.end_ms !== "number" ||
    !Number.isFinite(value.start_ms) ||
    !Number.isFinite(value.end_ms)
  )
    return state;
  const turns = state.turns.slice();
  const last = turns.at(-1);
  if (last?.role === role)
    turns[turns.length - 1] = {
      ...last,
      text: last.text + value.delta,
      start: Math.min(last.start, value.start_ms),
      end: Math.max(last.end, value.end_ms),
    };
  else
    turns.push({
      role,
      text: value.delta,
      start: value.start_ms,
      end: value.end_ms,
    });
  return { ...state, turns };
}
export const voiceClock = (seconds: number) =>
  `${Math.floor(Math.max(0, seconds) / 60)}:${String(Math.floor(Math.max(0, seconds) % 60)).padStart(2, "0")}`;
export function formatVoiceTranscript(
  turns: readonly VoiceTurn[],
  seconds: number,
  labels = { title: "Voice call", user: "You", assistant: "Assistant" },
): string {
  const lines = turns
    .filter((turn) => turn.text.trim())
    .map(
      (turn) =>
        `**${turn.role === "user" ? labels.user : labels.assistant}** (${voiceClock(turn.start / 1000)}–${voiceClock(turn.end / 1000)}): ${turn.text.trim()}`,
    );
  return lines.length
    ? [`**${labels.title}** · ${voiceClock(seconds)}`, ...lines].join("\n\n")
    : "";
}
export async function liveHttpError(
  response: Response,
  signal: AbortSignal,
): Promise<ProviderRequestError> {
  const hint = /json/i.test(response.headers.get("content-type") ?? "")
    ? providerErrorHint(
        "openai",
        await readProviderError(response, signal),
        response.status,
      )
    : undefined;
  const fallback: Record<number, string> = {
    401: "Authentication failed (HTTP 401). Check this provider's key or token.",
    402: "Payment or credit limit reached (HTTP 402). Check the provider account and key limits.",
    403: "Access denied (HTTP 403). Check the provider's account permissions and model access.",
    404: "Model or endpoint not found (HTTP 404). Check the provider, model ID, and server address.",
    429: "Rate limit or quota exceeded (HTTP 429). Wait or check the provider account.",
  };
  return new ProviderRequestError(
    hint ??
      fallback[response.status] ??
      `Provider returned HTTP ${response.status}.`,
  );
}
