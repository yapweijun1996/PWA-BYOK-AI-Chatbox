import { readProviderError } from "./provider-error-hints";
import { documentedProviderError } from "./provider-error-codes";
/** Only known provider codes are displayed; raw provider messages can contain private data. */
const errorHints: Record<string, string> = {
  context_length_exceeded:
    "The conversation exceeds the model's context limit. Start a new chat or shorten the input, then retry.",
  insufficient_quota:
    "OpenAI quota or credits are exhausted. Check your billing and usage limits before retrying.",
  rate_limit_exceeded:
    "OpenAI rate limit reached. Wait a moment and retry, or check your rate limits.",
  model_not_found:
    "OpenAI could not find or grant access to this model. Check the model ID and account permissions.",
  invalid_api_key: "OpenAI rejected the API key. Check the key in Providers.",
  unsupported_parameter:
    "OpenAI rejected a request setting for this model. Check model compatibility with Responses API and local tools.",
  invalid_value:
    "OpenAI rejected a request setting. Check the model ID and its Responses API compatibility.",
  server_error: "OpenAI encountered a server error. Wait a moment and retry.",
};
const httpStatuses: Record<string, readonly number[]> = {
  context_length_exceeded: [400, 413, 422],
  insufficient_quota: [402, 429],
  rate_limit_exceeded: [429],
  model_not_found: [400, 404],
  invalid_api_key: [401],
  unsupported_parameter: [400, 422],
  invalid_value: [400, 422],
  server_error: [500, 502, 503, 504],
};
const asRecord = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;

export function responsesErrorHint(
  value: unknown,
  status?: number,
): string | undefined {
  const error = asRecord(value);
  const code = typeof error?.code === "string" ? error.code : undefined;
  return (
    (code &&
    Object.hasOwn(errorHints, code) &&
    (status === undefined || httpStatuses[code]?.includes(status))
      ? errorHints[code]
      : undefined) ?? documentedProviderError("openai", error, status)
  );
}

export function responsesStreamFailure(event: Record<string, unknown>): string {
  const response = asRecord(event.response);
  const incomplete = asRecord(response?.incomplete_details);
  if (event.type === "response.incomplete") {
    if (incomplete?.reason === "max_output_tokens")
      return "The model reached its output limit. Partial output was retained.";
    if (incomplete?.reason === "content_filter")
      return "The provider stopped the response due to its content policy. Partial output was retained.";
    return "OpenAI returned an incomplete response. Partial output was retained; retry or shorten the input.";
  }
  return (
    responsesErrorHint(response?.error) ??
    responsesErrorHint(event.error) ??
    responsesErrorHint(event) ??
    "The provider reported an error while generating. Partial output was retained."
  );
}

/** Read a bounded body and use only recognized codes. */
export async function responsesHttpHint(
  response: Response,
  signal?: AbortSignal | null,
): Promise<string | undefined> {
  return responsesErrorHint(
    asRecord(await readProviderError(response, signal))?.error,
    response.status,
  );
}
