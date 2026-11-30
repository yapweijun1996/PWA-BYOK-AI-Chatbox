import { useId } from "react";
import { translate, type Locale } from "../i18n";
import type { PriceRangeInputs, parsePriceRange } from "../model-preferences";

export function ModelPriceRange({
  locale,
  priceRange,
  parsedRange,
  onChange,
  onClear,
}: {
  locale: Locale;
  priceRange: PriceRangeInputs;
  parsedRange: ReturnType<typeof parsePriceRange>;
  onChange: (value: PriceRangeInputs) => void;
  onClear: () => void;
}) {
  const t = (text: string) => translate(locale, text);
  const rangeHelpId = useId();
  const rangeErrorId = useId();
  return (
    <details className="model-price-range">
      <summary>
        {t("Price range (USD per 1M text tokens)")}
        {parsedRange.error
          ? ` · ${t("Needs correction")}`
          : parsedRange.active
            ? ` · ${t("Active")}`
            : ""}
      </summary>
      <p id={rangeHelpId}>
        {t(
          "USD per 1M text tokens. Inclusive bounds. Enter non-negative amounts using a decimal point; models with unknown prices are excluded.",
        )}
      </p>
      <p>
        {t("Displayed rates may be rounded; filtering uses provider rates.")}
      </p>
      <div className="model-price-fields">
        {(
          [
            ["inputMin", "Minimum input price"],
            ["inputMax", "Maximum input price"],
            ["outputMin", "Minimum output price"],
            ["outputMax", "Maximum output price"],
          ] as const
        ).map(([key, label]) => (
          <label key={key}>
            {t(label)}
            <input
              type="text"
              inputMode="decimal"
              maxLength={32}
              value={priceRange[key]}
              aria-label={t(label)}
              aria-describedby={
                parsedRange.error
                  ? `${rangeHelpId} ${rangeErrorId}`
                  : rangeHelpId
              }
              aria-invalid={
                parsedRange.invalidFields?.includes(key) ? "true" : undefined
              }
              onChange={(event) => {
                onChange({ ...priceRange, [key]: event.target.value });
              }}
              placeholder={t("No limit")}
            />
          </label>
        ))}
      </div>
      {parsedRange.error && (
        <p id={rangeErrorId} className="model-range-error" role="status">
          {t(
            parsedRange.error === "order"
              ? "Minimum must not exceed maximum."
              : "Enter non-negative decimal amounts using a dot.",
          )}
        </p>
      )}
      {parsedRange.active && (
        <button
          type="button"
          className="secondary"
          onClick={() => {
            onClear();
          }}
        >
          {t("Clear price range")}
        </button>
      )}
    </details>
  );
}
