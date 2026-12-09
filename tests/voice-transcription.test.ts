import { afterEach, describe, expect, it, vi } from "vitest";
import { transcribeVoice } from "../src/voice-transcription";

afterEach(() => vi.unstubAllGlobals());

describe("voice transcription", () => {
  it("posts multipart audio and the UI language directly to OpenAI", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ text: " hello " }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const audio = new Blob(["audio bytes"], { type: "audio/mp4" });
    const signal = new AbortController().signal;
    expect(await transcribeVoice(audio, "test-key", "zh-CN", signal)).toBe("hello");
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.openai.com/v1/audio/transcriptions");
    expect(options.method).toBe("POST");
    expect(options.headers).toEqual({ Authorization: "Bearer test-key" });
    expect(options.signal).toBe(signal);
    expect(options.body.get("model")).toBe("gpt-4o-mini-transcribe");
    expect(options.body.get("language")).toBe("zh");
    const file = options.body.get("file") as File;
    expect(file.name).toBe("recording.mp4");
    expect(file.type).toBe("audio/mp4");
    expect(await file.text()).toBe("audio bytes");
  });

  it.each(["en", "ms"] as const)("passes %s as the language", async (locale) => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ text: "" })));
    vi.stubGlobal("fetch", fetchMock);
    await transcribeVoice(new Blob(["audio"], { type: "audio/webm" }), "key", locale, new AbortController().signal);
    expect(fetchMock.mock.calls[0][1].body.get("language")).toBe(locale);
  });

  it("maps documented provider errors without exposing provider text", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { code: "insufficient_quota", message: "private provider text" } }), { status: 429, headers: { "Content-Type": "application/json" } })));
    await expect(transcribeVoice(new Blob(["audio"]), "key", "en", new AbortController().signal)).rejects.toThrow("The provider reports insufficient quota or credits. Check billing and usage limits before retrying.");
  });

  it("maps status-only errors and preserves cancellation", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("private", { status: 401 })));
    await expect(transcribeVoice(new Blob(), "key", "en", new AbortController().signal)).rejects.toThrow("Authentication failed (HTTP 401)");
    const controller = new AbortController();
    controller.abort();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new DOMException("Aborted", "AbortError")));
    await expect(transcribeVoice(new Blob(), "key", "en", controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  });
});
