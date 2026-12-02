import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { RefObject } from "react";
import {
  Brain,
  Check,
  ChevronDown,
  CircleAlert,
  Cpu,
  Image,
  Layers2,
  LoaderCircle,
  Sparkles,
  Star,
  X,
} from "lucide-react";
import { ModelPriceRange } from "./ModelPriceRange";
import { ModelShortcutManager } from "./ModelShortcutManager";
import { SearchHighlight } from "./SearchHighlight";
import { translate } from "../i18n";
import type { Locale } from "../i18n";
import { compactModelName } from "../model-options";
import {
  matchesPrice,
  matchesPriceRange,
  parsePriceRange,
  sortModelSelections,
  modelKey,
  type FrequentModelSort,
  type PriceRangeInputs,
  type ModelPriceFilter,
  type ModelReference,
  type ModelSelection,
} from "../model-preferences";
import { catalogRefreshRecommended } from "../model-catalog-freshness";
import { indexModels, searchModelIndex } from "../model-search";
import type { ModelOption } from "../model-options";
import { labels } from "../types";
import type { ProviderId } from "../types";

export type ModelGroup = {
  provider: ProviderId;
  endpoint?: string;
  updatedAt?: number;
  options: ModelOption[];
};
type ModelWindow = {
  start: number;
  end: number;
  history: Array<{ start: number; end: number }>;
};
const modelPageSize = 30;
const maxVisibleModels = 150;
const emptyPriceRange: PriceRangeInputs = {
  inputMin: "",
  inputMax: "",
  outputMin: "",
  outputMax: "",
};

