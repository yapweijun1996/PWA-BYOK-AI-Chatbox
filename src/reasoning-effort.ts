import type { ProviderId } from "./types";

export const effortValues = [
  "default",
  "none",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
] as const;
export type ReasoningEffort = (typeof effortValues)[number];
export const validEffort = (value: unknown): value is ReasoningEffort =>
  typeof value === "string" &&
  (effortValues as readonly string[]).includes(value);

/** Wire-format values accepted by each adapter, not a claim about a specific model. */
export function effortOptions(
  provider: ProviderId,
): readonly ReasoningEffort[] {
  if (provider === "anthropic")
    return ["default", "low", "medium", "high", "xhigh", "max"];
  if (provider === "gemini")
    return ["default", "minimal", "low", "medium", "high", "xhigh"];
  return effortValues;
}
export const effortFor = (
  provider: ProviderId,
  value: unknown,
): ReasoningEffort =>
  validEffort(value) && effortOptions(provider).includes(value)
    ? value
    : "default";

// Exact API model IDs only; snapshots, aliases, compatible endpoints and routed
// providers deliberately stay unknown. See docs/MODEL-REASONING-EFFORT.md.
const openaiStandard = [
  "none",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
] as const;
const openaiDeep = ["low", "medium", "high", "xhigh", "max"] as const;
const openaiFive = ["none", "low", "medium", "high", "xhigh"] as const;
const geminiFlash = ["minimal", "low", "medium", "high"] as const;
const geminiPro = ["low", "medium", "high"] as const;
const anthropicMax = ["low", "medium", "high", "max"] as const;
const documented: Partial<
  Record<ProviderId, Record<string, readonly ReasoningEffort[]>>
> = {
  openai: {
    "gpt-6-luna": openaiStandard,
    "gpt-6-sol": openaiStandard,
    "gpt-6.1-terra": openaiStandard,
    "gpt-6-astra": openaiDeep,
    "gpt-6.1-sol": openaiDeep,
    "gpt-5.5": openaiFive,
    "gpt-5.4": openaiFive,
    "gpt-5.2": openaiFive,
    "gpt-5.1": ["none", "low", "medium", "high"],
  },
  gemini: {
    "gemini-3-pro-preview": ["low", "high"],
    "gemini-3-flash-preview": geminiFlash,
    "gemini-3.1-pro-preview": geminiPro,
    "gemini-3.1-flash-lite": geminiFlash,
    "gemini-3.1-flash-lite-image": ["minimal", "high"],
  },
  anthropic: {
    "claude-opus-4-6": anthropicMax,
    "claude-sonnet-4-6": anthropicMax,
    "claude-haiku-5-5": ["low", "medium", "high", "xhigh", "max"],
  },
};
export function modelEffortInfo(provider: ProviderId, model: string) {
  const id = model.trim().toLowerCase();
  const models = documented[provider];
  const supported =
    models && Object.hasOwn(models, id) ? models[id] : undefined;
  const partial =
    provider === "openai" && (id === "gpt-6.2-astra" || id === "gpt-6.2-sol");
  return {
    source: supported
      ? ("documented" as const)
      : partial
        ? ("partial" as const)
        : ("unknown" as const),
    options: supported
      ? ["default" as const, ...supported]
      : partial
        ? effortOptions(provider).filter((value) => value !== "none")
        : effortOptions(provider),
  };
}
export function effortSupportMessage(
  provider: ProviderId,
  model: string,
): string {
  const { source } = modelEffortInfo(provider, model);
  return source === "documented"
    ? "Available levels are based on provider documentation."
    : source === "partial"
      ? "Known restrictions are based on provider documentation; other levels are not verified."
      : "Supported levels are not verified for this model.";
}
export function unsupportedModelEffort(
  provider: ProviderId,
  model: string,
  value: unknown,
): boolean {
  const effort = effortFor(provider, value);
  const info = modelEffortInfo(provider, model);
  return info.source !== "unknown" && !info.options.includes(effort);
}
export function assertModelEffort(
  provider: ProviderId,
  model: string,
  value: unknown,
): void {
  if (unsupportedModelEffort(provider, model, value))
    throw new Error(
      "Selected reasoning effort is not supported by this model. Choose a supported level or Model default.",
    );
}
export function cleanModelEfforts(
  provider: ProviderId,
  value: unknown,
): Record<string, ReasoningEffort> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return undefined;
  const entries = Object.entries(value)
    .filter(
      ([key, effort]) =>
        key.length > 0 &&
        key.length <= 256 &&
        effortFor(provider, effort) !== "default",
    )
    .slice(0, 500);
  return entries.length
    ? (Object.fromEntries(entries) as Record<string, ReasoningEffort>)
    : undefined;
}
