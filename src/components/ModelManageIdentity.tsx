import { translate, type Locale } from "../i18n";
import { searchHighlightRanges } from "../search-highlight";
import { SearchHighlight } from "./SearchHighlight";

export function ModelManageIdentity({
  id,
  description,
  locale,
  name,
  query,
}: {
  id: string;
  description: string;
  locale: Locale;
  name?: string;
  query: string;
}) {
  const t = (text: string) => translate(locale, text);
  const separator = description.indexOf(" · ");
  const provider =
    separator < 0 ? description : description.slice(0, separator);
  const detail = separator < 0 ? "" : description.slice(separator);
  return (
    <div className="model-manage-identity">
      {name && name !== id && (
        <strong className="model-manage-display-name">
          <SearchHighlight value={name} query={query} />
        </strong>
      )}
      {id.length > 28 ? (
        <details className="model-identity-details">
          <summary
            aria-label={t("Toggle full model ID for {model}").replace(
              "{model}",
              `${id} · ${description}`,
            )}
          >
            <strong
              className={`model-identity-preview${searchHighlightRanges(id, query).length ? " model-identity-preview-match" : ""}`}
              aria-hidden="true"
            >
              <SearchHighlight value={id} query={query} />
            </strong>
            <span className="model-identity-toggle" aria-hidden="true">
              <span className="model-identity-more">{t("Show full ID")}</span>
              <span className="model-identity-less">{t("Hide full ID")}</span>
            </span>
          </summary>
          <code>
            <SearchHighlight value={id} query={query} />
          </code>
        </details>
      ) : (
        <strong>
          <SearchHighlight value={id} query={query} />
        </strong>
      )}
      <small>
        <SearchHighlight value={provider} query={query} />
        {detail}
      </small>
    </div>
  );
}
