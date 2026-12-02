import type { ProviderId } from "./types";
import { documentedProviderError } from "./provider-error-codes";

/** Only fixed, documented error codes are translated; server-provided prose is never displayed. */
const hints: Record<string, { message: string; statuses: readonly number[] }> =
  {
    context_length_exceeded: {
      message:
        "The conversation exceeds the model's context limit. Start a new chat or shorten the input, then retry.",
      statuses: [400, 413, 422],
    },
    insufficient_quota: {
      message:
        "The provider reports insufficient quota or credits. Check billing and usage limits before retrying.",
      statuses: [402, 429],
    },
    rate_limit_exceeded: {
      message:
        "Rate limit or quota exceeded (HTTP 429). Wait or check the provider account.",
      statuses: [429],
    },
    model_not_found: {
      message:
        "The provider could not find or grant access to this model. Check the model ID and account permissions.",
      statuses: [400, 404],
    },
    invalid_api_key: {
      message:
        "Authentication failed (HTTP 401). Check this provider's key or token.",
      statuses: [401],
    },
    unsupported_parameter: {
      message:
        "The provider rejected a request setting for this model. Check the model and its supported settings.",
      statuses: [400, 422],
    },
    invalid_value: {
      message:
        "The provider rejected a request setting for this model. Check the model and its supported settings.",
      statuses: [400, 422],
    },
  };
const anthropic: Record<
  string,
  { message: string; statuses: readonly number[] }
> = {
  overloaded_error: {
    message: "The provider reports it is overloaded. Wait before retrying.",
    statuses: [529, 503],
  },
  rate_limit_error: {
    message:
      "Rate limit or quota exceeded (HTTP 429). Wait or check the provider account.",
    statuses: [429],
  },
  authentication_error: {
    message:
      "Authentication failed (HTTP 401). Check this provider's key or token.",
    statuses: [401],
  },
  permission_error: {
    message:
      "Access denied (HTTP 403). Check the provider's account permissions and model access.",
    statuses: [403],
  },
  not_found_error: {
    message:
      "Model or endpoint not found (HTTP 404). Check the provider, model ID, and server address.",
    statuses: [404],
  },
};
const gemini: Record<string, { message: string; statuses: readonly number[] }> =
  {
    RESOURCE_EXHAUSTED: {
      message:
        "Rate limit or quota exceeded (HTTP 429). Wait or check the provider account.",
      statuses: [429],
    },
    UNAUTHENTICATED: {
      message:
        "Authentication failed (HTTP 401). Check this provider's key or token.",
      statuses: [401],
    },
    PERMISSION_DENIED: {
      message:
        "Access denied (HTTP 403). Check the provider's account permissions and model access.",
      statuses: [403],
    },
    NOT_FOUND: {
      message:
        "Model or endpoint not found (HTTP 404). Check the provider, model ID, and server address.",
      statuses: [404],
    },
    UNAVAILABLE: { message: "Provider returned HTTP 503.", statuses: [503] },
  };
const record = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;

