import { afterEach, describe, expect, it, vi } from "vitest";
import { runProviderDiagnostic } from "../src/provider-diagnostic";
import { documentedProviderError } from "../src/provider-error-codes";
import { request } from "../src/provider-transport";
import { defaultSettings } from "../src/types";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("provider diagnostics", () => {
  it("times out and aborts the request even if an operation ignores cancellation", async () => {
    vi.useFakeTimers();
    const parent = new AbortController();
    let signal: AbortSignal | undefined;
    const result = runProviderDiagnostic(parent.signal, 1000, (s) => {
      signal = s;
      return new Promise(() => {});
    });
    const assertion = expect(result).rejects.toMatchObject({
      name: "TimeoutError",
    });
    await vi.advanceTimersByTimeAsync(1000);
    await assertion;
    expect(signal?.aborted).toBe(true);
    expect(parent.signal.aborted).toBe(false);
  });
  it("cancels on workspace closure and does not report it as timeout", async () => {
    const parent = new AbortController();
    const result = runProviderDiagnostic(
      parent.signal,
      1000,
      () => new Promise(() => {}),
    );
    parent.abort();
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
  });
  it.each([
    ["ALREADY_EXISTS", 409, /conflict/],
    ["ABORTED", 409, /conflict/],
    ["OUT_OF_RANGE", 400, /rejected/],
    ["UNIMPLEMENTED", 501, /rejected/],
    ["DATA_LOSS", 500, /internal/],
    ["UNKNOWN", 500, /internal/],
  ])(
    "maps Gemini %s only for the matching status",
    (status, http, expected) => {
      expect(
        documentedProviderError("gemini", { error: { status } }, http),
      ).toMatch(expected);
      expect(
        documentedProviderError(
          "gemini",
          { error: { status } },
          http === 400 ? 403 : 400,
        ),
      ).toBeUndefined();
      expect(
        documentedProviderError("openai", { error: { status } }, http),
      ).toBeUndefined();
    },
  );
  it.each([
    [408, /timed out/],
    [409, /conflict/],
    [413, /size limit/],
    [415, /rejected/],
    [422, /could not process/],
    [500, /internal/],
    [502, /unavailable/],
    [503, /unavailable/],
    [504, /timed out/],
  ])("gives a safe LM Studio HTTP %s diagnostic", async (status, expected) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("secret private data", { status })),
    );
    const error = await request(
      defaultSettings.providers.lmstudio,
      "/models",
      "secret",
    ).catch((e) => e);
    expect(error.message).toMatch(expected);
    expect(error.message).not.toContain("secret");
  });
});

describe("safe network diagnostics", () => {
  it.each(["lmstudio", "openai"] as const)(
    "marks %s fetch failures without leaking the original error",
    async (id) => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => {
          throw new TypeError("secret network details");
        }),
      );
      const error = await request(
        defaultSettings.providers[id],
        "/models",
        "secret",
      ).catch((e) => e);
      expect(error.kind).toBe("network");
      expect(error.message).toContain("Connection failed.");
      expect(error.message).not.toContain("secret");
    },
  );
  it("treats malformed addresses as configuration errors and makes no request", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const config = {
      ...defaultSettings.providers.lmstudio,
      endpoint: "http://user:password@example.com/v1?key=secret",
    };
    const error = await request(config, "/models", "secret").catch((e) => e);
    expect(error.kind).toBe("configuration");
    expect(error.message).not.toContain("secret");
    expect(error.message).not.toContain("password");
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("does not label an HTTP response as a network failure", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("secret body", { status: 403 })),
    );
    const error = await request(
      defaultSettings.providers.lmstudio,
      "/models",
      "secret",
    ).catch((e) => e);
    expect(error.kind).toBe("response");
    expect(error.message).toMatch(/403/);
    expect(error.message).not.toContain("secret");
  });
  it("preserves aborts even when fetch rejects with a TypeError", async () => {
    const controller = new AbortController();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        controller.abort();
        throw new TypeError("network");
      }),
    );
    const error = await request(
      defaultSettings.providers.openai,
      "/models",
      "",
      { signal: controller.signal },
    ).catch((e) => e);
    expect(error.name).toBe("AbortError");
  });
});

it("translates network troubleshooting without falling back to English", async () => {
  const { translate } = await import("../src/i18n");
  const messages = [
    "Network troubleshooting",
    "The browser could not determine the cause. These checks cover common possibilities.",
    "Check whether the provider allows requests from this site's origin, including CORS preflight requests.",
    "An HTTPS page may be blocked from accessing an HTTP server. Check browser restrictions and use a supported secure connection when available.",
  ];
  for (const locale of ["zh", "ms"] as const)
    for (const message of messages) expect(translate(locale, message)).not.toBe(message);
});
