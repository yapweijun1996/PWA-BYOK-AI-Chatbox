import {
  effortFor,
  modelEffortInfo,
  unsupportedModelEffort,
} from "../reasoning-effort";
import type { ProviderId } from "../types";

export function ReasoningEffortOptions({
  provider,
  model,
  value,
  t,
}: {
  provider: ProviderId;
  model: string;
  value: unknown;
  t: (text: string) => string;
}) {
  const current = effortFor(provider, value);
  const info = modelEffortInfo(provider, model);
  return (
    <>
      {unsupportedModelEffort(provider, model, current) && (
        <option value={current} disabled>
          {t("{level} (not supported by this model)").replace(
            "{level}",
            current,
          )}
        </option>
      )}
      {info.options.map((effort) => (
        <option key={effort} value={effort}>
          {t(effort === "default" ? "Model default" : effort)}
        </option>
      ))}
    </>
  );
}
