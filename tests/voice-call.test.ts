import { describe, expect, it } from "vitest";
import {
  buildLiveRequest,
  formatVoiceTranscript,
  initialVoiceCallEvents,
  liveHttpError,
  reduceVoiceEvent,
} from "../src/voice-call";
import type { Message } from "../src/types";
import { activateBranch } from "../src/branches";
import { validBackup } from "../src/data-contracts";

const messages: Message[] = Array.from({ length: 14 }, (_, index) => ({
  id: `${index}`,
  role: index % 2 ? "assistant" : "user",
  content: index === 13 ? "x".repeat(1100) : `text ${index}`,
  createdAt: index,
}));
describe("voice calls", () => {
  it("builds a direct BYOK WebRTC session with bounded OpenAI history", () => {
    const request = buildLiveRequest("key", "offer", "openai", messages);
    expect(request.url).toBe("https://api.openai.com/v1/live/sessions");
    expect(request.init.headers).toEqual({
      Authorization: "Bearer key",
      "Content-Type": "application/json",
    });
    const body = JSON.parse(request.init.body);
    expect(body.transport).toEqual({ type: "webrtc", sdp: "offer" });
    expect(body.session).toMatchObject({
      model: "gpt-live-1.1",
      store: false,
      audio: { output: { voice: "marin" } },
    });
    expect(body.session.instructions).toContain("user: text 2");
    expect(body.session.instructions).not.toContain("user: text 0");
    expect(body.session.instructions).toContain("x".repeat(1000));
    expect(body.session.instructions).not.toContain("x".repeat(1001));
    expect(
      JSON.parse(buildLiveRequest("key", "sdp", "gemini", messages).init.body)
        .session.instructions,
    ).not.toContain("text 2");
  });
  it("merges consecutive fragments, preserves interleaving and records closure", () => {
    let state = initialVoiceCallEvents();
    for (const event of [
      { type: "session.started" },
      {
        type: "session.input_transcript.delta",
        delta: "Hello",
        start_ms: 3000,
        end_ms: 4000,
      },
      {
        type: "session.input_transcript.delta",
        delta: " there",
        start_ms: 4000,
        end_ms: 7000,
      },
      {
        type: "session.output_transcript.delta",
        delta: "Hi",
        start_ms: 8000,
        end_ms: 15000,
      },
      {
        type: "session.input_transcript.delta",
        delta: "Bye",
        start_ms: 16000,
        end_ms: 18000,
      },
      {
        type: "session.closed",
        reason: "remote_hangup",
        usage: { seconds: 192 },
      },
    ])
      state = reduceVoiceEvent(state, event);
    expect(state.started).toBe(true);
    expect(state.closed).toBe("remote_hangup");
    expect(state.seconds).toBe(192);
    expect(state.turns).toHaveLength(3);
    expect(formatVoiceTranscript(state.turns, state.seconds!)).toBe(
      "**Voice call** · 3:12\n\n**You** (0:03–0:07): Hello there\n\n**Assistant** (0:08–0:15): Hi\n\n**You** (0:16–0:18): Bye",
    );
    expect(formatVoiceTranscript([], 2)).toBe("");
  });
  it("keeps a transcript-only user message valid in branch-aware backups", () => {
    const content = formatVoiceTranscript(
      [{ role: "user", text: "Hello", start: 0, end: 1000 }],
      1,
    );
    const chat = activateBranch(
      {
        id: "chat",
        title: "Chat",
        updatedAt: 1,
        draft: "",
        branchVersion: 1,
        activeMessageId: null,
        preferredBranches: {},
        messages: [
          {
            id: "call",
            parentId: null,
            role: "user",
            content,
            createdAt: 1,
            status: "complete",
          },
        ],
      },
      "call",
    );
    expect(validBackup({ version: 2, conversations: [chat] })).toBe(true);
  });
  it("uses safe provider hints and status fallbacks", async () => {
    const signal = new AbortController().signal;
    const response = new Response(
      JSON.stringify({
        error: { code: "insufficient_quota", message: "secret" },
      }),
      { status: 429, headers: { "Content-Type": "application/json" } },
    );
    expect((await liveHttpError(response, signal)).message).toContain(
      "insufficient quota",
    );
    expect(
      (await liveHttpError(new Response("secret", { status: 403 }), signal))
        .message,
    ).toContain("Access denied (HTTP 403)");
  });
});
