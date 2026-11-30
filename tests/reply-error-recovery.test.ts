import { afterEach, describe, expect, it, vi } from "vitest";
import { replyErrorRecovery } from "../src/reply-error-recovery";
import { request } from "../src/provider-transport";
import { defaultSettings, type ProviderId } from "../src/types";

afterEach(() => vi.unstubAllGlobals());

describe("reply recovery guidance", () => {
  it("offers provider settings for known connection and authentication errors", () => {
    expect(
      replyErrorRecovery(
        "Authentication failed (HTTP 401). Check this provider's key or token.",
      ).providerSettings,
    ).toBe(true);
    expect(
      replyErrorRecovery(
        "Connection failed. Check your connection and whether this provider permits browser requests (CORS).",
      ).providerSettings,
    ).toBe(true);
  });
  it("distinguishes transient failures from unknown server text", () => {
    expect(replyErrorRecovery("Provider returned HTTP 503.").guidance).toMatch(
      /Wait a moment/,
    );
    expect(
      replyErrorRecovery(
        "Rate limit or quota exceeded (HTTP 429). Wait or check the provider account.",
      ).guidance,
    ).toMatch(/rate limits and quota/);
    expect(
      replyErrorRecovery(
        "OpenAI rejected the API key. Check the key in Providers.",
      ).providerSettings,
    ).toBe(true);
    expect(replyErrorRecovery("untrusted HTTP 401").providerSettings).toBe(
      false,
    );
    expect(
      replyErrorRecovery(
        "Payment or credit limit reached (HTTP 402). Check the provider account and key limits.",
      ).guidance,
    ).toMatch(/credits and quota/);
    expect(
      replyErrorRecovery(
        "The request is too large for OpenAI (HTTP 413). Shorten the conversation or attachments, then retry.",
      ).guidance,
    ).toMatch(/Shorten/);
    expect(replyErrorRecovery().guidance).toMatch(/Review the error/);
  });
  it("provides bounded guidance for common provider and stream failures", () => {
    for (const status of [400, 415, 422, 501])
      expect(
        replyErrorRecovery(`Provider returned HTTP ${status}.`)
          .providerSettings,
      ).toBe(true);
    expect(replyErrorRecovery("Provider returned HTTP 413.").guidance).toMatch(
      /Shorten/,
    );
    for (const status of [408, 504, 524])
      expect(
        replyErrorRecovery(`Provider returned HTTP ${status}.`).guidance,
      ).toMatch(/timed out/);
    expect(replyErrorRecovery("Provider returned HTTP 529.").guidance).toMatch(
      /overloaded/,
    );
    expect(
      replyErrorRecovery(
        "The provider returned an invalid or oversized tool call. No code was executed for this round.",
      ).guidance,
    ).toMatch(/turn off local tools/);
    expect(
      replyErrorRecovery(
        "The model reached its output limit. Partial output was retained.",
      ).guidance,
    ).toMatch(/Continue/);
    expect(
      replyErrorRecovery(
        "The provider stopped the response due to its content policy. Partial output was retained.",
      ).guidance,
    ).toMatch(/content policy/);
    expect(
      replyErrorRecovery(
        "The provider returned invalid streaming data. Partial output was retained.",
      ).providerSettings,
    ).toBe(true);
    expect(
      replyErrorRecovery("Provider returned HTTP 400. secret").providerSettings,
    ).toBe(false);
  });
  it.each([
    ["gemini", 400, "request settings"],
    ["anthropic", 413, "Shorten"],
    ["openrouter", 408, "timed out"],
    ["lmstudio", 501, "request settings"],
  ] as Array<[ProviderId, number, string]>)(
    "guides %s HTTP %i without exposing provider bodies",
    async (provider, status, expected) => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => new Response("private provider details", { status })),
      );
      let error = "";
      try {
        await request(defaultSettings.providers[provider], "/test", "fake-key");
      } catch (value) {
        error = value instanceof Error ? value.message : "";
      }
      expect(error).toBe(`Provider returned HTTP ${status}.`);
      expect(error).not.toContain("private provider details");
      expect(replyErrorRecovery(error).guidance).toContain(expected);
    },
  );
});
