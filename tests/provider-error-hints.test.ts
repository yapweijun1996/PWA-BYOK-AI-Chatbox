import { afterEach, describe, expect, it, vi } from "vitest";
import {
  providerErrorHint,
  readProviderError,
} from "../src/provider-error-hints";
import { responsesErrorHint } from "../src/responses-errors";
import { request } from "../src/provider-transport";
import { consumeProviderStream } from "../src/provider-stream";
import { replyErrorRecovery } from "../src/reply-error-recovery";
import { translate, translateNotice } from "../src/i18n";
import { defaultSettings } from "../src/types";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
describe("safe provider error guidance", () => {
  it("recognizes specific codes only for the applicable provider and status", () => {
    expect(
      providerErrorHint(
        "openai",
        { error: { code: "context_length_exceeded", message: "private" } },
        400,
      ),
    ).toMatch(/context limit/);
    expect(
      providerErrorHint(
        "openrouter",
        { error: { code: "insufficient_quota" } },
        429,
      ),
    ).toMatch(/credits/);
    expect(providerErrorHint("openrouter", { error: { code: 429 } })).toMatch(
      /rate limit/,
    );
    expect(
      providerErrorHint("openai", { error: { code: "model_not_found" } }, 400),
    ).not.toContain("404");
    expect(
      providerErrorHint(
        "anthropic",
        { error: { type: "overloaded_error" } },
        529,
      ),
    ).toBe("The provider reports it is overloaded. Wait before retrying.");
    expect(
      providerErrorHint(
        "anthropic",
        { error: { type: "overloaded_error" } },
        503,
      ),
    ).not.toContain("529");
    expect(
      providerErrorHint(
        "gemini",
        { error: { status: "RESOURCE_EXHAUSTED" } },
        429,
      ),
    ).toMatch(/429/);
    for (const value of [
      { error: { code: "__proto__", message: "private" } },
      { error: { code: "constructor" } },
      { error: { message: "insufficient_quota" } },
      { error: { code: "insufficient_quota" } },
    ]) {
      expect(providerErrorHint("openai", value, 400)).toBeUndefined();
    }
    expect(
      providerErrorHint(
        "lmstudio",
        { error: { code: "insufficient_quota" } },
        429,
      ),
    ).toBeUndefined();
    expect(
      providerErrorHint("openrouter", { error: { code: 429 } }, 401),
    ).toBeUndefined();
    expect(
      responsesErrorHint({ code: "insufficient_quota" }, 500),
    ).toBeUndefined();
    expect(responsesErrorHint({ code: "insufficient_quota" }, 429)).toMatch(
      /quota/,
    );
  });
  it("limits response bodies and does not expose private or malformed text", async () => {
    expect(
      await readProviderError(new Response("x".repeat(16385))),
    ).toBeUndefined();
    expect(await readProviderError(new Response("{private"))).toBeUndefined();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json(
          {
            error: {
              code: "context_length_exceeded",
              message: "secret private key",
            },
          },
          { status: 400 },
        ),
      ),
    );
    await expect(
      request(
        defaultSettings.providers.openai,
        "/chat/completions",
        "test-key",
      ),
    ).rejects.toThrow("context limit");
    try {
      await request(
        defaultSettings.providers.openai,
        "/chat/completions",
        "test-key",
      );
    } catch (error) {
      expect((error as Error).message).not.toContain("secret private key");
    }
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json(
          { error: { code: "context_length_exceeded", message: "secret" } },
          { status: 401 },
        ),
      ),
    );
    await expect(
      request(
        defaultSettings.providers.openai,
        "/chat/completions",
        "test-key",
      ),
    ).rejects.toThrow("Authentication failed");
  });
  it("stops waiting for a stalled error body", async () => {
    vi.useFakeTimers();
    let cancelled = false;
    const pending = readProviderError(
      new Response(
        new ReadableStream({
          pull() {
            return new Promise(() => {});
          },
          cancel() {
            cancelled = true;
          },
        }),
      ),
    );
    await vi.advanceTimersByTimeAsync(2001);
    expect(await pending).toBeUndefined();
    expect(cancelled).toBe(true);
  });
  it("stops reading an error body promptly when the user aborts", async () => {
    const controller = new AbortController();
    let cancelled = false;
    const pending = readProviderError(
      new Response(
        new ReadableStream({
          pull() {
            return new Promise(() => {});
          },
          cancel() {
            cancelled = true;
          },
        }),
      ),
      controller.signal,
    );
    controller.abort();
    expect(await pending).toBeUndefined();
    expect(cancelled).toBe(true);
  });
  it("propagates cancellation from HTTP error parsing without waiting for the body", async () => {
    const controller = new AbortController();
    let cancelled = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            new ReadableStream({
              pull() {
                return new Promise(() => {});
              },
              cancel() {
                cancelled = true;
              },
            }),
            { status: 429, headers: { "Content-Type": "application/json" } },
          ),
      ),
    );
    const pending = request(
      defaultSettings.providers.openai,
      "/chat/completions",
      "fake",
      { signal: controller.signal },
    );
    await Promise.resolve();
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(cancelled).toBe(true);
  });
  it("maps structured stream errors while preserving partial output and hiding upstream prose", async () => {
    let content = "";
    const events = [
      { choices: [{ delta: { content: "partial" } }] },
      {
        error: { code: "insufficient_quota", message: "secret upstream text" },
      },
    ];
    const bytes = new TextEncoder().encode(
      events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(""),
    );
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      },
    });
    const result = consumeProviderStream({
      provider: "openrouter",
      stream,
      signal: new AbortController().signal,
      onText: (text) => {
        content += text;
      },
      onReasoning: () => {},
    });
    const error = await result.catch((value: Error) => value);
    expect(content).toBe("partial");
    expect((error as Error).message).toMatch(/quota or credits/);
    expect((error as Error).message).not.toContain("secret upstream text");
    expect(replyErrorRecovery((error as Error).message).guidance).toMatch(
      /credits and quota/,
    );
  });
  it.each([
    [
      "anthropic",
      {
        type: "error",
        error: { type: "overloaded_error", message: "private" },
      },
      /overloaded/,
    ],
    [
      "gemini",
      { error: { status: "RESOURCE_EXHAUSTED", message: "private" } },
      /rate limit/,
    ],
    ["openrouter", { error: { code: 429, message: "private" } }, /rate limit/],
    [
      "openai",
      { error: { code: "unknown", message: "private" } },
      /reported an error/,
    ],
  ] as const)(
    "handles %s stream error events without exposing their message",
    async (provider, event, expected) => {
      const bytes = new TextEncoder().encode(
        `data: ${JSON.stringify(event)}\n\n`,
      );
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(bytes);
          controller.close();
        },
      });
      const result = consumeProviderStream({
        provider,
        stream,
        signal: new AbortController().signal,
        onText: () => {},
        onReasoning: () => {},
      });
      const error = await result.catch((value: Error) => value);
      expect((error as Error).message).toMatch(expected);
      expect((error as Error).message).not.toContain("private");
    },
  );
  it("sanitizes a failed stream read without losing received text", async () => {
    let step = 0,
      content = "";
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (step++ === 0)
          controller.enqueue(
            new TextEncoder().encode(
              'data: {"choices":[{"delta":{"content":"partial"}}]}\n\n',
            ),
          );
        else controller.error(new Error("sensitive transport detail"));
      },
    });
    const result = consumeProviderStream({
      provider: "openai",
      stream,
      signal: new AbortController().signal,
      onText: (text) => {
        content += text;
      },
      onReasoning: () => {},
    });
    const error = await result.catch((value: Error) => value);
    expect(content).toBe("partial");
    expect((error as Error).message).toMatch(/interrupted before completion/);
    expect((error as Error).message).not.toContain(
      "sensitive transport detail",
    );
  });
  it("recognizes Gemini prompt safety blocks without showing provider details", async () => {
    const event = {
      promptFeedback: {
        blockReason: "SAFETY",
        blockReasonMessage: "private provider content",
      },
    };
    const bytes = new TextEncoder().encode(
      `data: ${JSON.stringify(event)}\n\ndata: [DONE]\n\n`,
    );
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      },
    });
    const result = consumeProviderStream({
      provider: "gemini",
      stream,
      signal: new AbortController().signal,
      onText: () => {},
      onReasoning: () => {},
    });
    const error = await result.catch((value: Error) => value);
    expect((error as Error).message).toBe(
      "The provider blocked the request due to its content policy.",
    );
    expect(replyErrorRecovery((error as Error).message).guidance).toMatch(
      /content policy/,
    );
  });
  it("does not guess that an unknown Gemini prompt block is a safety block", async () => {
    const bytes = new TextEncoder().encode(
      'data: {"promptFeedback":{"blockReason":"OTHER","blockReasonMessage":"private"}}\n\ndata: [DONE]\n\n',
    );
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      },
    });
    const result = consumeProviderStream({
      provider: "gemini",
      stream,
      signal: new AbortController().signal,
      onText: () => {},
      onReasoning: () => {},
    });
    const error = await result.catch((value: Error) => value);
    expect((error as Error).message).toContain("no text");
    expect((error as Error).message).not.toContain("private");
  });
  it("offers appropriate actions and translated guidance without claiming a previous version exists", () => {
    const invalid = replyErrorRecovery(
      "Selected reasoning effort is not supported by this model. Choose a supported level or Model default.",
    );
    expect(invalid).toMatchObject({
      providerSettings: true,
      chooseModel: true,
    });
    expect(
      replyErrorRecovery(
        "The provider rejected a request setting for this model. Check the model and its supported settings.",
      ),
    ).toMatchObject({ providerSettings: true, chooseModel: true });
    expect(replyErrorRecovery("unknown error").guidance).not.toMatch(
      /Earlier versions/,
    );
    for (const locale of ["zh-CN", "ms"] as const) {
      expect(translate(locale, "Choose model for retry")).not.toBe(
        "Choose model for retry",
      );
      expect(
        translateNotice(
          locale,
          "The provider reports insufficient quota or credits. Check billing and usage limits before retrying.",
        ),
      ).not.toMatch(/^The provider/);
    }
  });
});
