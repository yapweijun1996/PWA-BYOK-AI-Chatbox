import { translate, type Locale } from "../i18n";

export function ModelManageIdentity({
  id,
  description,
  locale,
  name,
}: {
  id: string;
  description: string;
  locale: Locale;
  name?: string;
}) {
  const t = (text: string) => translate(locale, text);
  return (
    <div className="model-manage-identity">
      {name && name !== id && (
        <strong className="model-manage-display-name">{name}</strong>
      )}
      {id.length > 28 ? (
        <details className="model-identity-details">
          <summary
            aria-label={t("Toggle full model ID for {model}").replace(
              "{model}",
              `${id} · ${description}`,
            )}
          >
            <strong className="model-identity-preview" aria-hidden="true">
              {id}
            </strong>
            <span className="model-identity-toggle" aria-hidden="true">
              <span className="model-identity-more">{t("Show full ID")}</span>
              <span className="model-identity-less">{t("Hide full ID")}</span>
            </span>
          </summary>
          <code>{id}</code>
        </details>
      ) : (
        <strong>{id}</strong>
      )}
      <small>{description}</small>
    </div>
  );
}
