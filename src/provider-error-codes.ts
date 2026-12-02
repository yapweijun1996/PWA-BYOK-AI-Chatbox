import type { ProviderId } from "./types";

type Hint = { message: string; statuses: readonly number[] };
const hint = (message: string, ...statuses: number[]): Hint => ({
  message,
  statuses,
});
const size =
  "The request exceeds the provider's size limit. Shorten the input or remove attachments.";
const payment =
  "The provider reports a billing or payment problem. Check the provider account's payment details.";
const timeout = "The provider timed out while processing the request.";
const unavailable =
  "The provider reports that the service is temporarily unavailable. Wait before retrying.";
const invalid =
  "The provider rejected the request. Check the input and request settings.";
const rate =
  "The provider reports a rate limit. Wait before retrying and check account limits.";
const openai: Record<string, Hint> = {
  credit_balance_exhausted: hint(
    "OpenAI reports the prepaid credit balance is exhausted. Add credits before retrying.",
    429,
  ),
  organization_spend_limit_exceeded: hint(
    "OpenAI reports the organization spend limit was reached. Check the organization limit before retrying.",
    429,
  ),
  project_spend_limit_exceeded: hint(
    "OpenAI reports the project spend limit was reached. Check the project limit before retrying.",
    429,
  ),
  organization_usage_limit_exceeded: hint(
    "OpenAI reports the organization usage limit was reached. Check the usage limit before retrying.",
    429,
  ),
  slow_down: hint(
    "OpenAI asks you to slow down. Reduce the request rate and wait before retrying.",
    429,
  ),
  server_is_overloaded: hint(
    "The provider reports it is overloaded. Wait before retrying.",
    503,
  ),
};
const anthropicTypes: Record<string, Hint> = {
  billing_error: hint(payment, 402),
  request_too_large: hint(size, 413),
  timeout_error: hint(timeout, 500, 504),
  conflict_error: hint(
    "The provider reports a resource conflict. Check the current resource state before retrying.",
    409,
  ),
  api_error: hint(
    "The provider reports an internal error. Wait before retrying.",
    500,
  ),
  invalid_request_error: hint(
    "The provider rejected the request. Check request settings and account limits.",
    400,
  ),
};
const anthropicDetails: Record<string, Hint> = {
  enforced_spend_limit_reached: hint(
    "Anthropic reports an organization or workspace spend limit was reached. Check the account's limits before retrying.",
    429,
  ),
};
// OpenRouter documents these as Chat Completions error.metadata.error_type.
// The code inside a streaming error is an error code, not the HTTP 200 status.
const openrouter: Record<string, Hint> = {
  context_length_exceeded: hint(
    "The conversation exceeds the model's context limit. Start a new chat or shorten the input, then retry.",
    400,
  ),
  max_tokens_exceeded: hint(
    "The provider reports that the output token limit was reached.",
    400,
  ),
  token_limit_exceeded: hint(
    "The provider reports a token budget limit. Check usage limits or request a shorter answer.",
    400,
  ),
  string_too_long: hint(
    "The provider reports an input field is too long. Shorten your prompt or attachments.",
    400,
  ),
  authentication: hint(
    "The provider rejected the API key or token. Check the provider settings.",
    401,
  ),
  permission_denied: hint(
    "The provider denied access. Check permissions or account restrictions.",
    403,
  ),
  payment_required: hint(payment, 402),
  rate_limit_exceeded: hint(rate, 429),
  provider_overloaded: hint(
    "The provider reports it is overloaded. Wait before retrying.",
    503,
  ),
  provider_unavailable: hint(unavailable, 502),
  invalid_request: hint(invalid, 400),
  invalid_prompt: hint(invalid, 400),
  not_found: hint(
    "The provider could not find the requested resource. Check the model and provider settings.",
    404,
  ),
  precondition_failed: hint(
    "The provider reports a request precondition failed. Review the request and provider settings before retrying.",
    412,
  ),
  payload_too_large: hint(size, 413),
  unprocessable: hint(
    "The provider could not process the request. Check input and settings before retrying.",
    422,
  ),
  content_policy_violation: hint(
    "The provider blocked the request due to its content policy.",
    403,
  ),
  refusal: hint(
    "The provider declined the request. Review the input and provider policies before retrying.",
    403,
  ),
  invalid_image: hint(
    "The provider could not read an image attachment. Replace the image and retry.",
    400,
  ),
  image_too_large: hint(
    "The provider reports an image is too large. Reduce its size or dimensions and retry.",
    400,
  ),
  image_too_small: hint(
    "The provider reports an image is too small. Use a larger image and retry.",
    400,
  ),
  unsupported_image_format: hint(
    "The provider does not support an image format. Use a supported image format and retry.",
    400,
  ),
  image_not_found: hint(
    "The provider could not find an image referenced by the request. Check attachments and retry.",
    404,
  ),
  image_download_failed: hint(
    "The provider could not retrieve an image. Check its source or attach the image directly.",
    400,
  ),
  server: hint(
    "The provider reports an internal error. Wait before retrying.",
    500,
  ),
  timeout: hint(timeout, 504),
  // 'unmapped' is intentionally not mapped: the upstream cause is unknown.
};
const gemini: Record<string, Hint> = {
  ALREADY_EXISTS: hint("The provider reports a resource conflict. Check the current resource state before retrying.", 409),
  ABORTED: hint("The provider reports a resource conflict. Check the current resource state before retrying.", 409),
  OUT_OF_RANGE: hint(invalid, 400),
  UNIMPLEMENTED: hint("The provider rejected the request. Check the input and request settings.", 501),
  DATA_LOSS: hint("The provider reports an internal error. Wait before retrying.", 500),
  UNKNOWN: hint("The provider reports an internal error. Wait before retrying.", 500),
  INVALID_ARGUMENT: hint(invalid, 400),
  FAILED_PRECONDITION: hint(
    "The provider requires an account or request prerequisite. Check project and billing settings before retrying.",
    400,
  ),
  DEADLINE_EXCEEDED: hint(timeout, 504),
  INTERNAL: hint(
    "The provider reports an internal error. Wait before retrying.",
    500,
  ),
};
const record = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
function match(
  table: Record<string, Hint>,
  key: unknown,
  status?: number,
): string | undefined {
  if (typeof key !== "string" || !Object.hasOwn(table, key)) return undefined;
  const found = table[key];
  return status === undefined || found.statuses.includes(status)
    ? found.message
    : undefined;
}

/** Read only the documented fields for the active API; never expose provider prose. */
export function documentedProviderError(
  provider: ProviderId,
  value: unknown,
  status?: number,
): string | undefined {
  const outer = record(value),
    error = record(outer?.error) ?? outer;
  if (!error) return undefined;
  if (provider === "openai") return match(openai, error.code, status);
  if (provider === "anthropic") {
    const detail = record(error.details);
    const spend =
      error.type === "rate_limit_error"
        ? match(anthropicDetails, detail?.error_code, status)
        : undefined;
    return spend ?? match(anthropicTypes, error.type, status);
  }
  if (provider === "gemini") return match(gemini, error.status, status);
  if (provider === "openrouter") {
    const numeric =
      typeof error.code === "number" && Number.isInteger(error.code)
        ? error.code
        : undefined;
    if (status !== undefined && numeric !== undefined && numeric !== status)
      return undefined;
    return match(
      openrouter,
      record(error.metadata)?.error_type,
      status ?? numeric,
    );
  }
  return undefined;
}
