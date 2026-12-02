import { describe, expect, it } from "vitest";
import { documentedProviderError } from "../src/provider-error-codes";
import { providerErrorHint } from "../src/provider-error-hints";
import { responsesErrorHint } from "../src/responses-errors";
import { consumeProviderStream } from "../src/provider-stream";
import { replyErrorRecovery } from "../src/reply-error-recovery";
import { translateNotice } from "../src/i18n";

const routerCases: [string, number, RegExp][] = [
  ["context_length_exceeded", 400, /context limit/],
  ["max_tokens_exceeded", 400, /output token/],
  ["token_limit_exceeded", 400, /token budget/],
  ["string_too_long", 400, /too long/],
  ["authentication", 401, /key or token/],
  ["permission_denied", 403, /denied access/],
  ["payment_required", 402, /payment/],
  ["rate_limit_exceeded", 429, /rate limit/],
  ["provider_overloaded", 503, /overloaded/],
  ["provider_unavailable", 502, /unavailable/],
  ["invalid_request", 400, /rejected/],
  ["invalid_prompt", 400, /rejected/],
  ["not_found", 404, /find the requested resource/],
  ["precondition_failed", 412, /precondition/],
  ["payload_too_large", 413, /size limit/],
  ["unprocessable", 422, /could not process/],
  ["content_policy_violation", 403, /content policy/],
  ["refusal", 403, /declined/],
  ["invalid_image", 400, /image attachment/],
  ["image_too_large", 400, /image is too large/],
  ["image_too_small", 400, /image is too small/],
  ["unsupported_image_format", 400, /image format/],
  ["image_not_found", 404, /image referenced/],
  ["image_download_failed", 400, /retrieve an image/],
  ["server", 500, /internal error/],
  ["timeout", 504, /timed out/],
];

describe("documented provider error codes", () => {
  it.each(routerCases)(
    "recognizes OpenRouter %s only with its documented status",
    (type, status, expected) => {
      const value = {
        error: {
          code: status,
          metadata: { error_type: type, raw: "private upstream text" },
          message: "secret",
        },
      };
      for (const transportStatus of [status, undefined]) {
        const message = providerErrorHint(
          "openrouter",
          value,
          transportStatus,
        )!;
        expect(message).toMatch(expected);
        expect(message).not.toMatch(/secret|private/);
        expect(translateNotice(message, "zh")).not.toBe(message);
        expect(translateNotice(message, "ms")).not.toBe(message);
        expect(replyErrorRecovery(message).guidance).not.toBe(
          "Review the error before retrying.",
        );
      }
      expect(
        documentedProviderError(
          "openrouter",
          value,
          status === 400 ? 401 : 400,
        ),
      ).toBeUndefined();
    },
  );
  it("does not guess from unknown or malformed codes and raw metadata", () => {
    for (const type of ["unmapped", "__proto__", "constructor", "unknown"]) {
      expect(
        documentedProviderError(
          "openrouter",
          {
            error: {
              code: 500,
              metadata: { error_type: type, raw: "credit_balance_exhausted" },
            },
          },
          500,
        ),
      ).toBeUndefined();
    }
    expect(
      documentedProviderError("openrouter", {
        error: {
          code: 401,
          metadata: { error_type: "context_length_exceeded" },
        },
      }),
    ).toBeUndefined();
    expect(
      documentedProviderError(
        "openai",
        { error: { code: "project_spend_limit_exceeded" } },
        500,
      ),
    ).toBeUndefined();
  });
  it.each([
    ["credit_balance_exhausted", /credit balance/],
    ["organization_spend_limit_exceeded", /organization spend/],
    ["project_spend_limit_exceeded", /project spend/],
    ["organization_usage_limit_exceeded", /organization usage/],
    ["slow_down", /slow down/],
  ])(
    "handles OpenAI %s for Chat Completions and Responses",
    (code, expected) => {
      const value = { code, type: "rate_limit_error", message: "private" };
      expect(providerErrorHint("openai", { error: value }, 429)).toMatch(
        expected,
      );
      expect(responsesErrorHint(value, 429)).toMatch(expected);
      expect(responsesErrorHint(value)).toMatch(expected);
      expect(responsesErrorHint(value, 500)).toBeUndefined();
    },
  );
  it("requires Anthropic spend details and type together", () => {
    const value = {
      error: {
        type: "rate_limit_error",
        details: { error_code: "enforced_spend_limit_reached" },
      },
    };
    expect(providerErrorHint("anthropic", value, 429)).toMatch(/spend limit/);
    expect(documentedProviderError("anthropic", value, 400)).toBeUndefined();
    expect(
      documentedProviderError(
        "anthropic",
        { error: { ...value.error, type: "api_error" } },
        429,
      ),
    ).toBeUndefined();
    expect(
      providerErrorHint("anthropic", { error: { type: "timeout_error" } }, 500),
    ).toMatch(/timed out/);
  });
  it("recognizes Gemini canonical status without guessing from provider prose", () => {
    expect(
      providerErrorHint(
        "gemini",
        { error: { status: "FAILED_PRECONDITION", message: "secret" } },
        400,
      ),
    ).toMatch(/prerequisite/);
    expect(
      documentedProviderError(
        "gemini",
        { error: { status: "FAILED_PRECONDITION" } },
        500,
      ),
    ).toBeUndefined();
    expect(
      documentedProviderError(
        "gemini",
        { error: { code: "payment_required" } },
        400,
      ),
    ).toBeUndefined();
  });
  it.each(["top", "choice"])(
    "preserves text in the same OpenRouter %s error event",
    async (placement) => {
      let content = "";
      const error = {
        code: 400,
        metadata: { error_type: "context_length_exceeded", raw: "secret" },
      };
      const event =
        placement === "top"
          ? { error, choices: [{ delta: { content: "partial" } }] }
          : { choices: [{ delta: { content: "partial" }, error }] };
      const bytes = new TextEncoder().encode(
        `data: ${JSON.stringify(event)}\n\n`,
      );
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(bytes);
          controller.close();
        },
      });
      await expect(
        consumeProviderStream({
          provider: "openrouter",
          stream,
          signal: new AbortController().signal,
          onText: (text) => (content += text),
          onReasoning: () => {},
        }),
      ).rejects.toThrow(/context limit/);
      expect(content).toBe("partial");
    },
  );
});
