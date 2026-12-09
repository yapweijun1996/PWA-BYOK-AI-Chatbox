import type { Locale } from "./i18n";
import { providerErrorHint, readProviderError } from "./provider-error-hints";
import { ProviderRequestError } from "./provider-transport";

export async function transcribeVoice(blob: Blob, key: string, locale: Locale, signal: AbortSignal): Promise<string> {
  const form = new FormData();
  const extension = blob.type.includes("mp4") ? "mp4" : blob.type.includes("ogg") ? "ogg" : "webm";
  form.append("file", blob, `recording.${extension}`);
  form.append("model", "gpt-4o-mini-transcribe");
  form.append("language", locale === "zh-CN" ? "zh" : locale);
  let response: Response;
  try {
    response = await fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST", headers: { Authorization: `Bearer ${key}` }, body: form, signal,
    });
  } catch (error) {
    signal.throwIfAborted();
    throw new ProviderRequestError("Connection failed. Check your connection and whether this provider permits browser requests (CORS).", "network");
  }
  if (!response.ok) {
    const hint = /json/i.test(response.headers.get("content-type") ?? "")
      ? providerErrorHint("openai", await readProviderError(response, signal), response.status) : undefined;
    signal.throwIfAborted();
    const fallback: Record<number, string> = {
      401: "Authentication failed (HTTP 401). Check this provider's key or token.",
      402: "Payment or credit limit reached (HTTP 402). Check the provider account and key limits.",
      404: "Model or endpoint not found (HTTP 404). Check the provider, model ID, and server address.",
      403: "Access denied (HTTP 403). Check the provider's account permissions and model access.",
      429: "Rate limit or quota exceeded (HTTP 429). Wait or check the provider account.",
    };
    throw new ProviderRequestError(hint ?? fallback[response.status] ?? `Provider returned HTTP ${response.status}.`);
  }
  const result: unknown = await response.json();
  return result && typeof result === "object" && "text" in result && typeof result.text === "string" ? result.text.trim() : "";
}