export function ModelSelector({
  locale,
  autoFocusSearch,
  provider,
  selected,
  groups,
  favorites,
  selections,
  onToggleFavorite,
  onMoveFavorite,
  onRemoveFavorites,
  onRestoreFavorites,
  onRemoveUsage,
  onClearUsage,
  frequentSort,
  onFrequentSort,
  onLoad,
  onSelect,
  onSettings,
  triggerRef,
  topbarStatus,
  modelId,
  unavailableReason,
  triggerLabel,
}: {
  locale: Locale;
  autoFocusSearch: boolean;
  provider: ProviderId;
  selected?: ModelOption;
  groups: ModelGroup[];
  favorites: ModelReference[];
  selections: ModelSelection[];
  onToggleFavorite: (provider: ProviderId, id: string) => void;
  onMoveFavorite: (provider: ProviderId, id: string, direction: -1 | 1) => void;
  onRemoveFavorites: (selected: ModelReference[]) => Promise<boolean>;
  onRestoreFavorites: (
    before: ModelReference[],
    removed: ModelReference[],
  ) => Promise<"saved" | "limit" | "failed">;
  onRemoveUsage: (provider: ProviderId, id: string) => void;
  onClearUsage: () => Promise<boolean>;
  frequentSort: FrequentModelSort;
  onFrequentSort: (value: FrequentModelSort) => void;
  onLoad: (provider: ProviderId) => Promise<ModelOption[]>;
  onSelect: (provider: ProviderId, option: ModelOption) => void;
  onSettings: (provider?: ProviderId) => void;
  triggerRef?: RefObject<HTMLButtonElement | null>;
  topbarStatus?: string;
  modelId?: string;
  unavailableReason?: (
    provider: ProviderId,
    option: ModelOption,
  ) => string | undefined;
  triggerLabel?: string;
}) {
  const t = (text: string) => translate(locale, text);
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const restoreFocus = useRef(true);
  const loadingRef = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const pendingMore = useRef<
    { provider: ProviderId; offset: number } | undefined
  >(undefined);
  const headingId = useId();
  const id = useId();
  const searchHelpId = useId();
  const keyboardHelpId = useId();
  const [query, setQuery] = useState("");
  const [providerFilter, setProviderFilter] = useState<ProviderId | "all">(
    "all",
  );
  const [capabilityFilter, setCapabilityFilter] = useState<
    "all" | "vision" | "reasoning" | "both"
  >("all");
  const [priceFilter, setPriceFilter] = useState<ModelPriceFilter>("all");
  const [priceRange, setPriceRange] =
    useState<PriceRangeInputs>(emptyPriceRange);
  const parsedRange = useMemo(() => parsePriceRange(priceRange), [priceRange]);
  const [scope, setScope] = useState<"all" | "favorites" | "frequent">("all");
  const favoriteKeys = useMemo(
    () => new Set(favorites.map((row) => modelKey(row.provider, row.id))),
    [favorites],
  );
  const frequent = useMemo(
    () => sortModelSelections(selections, frequentSort),
    [selections, frequentSort],
  );
  const favoriteRank = useMemo(
    () =>
      new Map(
        favorites.map((row, index) => [modelKey(row.provider, row.id), index]),
      ),
    [favorites],
  );
  const frequentRank = useMemo(
    () =>
      new Map(
        frequent.map((row, index) => [modelKey(row.provider, row.id), index]),
      ),
    [frequent],
  );
  const frequentKeys = useMemo(
    () => new Set(frequent.map((row) => modelKey(row.provider, row.id))),
    [frequent],
  );
  const [now, setNow] = useState(Date.now);
  const [feedback, setFeedback] = useState<
    Partial<
      Record<
        ProviderId,
        {
          status: "loading" | "success" | "empty" | "error";
          count?: number;
          message?: string;
          endpoint?: string;
        }
      >
    >
  >({});
  const [loading, setLoading] = useState<ProviderId>();
  const [open, setOpen] = useState(false);
  const [windows, setWindows] = useState<
    Partial<Record<ProviderId, ModelWindow>>
  >({});
  const [announcement, setAnnouncement] = useState("");
  useEffect(() => {
    if (!open) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, [open]);
  const name = selected ? compactModelName(selected) : t("Choose model");
  const keyword = query.trim();
  const indexes = useMemo(
    () =>
      open
        ? groups.map((group) => ({
            provider: group.provider,
            updatedAt: group.updatedAt,
            endpoint: group.endpoint,
            index: indexModels(group.provider, group.options),
          }))
        : [],
    [open, groups],
  );
  const matches = useMemo(() => {
    const rank = scope === "favorites" ? favoriteRank : frequentRank;
    return indexes
      .filter(
        (group) =>
          providerFilter === "all" || group.provider === providerFilter,
      )
      .map((group) => {
        const options = searchModelIndex(group.index, keyword).filter(
          (option) =>
            !parsedRange.error &&
            (capabilityFilter === "all" ||
              (capabilityFilter === "both"
                ? option.vision === true && option.reasoning === true
                : option[capabilityFilter] === true)) &&
            matchesPrice(option, priceFilter) &&
            (!parsedRange.active ||
              (parsedRange.bounds !== undefined &&
                matchesPriceRange(option, parsedRange.bounds))) &&
            (scope === "all" ||
              (scope === "favorites" ? favoriteKeys : frequentKeys).has(
                modelKey(group.provider, option.id),
              )),
        );
        if (scope !== "all")
          options.sort(
            (a, b) =>
              (rank.get(modelKey(group.provider, a.id)) ?? Infinity) -
              (rank.get(modelKey(group.provider, b.id)) ?? Infinity),
          );
        return {
          provider: group.provider,
          updatedAt: group.updatedAt,
          endpoint: group.endpoint,
          options,
        };
      })
      .sort((a, b) =>
        scope === "all"
          ? Number(b.provider === provider) - Number(a.provider === provider)
          : (rank.get(modelKey(a.provider, a.options[0]?.id ?? "")) ??
              Infinity) -
            (rank.get(modelKey(b.provider, b.options[0]?.id ?? "")) ??
              Infinity),
      );
  }, [
    indexes,
    provider,
    keyword,
    providerFilter,
    capabilityFilter,
    priceFilter,
    parsedRange,
    scope,
    favoriteKeys,
    frequentKeys,
    favoriteRank,
    frequentRank,
  ]);
  const matchCount = matches.reduce(
    (total, group) => total + group.options.length,
    0,
  );
  const filtering =
    Boolean(keyword) ||
    providerFilter !== "all" ||
    capabilityFilter !== "all" ||
    priceFilter !== "all" ||
    parsedRange.active ||
    scope !== "all";
  const resultAnnouncement =
    filtering && !parsedRange.error
      ? t(
          matchCount === 1
            ? "{count} matching model"
            : "{count} matching models",
        ).replace("{count}", String(matchCount))
      : "";
  useLayoutEffect(() => {
    const pending = pendingMore.current;
    if (!pending || !dialog.current?.open) return;
    const group = Array.from(
      dialog.current.querySelectorAll<HTMLElement>(".model-results section"),
    ).find((element) => element.dataset.provider === pending.provider);
    group
      ?.querySelectorAll<HTMLButtonElement>(".model-option")
      [pending.offset]?.focus();
    pendingMore.current = undefined;
  }, [windows]);
  useLayoutEffect(() => {
    if (!open || !dialog.current || dialog.current.open) return;
    dialog.current.showModal();
    if (autoFocusSearch) search.current?.focus();
    else heading.current?.focus();
  }, [open, autoFocusSearch]);
  const closeModelDialog = () => {
    dialog.current?.close();
    setOpen(false);
  };
  const moveModelFocus = (direction: 1 | -1, current?: HTMLElement) => {
    const buttons = Array.from(
      dialog.current?.querySelectorAll<HTMLButtonElement>(".model-option") ??
        [],
    );
    if (!buttons.length) return;
    const index = current ? buttons.indexOf(current as HTMLButtonElement) : -1;
    const next =
      index < 0
        ? direction === 1
          ? 0
          : buttons.length - 1
        : index + direction;
    buttons[next]?.focus();
  };
  const load = async (id: ProviderId) => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    const endpoint = groups.find((group) => group.provider === id)?.endpoint;
    setLoading(id);
    setFeedback((current) => ({
      ...current,
      [id]: { status: "loading", endpoint },
    }));
    setAnnouncement(
      t("Loading models for {provider}.").replace("{provider}", labels[id]),
    );
    try {
      const options = await onLoad(id);
      if (!mounted.current) return;
      setWindows((current) => {
        if (!current[id]) return current;
        const next = { ...current };
        delete next[id];
        return next;
      });
      setFeedback((current) => ({
        ...current,
        [id]: {
          status: options.length ? "success" : "empty",
          count: options.length,
          endpoint,
        },
      }));
      if (!options.length) {
        setAnnouncement(
          t("No models were listed. Enter the model ID in Providers."),
        );
      } else {
        setAnnouncement(
          t(
            options.length === 1
              ? "Loaded one model for {provider}."
              : "Loaded {count} models for {provider}.",
          )
            .replace("{count}", String(options.length))
            .replace("{provider}", labels[id]),
        );
      }
    } catch (error) {
      if (!mounted.current) return;
      const raw = error instanceof Error ? error.message : "";
      const message =
        raw.startsWith("Authentication failed (HTTP 401).") ||
        raw ===
          "The provider rejected the API key or token. Check the provider settings."
          ? "Authentication failed. Check this provider’s API key."
          : raw.startsWith("Access denied (HTTP 403).") ||
              raw ===
                "The provider denied access. Check permissions or account restrictions."
            ? "Access denied. Check this provider’s account permissions."
            : raw.startsWith("Rate limit or quota exceeded (HTTP 429).") ||
                raw ===
                  "The provider reports a rate limit. Wait before retrying and check account limits." ||
                raw ===
                  "OpenAI asks you to slow down. Reduce the request rate and wait before retrying."
              ? "Rate limit or quota exceeded. Wait or check this provider’s account."
              : raw.startsWith("OpenAI reports the prepaid credit balance") ||
                  raw.startsWith(
                    "OpenAI reports the organization spend limit",
                  ) ||
                  raw.startsWith("OpenAI reports the project spend limit") ||
                  raw.startsWith(
                    "OpenAI reports the organization usage limit",
                  ) ||
                  raw.startsWith(
                    "Anthropic reports an organization or workspace spend limit",
                  ) ||
                  raw ===
                    "The provider reports a billing or payment problem. Check the provider account's payment details." ||
                  raw ===
                    "The provider reports insufficient quota or credits. Check billing and usage limits before retrying." ||
                  raw ===
                    "Payment or credit limit reached (HTTP 402). Check the provider account and key limits."
                ? "Check the provider account's credits and quota before retrying."
                : raw === "Provider returned HTTP 529." ||
                    raw ===
                      "The provider reports it is overloaded. Wait before retrying."
                  ? "The provider may be overloaded. Wait a moment before retrying."
                  : "Could not load models. Check the connection and provider settings.";
      setFeedback((current) => ({
        ...current,
        [id]: { status: "error", message, endpoint },
      }));
      setAnnouncement(`${labels[id]}: ${t(message)}`);
    } finally {
      loadingRef.current = false;
      if (mounted.current) setLoading(undefined);
    }
  };

  return (
    <>
      <button
        className={`model-pill${topbarStatus ? " topbar-model" : ""}`}
        data-model-id={modelId}
        type="button"
        ref={(element) => {
          trigger.current = element;
          if (triggerRef) triggerRef.current = element;
        }}
        title={
          triggerLabel
            ? `${t(triggerLabel)} · ${labels[provider]} · ${name}`
            : topbarStatus
              ? `${labels[provider]} · ${modelId || name} · ${t(topbarStatus)}`
              : selected?.id || name
        }
        aria-label={
          triggerLabel
            ? `${t(triggerLabel)} · ${labels[provider]} · ${name}`
            : topbarStatus
              ? `${t("Choose model in topbar")} · ${labels[provider]} · ${name} · ${t(topbarStatus)}`
              : selected
                ? `${t("Choose model")} · ${name}`
                : name
        }
        aria-haspopup="dialog"
        aria-controls={id}
        onClick={() => {
          setQuery("");
          setProviderFilter("all");
          setCapabilityFilter("all");
          setPriceFilter("all");
          setPriceRange(emptyPriceRange);
          setScope("all");
          setWindows({});
          setAnnouncement("");
          restoreFocus.current = true;
          setOpen(true);
        }}
      >
        {topbarStatus && <Sparkles size={18} aria-hidden="true" />}
        <span>{triggerLabel ? t(triggerLabel) : name}</span>
        {topbarStatus && (
          <span
            className="provider-dot"
            data-state={topbarStatus}
            title={t(topbarStatus)}
          />
        )}
        <ChevronDown size={topbarStatus ? 18 : 15} aria-hidden="true" />
      </button>
      <dialog
        className="model-dialog"
        id={id}
        ref={dialog}
        aria-labelledby={headingId}
        onCancel={(event) => {
          event.preventDefault();
          event.stopPropagation();
          closeModelDialog();
        }}
        onClose={() => {
          if (dialog.current?.open) return;
          setOpen(false);
          if (restoreFocus.current && trigger.current?.isConnected)
            trigger.current.focus();
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) closeModelDialog();
        }}
      >
        {open && (
          <div className="model-dialog-content">
            <div className="model-dialog-heading">
              <h2 id={headingId} ref={heading} tabIndex={-1}>
                {t("Choose model")}
              </h2>
              <button
                className="icon"
                type="button"
                aria-label={t("Close model selector")}
                onClick={closeModelDialog}
              >
                <X size={19} aria-hidden="true" />
              </button>
            </div>
            <div className="model-search-block">
              <input
                className="model-search"
                ref={search}
                type="search"
                aria-label={t("Search models")}
                aria-describedby={`${searchHelpId} ${keyboardHelpId}`}
                placeholder={t("Search models")}
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setWindows({});
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.nativeEvent.isComposing)
                    event.preventDefault();
                  if (
                    event.key === "ArrowDown" &&
                    !event.nativeEvent.isComposing &&
                    !event.altKey &&
                    !event.ctrlKey &&
                    !event.metaKey &&
                    !event.shiftKey
                  ) {
                    event.preventDefault();
                    moveModelFocus(1);
                  }
                  if (
                    event.key === "Escape" &&
                    query &&
                    !event.nativeEvent.isComposing
                  ) {
                    event.preventDefault();
                    event.stopPropagation();
                    setQuery("");
                    setWindows({});
                  }
                }}
              />
              <div className="model-filters">
                <label>
                  {t("Provider")}
                  <select
                    aria-label={t("Filter by provider")}
                    value={providerFilter}
                    onChange={(event) => {
                      setProviderFilter(
                        event.target.value as ProviderId | "all",
                      );
                      setWindows({});
                    }}
                  >
                    <option value="all">{t("All")}</option>
                    {groups.map((group) => (
                      <option key={group.provider} value={group.provider}>
                        {labels[group.provider]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {t("Capability")}
                  <select
                    aria-label={t("Filter by capability")}
                    value={capabilityFilter}
                    onChange={(event) => {
                      setCapabilityFilter(
                        event.target.value as
                          "all" | "vision" | "reasoning" | "both",
                      );
                      setWindows({});
                    }}
                  >
                    <option value="all">{t("All")}</option>
                    <option value="vision">{t("Image input")}</option>
                    <option value="reasoning">{t("Reasoning")}</option>
                    <option value="both">{t("Image + reasoning")}</option>
                  </select>
                </label>
                <label>
                  {t("Text token price")}
                  <select
                    aria-label={t("Filter by text token price")}
                    value={priceFilter}
                    onChange={(event) => {
                      setPriceFilter(event.target.value as ModelPriceFilter);
                      setWindows({});
                    }}
                  >
                    <option value="all">{t("All prices")}</option>
                    <option value="zero">
                      {t("Zero input and output rates")}
                    </option>
                    <option value="paid">{t("Nonzero text token rate")}</option>
                    <option value="unknown">{t("Price unknown")}</option>
                  </select>
                </label>
              </div>
              <p
                id={keyboardHelpId}
                className={
                  autoFocusSearch ? "model-keyboard-hint" : "visually-hidden"
                }
              >
                {t(
                  "Press Down Arrow to focus the first model. Use Up and Down to move between models; use Tab for filters, favorites, provider actions, and page controls.",
                )}
              </p>
            </div>
            <p className="visually-hidden" role="status" aria-atomic="true">
              {resultAnnouncement}
            </p>
            <p className="visually-hidden" role="status" aria-atomic="true">
              {announcement}
            </p>
            <div className="model-results">
              <p id={searchHelpId} className="hint model-search-hint">
                {t(
                  "Search covers configured and loaded models. Load a provider to search its list.",
                )}
              </p>
              <div
                className="model-scopes"
                role="group"
                aria-label={t("Model lists")}
              >
                {(
                  [
                    ["all", "All models"],
                    ["favorites", "Favorites"],
                    ["frequent", "Frequently used"],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={scope === value}
                    onClick={() => {
                      setScope(value);
                      setWindows({});
                    }}
                  >
                    {t(label)}
                  </button>
                ))}
              </div>
              <ModelPriceRange
                locale={locale}
                priceRange={priceRange}
                parsedRange={parsedRange}
                onChange={(value) => {
                  setPriceRange(value);
                  setWindows({});
                }}
                onClear={() => {
                  setPriceRange(emptyPriceRange);
                  setWindows({});
                }}
              />
              <ModelShortcutManager
                locale={locale}
                favorites={favorites}
                groups={groups}
                selections={selections}
                frequent={frequent}
                frequentSort={frequentSort}
                onToggleFavorite={onToggleFavorite}
                onMoveFavorite={onMoveFavorite}
                onRemoveFavorites={onRemoveFavorites}
                onRestoreFavorites={onRestoreFavorites}
                onRemoveUsage={onRemoveUsage}
                onClearUsage={onClearUsage}
                onFrequentSort={(value) => {
                  onFrequentSort(value);
                  setWindows({});
                }}
                focusSearch={() => search.current?.focus()}
                announce={setAnnouncement}
              />
              {!filtering && (favorites.length > 0 || frequent.length > 0) && (
                <div className="model-quick-lists">
                  {(
                    [
                      ["Favorite models", favorites],
                      ["Frequently used", frequent],
                    ] as const
                  ).map(
                    ([label, entries]) =>
                      entries.length > 0 && (
                        <div key={label} className="model-quick-list">
                          <h3>{t(label)}</h3>
                          <div className="model-quick-items">
                            {entries.slice(0, 5).map((entry) => {
                              const option = groups
                                .find(
                                  (group) => group.provider === entry.provider,
                                )
                                ?.options.find(
                                  (row) => row.id === entry.id,
                                ) ?? { id: entry.id };
                              const reason = unavailableReason?.(
                                entry.provider,
                                option,
                              );
                              return (
                                <button
                                  key={modelKey(entry.provider, entry.id)}
                                  type="button"
                                  aria-disabled={Boolean(reason)}
                                  title={
                                    reason
                                      ? t(reason)
                                      : `${labels[entry.provider]} · ${entry.id}`
                                  }
                                  onClick={() => {
                                    if (reason) return;
                                    onSelect(entry.provider, option);
                                    closeModelDialog();
                                  }}
                                >
                                  <span>{compactModelName(option)}</span>
                                  <small>
                                    {labels[entry.provider]}
                                    {reason ? ` · ${t(reason)}` : ""}
                                  </small>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ),
                  )}
                  {frequent.length > 0 && (
                    <p>
                      {t(
                        "Frequently used counts reply attempts started on this device.",
                      )}
                    </p>
                  )}
                </div>
              )}
              <details className="model-capability-guide">
                <summary>{t("About capability labels")}</summary>
                <p>
                  {t(
                    "Capability labels come from provider metadata. Missing labels mean unknown, not unsupported. Availability and cost may vary.",
                  )}
                </p>
                <p>
                  {t(
                    "Image input means the provider lists image support. Reasoning means the provider lists reasoning support; output and controls may differ.",
                  )}
                </p>
              </details>
              {filtering && (
                <p className="hint model-match-count" aria-hidden="true">
                  {resultAnnouncement}
                </p>
              )}
              {filtering && !parsedRange.error && matchCount === 0 && (
                <div className="model-empty-results">
                  <p className="hint">
                    {t(
                      scope === "favorites"
                        ? "No favorite models match. Adjust filters or star a model."
                        : scope === "frequent"
                          ? "No frequently used models match. Adjust filters or start a reply."
                          : "No matching models in loaded lists. Change the search or load a provider.",
                    )}
                  </p>
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => {
                      setQuery("");
                      setProviderFilter("all");
                      setCapabilityFilter("all");
                      setPriceFilter("all");
                      setPriceRange(emptyPriceRange);
                      setScope("all");
                      setWindows({});
                      search.current?.focus();
                    }}
                  >
                    {t("Clear search and filters")}
                  </button>
                </div>
              )}
              {capabilityFilter !== "all" && (
                <p className="hint model-filter-note">
                  {t(
                    "Only models with this capability listed are shown; missing information means unknown.",
                  )}
                </p>
              )}
              {(priceFilter !== "all" || parsedRange.active) &&
                !parsedRange.error && (
                  <p className="hint model-filter-note">
                    {t(
                      parsedRange.active
                        ? "Price ranges require known input and output rates. Other charges may apply."
                        : "Text token prices are provider estimates; other charges may apply. Unknown prices are excluded except in Price unknown.",
                    )}
                  </p>
                )}
              {matches.map((group) => {
                const candidate = feedback[group.provider];
                const groupFeedback =
                  candidate?.endpoint === group.endpoint
                    ? candidate
                    : undefined;
                const feedbackId = `${id}-${group.provider}-load-feedback`;
                const modelCountLabel = t(
                  group.options.length === 1
                    ? "{count} model"
                    : "{count} models",
                ).replace("{count}", String(group.options.length));
                const modelWindow = windows[group.provider] ?? {
                  start: 0,
                  end: modelPageSize,
                  history: [],
                };
                const end = Math.min(modelWindow.end, group.options.length);
                const announceRange = (start: number, nextEnd: number) =>
                  setAnnouncement(
                    t("Showing models {start}–{end} of {total} for {provider}.")
                      .replace("{start}", String(start + 1))
                      .replace(
                        "{end}",
                        String(Math.min(nextEnd, group.options.length)),
                      )
                      .replace("{total}", String(group.options.length))
                      .replace("{provider}", labels[group.provider]),
                  );
                return (
                  <section
                    key={group.provider}
                    aria-label={labels[group.provider]}
                    aria-busy={loading === group.provider || undefined}
                    data-provider={group.provider}
                  >
                    <div className="model-group-heading">
                      <div className="model-group-identity">
                        <span className="model-group-icon" aria-hidden="true">
                          <Layers2 size={15} />
                        </span>
                        <h3>
                          <SearchHighlight
                            value={labels[group.provider]}
                            query={query}
                          />
                        </h3>
                        <span className="model-count">
                          <span className="model-count-full" aria-hidden="true">
                            {modelCountLabel}
                          </span>
                          <span
                            className="model-count-short"
                            aria-hidden="true"
                          >
                            {group.options.length}
                          </span>
                          <span className="visually-hidden">
                            {modelCountLabel}
                          </span>
                        </span>
                      </div>
                      <button
                        className="secondary model-load"
                        type="button"
                        aria-disabled={Boolean(loading)}
                        aria-describedby={
                          groupFeedback ? feedbackId : undefined
                        }
                        aria-label={`${t(loading === group.provider ? "Loading models…" : groupFeedback?.status === "error" ? "Retry loading" : "Load models")} · ${labels[group.provider]}`}
                        onClick={() => void load(group.provider)}
                      >
                        {loading === group.provider && (
                          <LoaderCircle
                            className="model-load-spinner"
                            size={15}
                            aria-hidden="true"
                          />
                        )}
                        {loading === group.provider
                          ? t("Loading models…")
                          : t(
                              groupFeedback?.status === "error"
                                ? "Retry loading"
                                : "Load models",
                            )}
                      </button>
                    </div>
                    {group.updatedAt !== undefined && (
                      <p className="model-cache-info">
                        {t("Catalog updated {time}.").replace(
                          "{time}",
                          new Intl.DateTimeFormat(
                            locale === "zh-CN"
                              ? "zh-CN"
                              : locale === "ms"
                                ? "ms-MY"
                                : "en",
                            { dateStyle: "medium", timeStyle: "short" },
                          ).format(group.updatedAt),
                        )}{" "}
                        {catalogRefreshRecommended(group.updatedAt, now)
                          ? t("Refresh recommended after 30 minutes.")
                          : t(
                              "Refresh recommended after 30 minutes; cached until page reload.",
                            )}
                        {catalogRefreshRecommended(group.updatedAt, now) && (
                          <> {t("Cached until page reload.")}</>
                        )}
                      </p>
                    )}
                    {groupFeedback && (
                      <div
                        id={feedbackId}
                        className="model-group-feedback"
                        data-state={groupFeedback.status}
                      >
                        {groupFeedback.status === "error" && (
                          <CircleAlert size={16} aria-hidden="true" />
                        )}
                        {groupFeedback.status === "success" && (
                          <Check size={16} aria-hidden="true" />
                        )}
                        <div>
                          <p>
                            {groupFeedback.status === "loading"
                              ? t(
                                  "Loading models. Existing models remain available.",
                                )
                              : groupFeedback.status === "empty"
                                ? t(
                                    "No models were listed. Enter the model ID in Providers.",
                                  )
                                : groupFeedback.status === "error"
                                  ? t(
                                      groupFeedback.message ??
                                        "Something went wrong.",
                                    )
                                  : t(
                                      groupFeedback.count === 1
                                        ? "Received one model. Listing does not confirm model access."
                                        : "Received {count} models. Listing does not confirm model access.",
                                    ).replace(
                                      "{count}",
                                      String(groupFeedback.count),
                                    )}
                          </p>
                          {groupFeedback.status === "error" && (
                            <p>
                              {t(
                                "The existing list was not changed. Retry or check provider settings.",
                              )}
                            </p>
                          )}
                          {groupFeedback.status === "error" && (
                            <button
                              className="model-error-settings"
                              type="button"
                              onClick={() => {
                                restoreFocus.current = false;
                                closeModelDialog();
                                onSettings(group.provider);
                              }}
                            >
                              {t("Open settings for {provider}").replace(
                                "{provider}",
                                labels[group.provider],
                              )}
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                    {modelWindow.start > 0 && (
                      <p className="model-page-range">
                        {t("Showing models {start}–{end} of {total}.")
                          .replace("{start}", String(modelWindow.start + 1))
                          .replace("{end}", String(end))
                          .replace("{total}", String(group.options.length))}
                      </p>
                    )}
                    {group.options
                      .slice(modelWindow.start, end)
                      .map((option, index) => {
                        const active =
                          group.provider === provider &&
                          option.id === selected?.id;
                        const unavailable = unavailableReason?.(
                          group.provider,
                          option,
                        );
                        const optionName = compactModelName(option);
                        const reasonId = `${id}-${group.provider}-${index}-reason`;
                        const capabilitiesId = `${id}-${group.provider}-${index}-capabilities`;
                        const capabilities = option.vision || option.reasoning;
                        const favorite = favoriteKeys.has(
                          modelKey(group.provider, option.id),
                        );
                        const formatPrice = (amount: number) =>
                          new Intl.NumberFormat(
                            locale === "zh-CN"
                              ? "zh-CN"
                              : locale === "ms"
                                ? "ms-MY"
                                : "en",
                            { maximumSignificantDigits: 8 },
                          ).format(amount * 1_000_000);
                        return (
                          <div className="model-option-row" key={option.id}>
                            <button
                              className="model-option"
                              type="button"
                              aria-current={active ? "true" : undefined}
                              aria-disabled={Boolean(unavailable)}
                              aria-label={`${optionName}${optionName === option.id ? "" : ` · ${option.id}`} · ${labels[group.provider]}`}
                              aria-describedby={
                                [
                                  unavailable && reasonId,
                                  capabilities && capabilitiesId,
                                ]
                                  .filter(Boolean)
                                  .join(" ") || undefined
                              }
                              title={unavailable ? t(unavailable) : undefined}
                              onClick={() => {
                                if (unavailable) return;
                                onSelect(group.provider, option);
                                closeModelDialog();
                              }}
                              onKeyDown={(event) => {
                                if (
                                  (event.key === "ArrowDown" ||
                                    event.key === "ArrowUp") &&
                                  !event.altKey &&
                                  !event.ctrlKey &&
                                  !event.metaKey &&
                                  !event.shiftKey &&
                                  !event.nativeEvent.isComposing
                                ) {
                                  event.preventDefault();
                                  moveModelFocus(
                                    event.key === "ArrowDown" ? 1 : -1,
                                    event.currentTarget,
                                  );
                                }
                              }}
                            >
                              <span
                                className="model-option-icon"
                                aria-hidden="true"
                              >
                                <Cpu size={16} />
                              </span>
                              <span className="model-option-content">
                                <strong>
                                  <SearchHighlight
                                    value={optionName}
                                    query={query}
                                  />
                                </strong>
                                {optionName !== option.id && (
                                  <code>
                                    <SearchHighlight
                                      value={option.id}
                                      query={query}
                                    />
                                  </code>
                                )}
                                {unavailable && (
                                  <small
                                    id={reasonId}
                                    className="model-unavailable"
                                  >
                                    <CircleAlert size={14} aria-hidden="true" />
                                    {t(unavailable)}
                                  </small>
                                )}
                                {option.pricing && (
                                  <small className="model-price">
                                    {t(
                                      "Text tokens: ${input} input / ${output} output per 1M",
                                    )
                                      .replace(
                                        "{input}",
                                        formatPrice(option.pricing.input),
                                      )
                                      .replace(
                                        "{output}",
                                        formatPrice(option.pricing.output),
                                      )}
                                  </small>
                                )}
                                {(option.vision || option.reasoning) && (
                                  <small
                                    id={capabilitiesId}
                                    className="model-capabilities"
                                  >
                                    {option.vision && (
                                      <span className="model-capability-chip">
                                        <Image size={13} aria-hidden="true" />
                                        {t("Image input")}
                                      </span>
                                    )}{" "}
                                    {option.reasoning && (
                                      <span className="model-capability-chip">
                                        <Brain size={13} aria-hidden="true" />
                                        {t("Reasoning")}
                                      </span>
                                    )}
                                  </small>
                                )}
                              </span>
                              {active && (
                                <span
                                  className="model-option-selected"
                                  aria-hidden="true"
                                >
                                  <Check size={14} />
                                  {t("Selected")}
                                </span>
                              )}
                            </button>
                            <button
                              className="model-favorite"
                              type="button"
                              aria-pressed={favorite}
                              aria-label={t(
                                favorite
                                  ? "Remove {model} from favorites"
                                  : "Add {model} to favorites",
                              ).replace(
                                "{model}",
                                `${optionName} · ${labels[group.provider]}`,
                              )}
                              onClick={() => {
                                if (favorite && scope === "favorites")
                                  search.current?.focus();
                                onToggleFavorite(group.provider, option.id);
                              }}
                            >
                              <Star
                                size={18}
                                fill={favorite ? "currentColor" : "none"}
                                aria-hidden="true"
                              />
                            </button>
                          </div>
                        );
                      })}
                    <div className="model-pagination">
                      {modelWindow.history.length > 0 && (
                        <button
                          type="button"
                          className="secondary"
                          aria-label={`${t("Previous models")} · ${labels[group.provider]}`}
                          onClick={() => {
                            const previous = modelWindow.history.at(-1)!;
                            pendingMore.current = {
                              provider: group.provider,
                              offset: 0,
                            };
                            setWindows((current) => ({
                              ...current,
                              [group.provider]: {
                                ...previous,
                                history: modelWindow.history.slice(0, -1),
                              },
                            }));
                            announceRange(previous.start, previous.end);
                          }}
                        >
                          {t("Previous models")}
                        </button>
                      )}
                      {end < group.options.length &&
                        end - modelWindow.start < maxVisibleModels && (
                          <button
                            type="button"
                            className="secondary model-show-more"
                            aria-label={`${t("Show more models")} · ${labels[group.provider]}`}
                            onClick={() => {
                              pendingMore.current = {
                                provider: group.provider,
                                offset: end - modelWindow.start,
                              };
                              const nextEnd = Math.min(
                                end + modelPageSize,
                                modelWindow.start + maxVisibleModels,
                              );
                              setWindows((current) => ({
                                ...current,
                                [group.provider]: {
                                  ...modelWindow,
                                  end: nextEnd,
                                },
                              }));
                              if (modelWindow.start === 0)
                                setAnnouncement(
                                  t(
                                    "Showing {shown} of {total} models for {provider}.",
                                  )
                                    .replace(
                                      "{shown}",
                                      String(
                                        Math.min(nextEnd, group.options.length),
                                      ),
                                    )
                                    .replace(
                                      "{total}",
                                      String(group.options.length),
                                    )
                                    .replace(
                                      "{provider}",
                                      labels[group.provider],
                                    ),
                                );
                              else announceRange(modelWindow.start, nextEnd);
                            }}
                          >
                            {t("Show more models")}
                          </button>
                        )}
                      {end < group.options.length && (
                        <button
                          type="button"
                          className="secondary"
                          aria-label={`${t("Next models")} · ${labels[group.provider]}`}
                          onClick={() => {
                            pendingMore.current = {
                              provider: group.provider,
                              offset: 0,
                            };
                            setWindows((current) => ({
                              ...current,
                              [group.provider]: {
                                start: end,
                                end: end + modelPageSize,
                                history: [
                                  ...modelWindow.history,
                                  { start: modelWindow.start, end },
                                ],
                              },
                            }));
                            announceRange(end, end + modelPageSize);
                          }}
                        >
                          {t("Next models")}
                        </button>
                      )}
                    </div>
                  </section>
                );
              })}
            </div>
            <button
              className="secondary model-settings"
              type="button"
              onClick={() => {
                restoreFocus.current = false;
                closeModelDialog();
                onSettings();
              }}
            >
              {t("Open provider settings")}
            </button>
          </div>
        )}
      </dialog>
    </>
  );
}