export function providerErrorHint(
  provider: ProviderId,
  value: unknown,
  status?: number,
): string | undefined {
  const outer = record(value),
    error = record(outer?.error) ?? outer;
  if (!error) return undefined;
  const documented = documentedProviderError(provider, error, status);
  if (documented) return documented;
  const code = error.code;
  const lookup = (table: typeof hints, key: unknown) => {
    if (typeof key !== "string" || !Object.hasOwn(table, key)) return undefined;
    const found = table[key];
    return status === undefined || found.statuses.includes(status)
      ? found.message
      : undefined;
  };
  const recognized =
    provider === "openai" || provider === "openrouter"
      ? lookup(hints, code)
      : undefined;
  const numeric =
    provider === "openrouter" &&
    typeof code === "number" &&
    Number.isInteger(code) &&
    (status === undefined || status === code)
      ? (
          {
            400: "Provider returned HTTP 400.",
            401: "Authentication failed (HTTP 401). Check this provider's key or token.",
            402: "Payment or credit limit reached (HTTP 402). Check the provider account and key limits.",
            403: "Access denied (HTTP 403). Check the provider's account permissions and model access.",
            404: "Model or endpoint not found (HTTP 404). Check the provider, model ID, and server address.",
            408: "Provider returned HTTP 408.",
            413: "Provider returned HTTP 413.",
            422: "Provider returned HTTP 422.",
            429: "Rate limit or quota exceeded (HTTP 429). Wait or check the provider account.",
            500: "Provider returned HTTP 500.",
            502: "Provider returned HTTP 502.",
            503: "Provider returned HTTP 503.",
            504: "Provider returned HTTP 504.",
            524: "Provider returned HTTP 524.",
            529: "Provider returned HTTP 529.",
          } as Record<number, string>
        )[code]
      : undefined;
  const message =
    recognized ??
    numeric ??
    (provider === "anthropic" ? lookup(anthropic, error.type) : undefined) ??
    (provider === "gemini" ? lookup(gemini, error.status) : undefined);
  // SSE arrives over HTTP 200. Its embedded code is not the HTTP response status.
  const streaming: Record<string, string> = {
    "Provider returned HTTP 400.":
      "The provider rejected the request. Check the input and request settings.",
    "Authentication failed (HTTP 401). Check this provider's key or token.":
      "The provider rejected the API key or token. Check the provider settings.",
    "Payment or credit limit reached (HTTP 402). Check the provider account and key limits.":
      "The provider reports a billing or payment problem. Check the provider account's payment details.",
    "Access denied (HTTP 403). Check the provider's account permissions and model access.":
      "The provider denied access. Check permissions or account restrictions.",
    "Model or endpoint not found (HTTP 404). Check the provider, model ID, and server address.":
      "The provider could not find the requested resource. Check the model and provider settings.",
    "Provider returned HTTP 408.":
      "The provider timed out while processing the request.",
    "Provider returned HTTP 413.":
      "The request exceeds the provider's size limit. Shorten the input or remove attachments.",
    "Provider returned HTTP 422.":
      "The provider could not process the request. Check input and settings before retrying.",
    "Rate limit or quota exceeded (HTTP 429). Wait or check the provider account.":
      "The provider reports a rate limit. Wait before retrying and check account limits.",
    "Provider returned HTTP 500.":
      "The provider reports an internal error. Wait before retrying.",
    "Provider returned HTTP 502.":
      "The provider reports that the service is temporarily unavailable. Wait before retrying.",
    "Provider returned HTTP 503.":
      "The provider reports that the service is temporarily unavailable. Wait before retrying.",
    "Provider returned HTTP 504.":
      "The provider timed out while processing the request.",
    "Provider returned HTTP 524.":
      "The provider timed out while processing the request.",
    "Provider returned HTTP 529.":
      "The provider reports it is overloaded. Wait before retrying.",
  };
  return status === undefined && message && Object.hasOwn(streaming, message)
    ? streaming[message]
    : message;
}

/** Read at most 16 KiB for two seconds; discard malformed and oversized bodies. */
export async function readProviderError(
  response: Response,
  signal?: AbortSignal | null,
): Promise<unknown> {
  if (signal?.aborted) return undefined;
  if (!response.body) return undefined;
  const reader = response.body.getReader(),
    chunks: Uint8Array[] = [];
  let length = 0,
    timer: ReturnType<typeof setTimeout> | undefined;
  let abort: (() => void) | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("timeout")), 2000);
    });
    const stopped = new Promise<never>((_, reject) => {
      abort = () =>
        reject(new DOMException("The request was aborted.", "AbortError"));
      signal?.addEventListener("abort", abort, { once: true });
    });
    while (true) {
      const part = await Promise.race([reader.read(), timeout, stopped]);
      if (part.done) break;
      length += part.value.byteLength;
      if (length > 16384) return undefined;
      chunks.push(part.value);
    }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return undefined;
  } finally {
    if (timer) clearTimeout(timer);
    if (abort) signal?.removeEventListener("abort", abort);
    void reader.cancel().catch(() => {});
  }
}
