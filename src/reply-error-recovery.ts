/** Only classify app-generated errors; unknown errors get neutral guidance. */
export function replyErrorRecovery(error?: string): {
  guidance: string;
  providerSettings: boolean;
  chooseModel?: boolean;
} {
  const text = error ?? "";
  if (
    [
      "Provider returned HTTP 400.",
      "Provider returned HTTP 415.",
      "Provider returned HTTP 422.",
      "Provider returned HTTP 501.",
      "OpenAI rejected the Responses API request (HTTP 400). Check the model and its supported settings, then retry.",
      "OpenAI rejected a request setting for this model. Check model compatibility with Responses API and local tools.",
      "OpenAI rejected a request setting. Check the model ID and its Responses API compatibility.",
      "The provider rejected a request setting for this model. Check the model and its supported settings.",
      "The provider returned invalid streaming data. Partial output was retained.",
      "The provider returned no text. Check model compatibility or safety filters.",
      "Responses API data is invalid or exceeds the supported size. Check model compatibility and retry.",
    ].includes(text)
  ) {
    return {
      guidance:
        "Check the provider, model and request settings, or choose another model.",
      providerSettings: true,
      chooseModel: true,
    };
  }
  if (
    text ===
    "The provider returned an invalid or oversized tool call. No code was executed for this round."
  ) {
    return {
      guidance: "Try another model or turn off local tools before retrying.",
      providerSettings: false,
      chooseModel: true,
    };
  }
  if (
    text ===
    "The model requested more tools after the reply limit. No further code was run."
  ) {
    return {
      guidance:
        "Break the task into smaller steps, or turn off local tools before retrying.",
      providerSettings: false,
      chooseModel: true,
    };
  }
  if (
    text ===
    "Selected reasoning effort is not supported by this model. Choose a supported level or Model default."
  ) {
    return {
      guidance:
        "Choose Model default or a supported reasoning effort in the composer or provider settings.",
      providerSettings: true,
      chooseModel: true,
    };
  }
  if (
    text ===
      "The model reached its output limit. Partial output was retained." ||
    text ===
      "OpenAI returned an incomplete response. Partial output was retained; retry or shorten the input."
  ) {
    return {
      guidance: "Continue in a new message or request a shorter answer.",
      providerSettings: false,
    };
  }
  if (
    text ===
    "The provider stopped the response due to its content policy. Partial output was retained." ||
    text === "The provider blocked the request due to its content policy."
  ) {
    return {
      guidance:
        "Review the provider's content policy and your input before retrying.",
      providerSettings: false,
    };
  }
  if (
    text === "The provider reported an error while generating." ||
    text ===
      "The provider reported an error while generating. Partial output was retained."
  ) {
    return {
      guidance:
        "Try again or choose a different model if the problem persists.",
      providerSettings: false,
      chooseModel: true,
    };
  }
  if (
    text === "Provider returned HTTP 408." ||
    text === "Provider returned HTTP 504." ||
    text === "Provider returned HTTP 524." ||
    text ===
      "The response was interrupted before completion. Partial output was retained."
  ) {
    return {
      guidance:
        "The response may have timed out or been interrupted. Check the connection before retrying.",
      providerSettings: false,
    };
  }
  if (
    text === "Provider returned HTTP 529." ||
    text === "The provider reports it is overloaded. Wait before retrying."
  ) {
    return {
      guidance:
        "The provider may be overloaded. Wait a moment before retrying.",
      providerSettings: false,
    };
  }
  if (
    text ===
      "Authentication failed (HTTP 401). Check this provider's key or token." ||
    text ===
      "Access denied (HTTP 403). Check the provider's account permissions and model access." ||
    text ===
      "Model or endpoint not found (HTTP 404). Check the provider, model ID, and server address." ||
    text === "OpenAI rejected the API key. Check the key in Providers." ||
    text ===
      "OpenAI could not find or grant access to this model. Check the model ID and account permissions." ||
    text ===
      "The provider could not find or grant access to this model. Check the model ID and account permissions." ||
    text.startsWith("Connection failed. Check ")
  ) {
    return {
      guidance: "Check the provider settings before retrying.",
      providerSettings: true,
      chooseModel:
        text ===
          "Model or endpoint not found (HTTP 404). Check the provider, model ID, and server address." ||
        text ===
          "OpenAI could not find or grant access to this model. Check the model ID and account permissions." ||
        text ===
          "The provider could not find or grant access to this model. Check the model ID and account permissions.",
    };
  }
  if (
    text ===
      "Rate limit or quota exceeded (HTTP 429). Wait or check the provider account." ||
    text ===
      "OpenAI rate limit reached. Wait a moment and retry, or check your rate limits."
  ) {
    return {
      guidance:
        "Wait before retrying and check the provider's rate limits and quota.",
      providerSettings: false,
    };
  }
  if (
    /^Provider returned HTTP 5\d\d\.$/.test(text) ||
    text === "OpenAI encountered a server error. Wait a moment and retry."
  ) {
    return {
      guidance:
        "Wait a moment before retrying; the provider may be temporarily unavailable.",
      providerSettings: false,
    };
  }
  if (
    text ===
      "Payment or credit limit reached (HTTP 402). Check the provider account and key limits." ||
    text ===
      "OpenAI quota or credits are exhausted. Check your billing and usage limits before retrying." ||
    text ===
      "The provider reports insufficient quota or credits. Check billing and usage limits before retrying."
  ) {
    return {
      guidance:
        "Check the provider account's credits and quota before retrying.",
      providerSettings: false,
    };
  }
  if (
    text === "Provider returned HTTP 413." ||
    text ===
      "The conversation exceeds the model's context limit. Start a new chat or shorten the input, then retry." ||
    text ===
      "The request is too large for OpenAI (HTTP 413). Shorten the conversation or attachments, then retry."
  ) {
    return {
      guidance: "Shorten the input or start a new chat before retrying.",
      providerSettings: false,
      chooseModel: true,
    };
  }
  return {
    guidance: "Review the error before retrying.",
    providerSettings: false,
  };
}
