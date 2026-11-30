/** Only classify app-generated errors; unknown errors get neutral guidance. */
export function replyErrorRecovery(error?: string): { guidance: string; providerSettings: boolean } {
  const text = error ?? "";
  if (text === "Authentication failed (HTTP 401). Check this provider's key or token." ||
      text === "Access denied (HTTP 403). Check the provider's account permissions and model access." ||
      text === "Model or endpoint not found (HTTP 404). Check the provider, model ID, and server address." ||
      text === "OpenAI rejected the API key. Check the key in Providers." ||
      text === "OpenAI could not find or grant access to this model. Check the model ID and account permissions." ||
      text.startsWith("Connection failed. Check ")) {
    return { guidance: "Check the provider settings before retrying.", providerSettings: true };
  }
  if (text === "Rate limit or quota exceeded (HTTP 429). Wait or check the provider account." ||
      text === "OpenAI rate limit reached. Wait a moment and retry, or check your rate limits.") {
    return { guidance: "Wait before retrying and check the provider's rate limits and quota.", providerSettings: false };
  }
  if (/^Provider returned HTTP 5\d\d\.$/.test(text) ||
      text === "OpenAI encountered a server error. Wait a moment and retry.") {
    return { guidance: "Wait a moment before retrying; the provider may be temporarily unavailable.", providerSettings: false };
  }
  if (text === "Payment or credit limit reached (HTTP 402). Check the provider account and key limits." ||
      text === "OpenAI quota or credits are exhausted. Check your billing and usage limits before retrying.") {
    return { guidance: "Check the provider account's credits and quota before retrying.", providerSettings: false };
  }
  if (text === "The conversation exceeds the model's context limit. Start a new chat or shorten the input, then retry." ||
      text === "The request is too large for OpenAI (HTTP 413). Shorten the conversation or attachments, then retry.") {
    return { guidance: "Shorten the input or start a new chat before retrying.", providerSettings: false };
  }
  return { guidance: "Review the error before retrying. Earlier versions remain available.", providerSettings: false };
}
