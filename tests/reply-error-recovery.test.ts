import { describe, expect, it } from "vitest";
import { replyErrorRecovery } from "../src/reply-error-recovery";

describe("reply recovery guidance", () => {
  it("offers provider settings for known connection and authentication errors", () => {
    expect(replyErrorRecovery("Authentication failed (HTTP 401). Check this provider's key or token.").providerSettings).toBe(true);
    expect(replyErrorRecovery("Connection failed. Check your connection and whether this provider permits browser requests (CORS).").providerSettings).toBe(true);
  });
  it("distinguishes transient failures from unknown server text", () => {
    expect(replyErrorRecovery("Provider returned HTTP 503.").guidance).toMatch(/Wait a moment/);
    expect(replyErrorRecovery("Rate limit or quota exceeded (HTTP 429). Wait or check the provider account.").guidance).toMatch(/rate limits and quota/);
    expect(replyErrorRecovery("OpenAI rejected the API key. Check the key in Providers.").providerSettings).toBe(true);
    expect(replyErrorRecovery("untrusted HTTP 401").providerSettings).toBe(false);
    expect(replyErrorRecovery("Payment or credit limit reached (HTTP 402). Check the provider account and key limits.").guidance).toMatch(/credits and quota/);
    expect(replyErrorRecovery("The request is too large for OpenAI (HTTP 413). Shorten the conversation or attachments, then retry.").guidance).toMatch(/Shorten/);
    expect(replyErrorRecovery().guidance).toMatch(/Review the error/);
  });
});
