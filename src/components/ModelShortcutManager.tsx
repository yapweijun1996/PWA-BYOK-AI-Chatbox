import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ArrowDown, ArrowUp, ChevronRight, Trash2 } from "lucide-react";
import { ModelManageIdentity } from "./ModelManageIdentity";
import { ModelFavoriteBatchControls } from "./ModelFavoriteBatchControls";
import { translate, type Locale } from "../i18n";
import {
  modelKey,
  filterSavedModels,
  type FrequentModelSort,
  type ModelReference,
  type ModelSelection,
} from "../model-preferences";
import { labels, type ProviderId } from "../types";
import type { ModelOption } from "../model-options";

export function ModelShortcutManager({
  locale,
  favorites,
  groups,
  selections,
  frequent,
  frequentSort,
  onToggleFavorite,
  onMoveFavorite,
  onRemoveFavorites,
  onRestoreFavorites,
  onRemoveUsage,
  onClearUsage,
  onFrequentSort,
  focusSearch,
  announce,
}: {
  locale: Locale;
  favorites: ModelReference[];
  groups: Array<{ provider: ProviderId; options: ModelOption[] }>;
  selections: ModelSelection[];
  frequent: ModelSelection[];
  frequentSort: FrequentModelSort;
  onToggleFavorite: (provider: ProviderId, id: string) => void;
  onMoveFavorite: (provider: ProviderId, id: string, direction: -1 | 1) => void;
  onRemoveFavorites: (selected: ModelReference[]) => Promise<boolean>;
  onRestoreFavorites: (
    before: ModelReference[],
    removed: ModelReference[],
  ) => Promise<"saved" | "limit" | "failed">;
  onRemoveUsage: (provider: ProviderId, id: string) => void;
  onClearUsage: () => Promise<boolean>;
  onFrequentSort: (value: FrequentModelSort) => void;
  focusSearch: () => void;
  announce: (message: string) => void;
}) {
  const t = (text: string) => translate(locale, text);
  const [manageOpen, setManageOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [clearError, setClearError] = useState(false);
  const [query, setQuery] = useState("");
  const [batchMode, setBatchMode] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(
    () => new Set(),
  );
  const [pendingFavorites, setPendingFavorites] = useState<ModelReference[]>();
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchError, setBatchError] = useState(false);
  const [undo, setUndo] = useState<{
    before: ModelReference[];
    removed: ModelReference[];
  }>();
  const [undoError, setUndoError] = useState<"limit" | "failed">();
  const [undoBusy, setUndoBusy] = useState(false);
  const undoLock = useRef(false);
  const batchLock = useRef(false);
  const batchCancel = useRef<HTMLButtonElement>(null);
  const batchRemove = useRef<HTMLButtonElement>(null);
  const favoriteSection = useRef<HTMLDetailsElement>(null);
  const usageSection = useRef<HTMLDetailsElement>(null);
  const reorderHintId = useId();
  const batchPromptId = useId();
  const searchActive = Boolean(query.trim());
  const savedNames = useMemo(() => {
    if (!manageOpen) return new Map<string, string>();
    const wanted = new Set(
      [...favorites, ...selections].map((item) =>
        modelKey(item.provider, item.id),
      ),
    );
    const found = new Map<string, string>();
    for (const group of groups)
      for (const option of group.options) {
        const key = modelKey(group.provider, option.id);
        if (wanted.has(key) && option.name) found.set(key, option.name);
      }
    return found;
  }, [manageOpen, groups, favorites, selections]);
  const favoriteIndexes = useMemo(
    () =>
      new Map(
        favorites.map((item, index) => [
          modelKey(item.provider, item.id),
          index,
        ]),
      ),
    [favorites],
  );
  useEffect(() => {
    if (pendingFavorites || batchBusy) return;
    setSelectedKeys((current) => {
      const next = new Set(
        [...current].filter((key) => favoriteIndexes.has(key)),
      );
      return next.size === current.size ? current : next;
    });
  }, [favoriteIndexes, pendingFavorites, batchBusy]);
  const visibleFavorites = useMemo(
    () => filterSavedModels(favorites, query, savedNames),
    [favorites, query, savedNames],
  );
  const visibleUsage = useMemo(
    () => filterSavedModels(frequent, query, savedNames),
    [frequent, query, savedNames],
  );
  const selectedFavorites = favorites.filter((item) =>
    selectedKeys.has(modelKey(item.provider, item.id)),
  );
  const visibleSelected = visibleFavorites.filter((item) =>
    selectedKeys.has(modelKey(item.provider, item.id)),
  ).length;
  const hiddenSelected = selectedFavorites.length - visibleSelected;
  const clearPromptId = useId();
  const clearButton = useRef<HTMLButtonElement>(null);
  const cancelClear = useRef<HTMLButtonElement>(null);
  const managerSummary = useRef<HTMLElement>(null);
  const focusAfterClear = useRef(false);
  const focusAfterRemoval = (button: HTMLButtonElement, remaining: boolean) => {
    const row = button.closest(".model-manage-row");
    const neighbor = row?.nextElementSibling ?? row?.previousElementSibling;
    const nextButton = neighbor?.querySelector<HTMLButtonElement>(
      ".model-manage-actions button",
    );
    if (nextButton) nextButton.focus();
    else if (remaining) managerSummary.current?.focus();
    else
      requestAnimationFrame(() => {
        if (managerSummary.current?.isConnected) managerSummary.current.focus();
        else focusSearch();
      });
  };
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useLayoutEffect(() => {
    if (confirmClear) cancelClear.current?.focus();
  }, [confirmClear]);
  useLayoutEffect(() => {
    if (pendingFavorites) batchCancel.current?.focus();
  }, [pendingFavorites]);
  useLayoutEffect(() => {
    if (
      !focusAfterClear.current ||
      confirmClear ||
      clearing ||
      pendingFavorites ||
      batchBusy
    )
      return;
    focusAfterClear.current = false;
    if (managerSummary.current?.isConnected) managerSummary.current.focus();
    else focusSearch();
  }, [
    clearing,
    confirmClear,
    pendingFavorites,
    batchBusy,
    favorites.length,
    focusSearch,
  ]);
  const confirmFavoriteRemoval = () => {
    if (!pendingFavorites || batchLock.current) return;
    batchLock.current = true;
    setBatchBusy(true);
    const confirmed = pendingFavorites;
    const before = favorites.map(({ provider, id }) => ({ provider, id }));
    void onRemoveFavorites(confirmed)
      .then((saved) => {
        if (!mounted.current) return;
        if (saved) {
          setUndo({ before, removed: confirmed });
          setUndoError(undefined);
          focusAfterClear.current = true;
          setPendingFavorites(undefined);
          setBatchError(false);
          setBatchMode(false);
          setSelectedKeys(new Set());
          announce(
            t(
              confirmed.length === 1
                ? "{count} favorite removed."
                : "{count} favorites removed.",
            ).replace("{count}", String(confirmed.length)),
          );
        } else setBatchError(true);
      })
      .catch(() => {
        if (mounted.current) setBatchError(true);
      })
      .finally(() => {
        batchLock.current = false;
        if (mounted.current) setBatchBusy(false);
      });
  };
  const restoreFavorites = () => {
    if (!undo || undoLock.current) return;
    undoLock.current = true;
    setUndoBusy(true);
    setUndoError(undefined);
    void onRestoreFavorites(undo.before, undo.removed)
      .then((result) => {
        if (!mounted.current) return;
        if (result === "saved") {
          setUndo(undefined);
          announce(t("Favorites restored."));
          requestAnimationFrame(() => managerSummary.current?.focus());
        } else setUndoError(result);
      })
      .catch(() => {
        if (mounted.current) setUndoError("failed");
      })
      .finally(() => {
        undoLock.current = false;
        if (mounted.current) setUndoBusy(false);
      });
  };
  return (
    <>
      {(favorites.length > 0 ||
        selections.length > 0 ||
        confirmClear ||
        clearing ||
        undo ||
        pendingFavorites ||
        batchBusy) && (
        <details
          className="model-manage"
          open={manageOpen}
          onToggle={(event) => {
            const next = event.currentTarget.open;
            setManageOpen(next);
            if (!next && !batchLock.current && !clearing) {
              setQuery("");
              setBatchMode(false);
              setSelectedKeys(new Set());
              setPendingFavorites(undefined);
              setBatchError(false);
              setConfirmClear(false);
              setClearError(false);
            }
          }}
        >
          <summary ref={managerSummary}>{t("Manage model shortcuts")}</summary>
          {manageOpen && (
            <div className="model-manage-body">
              <p className="model-manage-mobile-hint">
                {t("Close management to return to models.")}
              </p>
              {undo && (
                <div
                  className="model-undo-notice"
                  role="status"
                  aria-atomic="true"
                  aria-busy={undoBusy || undefined}
                >
                  <p>
                    {t(
                      "You can undo the last batch removal until you close the model selector.",
                    )}
                  </p>
                  {undoError && (
                    <p>
                      {t(
                        undoError === "limit"
                          ? "Cannot restore: remove other favorites first to stay within the 100-model limit."
                          : "Could not restore favorites. Try again.",
                      )}
                    </p>
                  )}
                  <div>
                    <button
                      type="button"
                      className="secondary"
                      disabled={
                        undoBusy || batchBusy || Boolean(pendingFavorites)
                      }
                      onClick={restoreFavorites}
                    >
                      {t(undoBusy ? "Restoring…" : "Undo removal")}
                    </button>
                    <button
                      type="button"
                      className="secondary"
                      disabled={undoBusy}
                      onClick={() => {
                        setUndo(undefined);
                        requestAnimationFrame(() => {
                          if (managerSummary.current?.isConnected)
                            managerSummary.current.focus();
                          else focusSearch();
                        });
                      }}
                    >
                      {t("Dismiss")}
                    </button>
                  </div>
                </div>
              )}
              <div className="model-manage-search">
                <label htmlFor={reorderHintId + "-search"}>
                  {t("Search saved models")}
                </label>
                <input
                  id={reorderHintId + "-search"}
                  type="search"
                  value={query}
                  disabled={Boolean(pendingFavorites) || batchBusy}
                  placeholder={t("Search model IDs, providers or loaded names")}
                  onChange={(event) => {
                    const value = event.target.value;
                    setQuery(value);
                    if (value.trim()) {
                      if (favoriteSection.current)
                        favoriteSection.current.open = true;
                      if (usageSection.current)
                        usageSection.current.open = true;
                    }
                  }}
                  onKeyDown={(event) => {
                    if (
                      event.key === "Escape" &&
                      query &&
                      !event.nativeEvent.isComposing
                    ) {
                      event.preventDefault();
                      event.stopPropagation();
                      setQuery("");
                    }
                  }}
                />
                <p>
                  {t(
                    "Search covers saved IDs, providers and currently loaded names.",
                  )}
                </p>
                {searchActive && (
                  <p role="status" aria-atomic="true">
                    {t("{favorites} and {usage} match.")
                      .replace(
                        "{favorites}",
                        t(
                          visibleFavorites.length === 1
                            ? "{count} favorite"
                            : "{count} favorites",
                        ).replace("{count}", String(visibleFavorites.length)),
                      )
                      .replace(
                        "{usage}",
                        t(
                          visibleUsage.length === 1
                            ? "{count} usage record"
                            : "{count} usage records",
                        ).replace("{count}", String(visibleUsage.length)),
                      )}
                  </p>
                )}
              </div>
              {(favorites.length > 0 || pendingFavorites || batchBusy) && (
                <div className="model-manage-group">
                  <details
                    ref={favoriteSection}
                    className="model-manage-section"
                    open
                  >
                    <summary>
                      <ChevronRight size={16} aria-hidden="true" />
                      <h3>{t("Favorite models")}</h3>
                      <span aria-hidden="true">
                        {searchActive
                          ? `${visibleFavorites.length} / ${favorites.length}`
                          : favorites.length}
                      </span>
                    </summary>
                    {!batchMode && (
                      <p id={reorderHintId}>
                        {t(
                          searchActive
                            ? "Clear the management search to reorder favorites."
                            : "Use the arrows to set the shortcut order.",
                        )}
                      </p>
                    )}
                    <ModelFavoriteBatchControls
                      locale={locale}
                      state={{
                        mode: batchMode,
                        clearingUsage: confirmClear,
                        pendingCount: pendingFavorites?.length,
                        busy: batchBusy,
                        error: batchError,
                        selectedCount: selectedFavorites.length,
                        hiddenCount: hiddenSelected,
                        visibleCount: visibleFavorites.length,
                      }}
                      promptId={batchPromptId}
                      cancelRef={batchCancel}
                      removeRef={batchRemove}
                      actions={{
                        toggleMode: () => {
                          setBatchMode((value) => !value);
                          setSelectedKeys(new Set());
                        },
                        selectAll: () =>
                          setSelectedKeys(
                            (current) =>
                              new Set([
                                ...current,
                                ...visibleFavorites.map((item) =>
                                  modelKey(item.provider, item.id),
                                ),
                              ]),
                          ),
                        clearSelection: () => setSelectedKeys(new Set()),
                        requestRemoval: () => {
                          setBatchError(false);
                          setPendingFavorites(
                            selectedFavorites.map(({ provider, id }) => ({
                              provider,
                              id,
                            })),
                          );
                        },
                        cancelRemoval: () => {
                          setPendingFavorites(undefined);
                          setBatchError(false);
                          requestAnimationFrame(() =>
                            batchRemove.current?.focus(),
                          );
                        },
                        confirmRemoval: confirmFavoriteRemoval,
                      }}
                    />
                    {searchActive &&
                      !pendingFavorites &&
                      visibleFavorites.length === 0 && (
                        <p className="model-manage-empty">
                          {t("No matching favorites.")}
                        </p>
                      )}
                    <div
                      className="model-manage-list"
                      hidden={Boolean(pendingFavorites)}
                    >
                      {visibleFavorites.map((item) => {
                        const key = modelKey(item.provider, item.id);
                        const index = favoriteIndexes.get(key) ?? -1;
                        return (
                          <div
                            className="model-manage-row"
                            data-selecting={batchMode || undefined}
                            key={key}
                          >
                            {batchMode && (
                              <label className="model-batch-checkbox">
                                <input
                                  type="checkbox"
                                  checked={selectedKeys.has(key)}
                                  disabled={
                                    Boolean(pendingFavorites) || batchBusy
                                  }
                                  aria-label={t("Select {model}").replace(
                                    "{model}",
                                    `${item.id} · ${labels[item.provider]}`,
                                  )}
                                  onChange={(event) => {
                                    const checked = event.target.checked;
                                    setSelectedKeys((current) => {
                                      const next = new Set(current);
                                      if (checked) next.add(key);
                                      else next.delete(key);
                                      return next;
                                    });
                                  }}
                                />
                              </label>
                            )}
                            <ModelManageIdentity
                              id={item.id}
                              query={query}
                              name={savedNames.get(key)}
                              description={labels[item.provider]}
                              locale={locale}
                            />
                            {!batchMode && (
                              <div className="model-manage-actions">
                                <button
                                  type="button"
                                  aria-label={t("Move {model} up").replace(
                                    "{model}",
                                    `${item.id} · ${labels[item.provider]}`,
                                  )}
                                  aria-describedby={
                                    searchActive ? reorderHintId : undefined
                                  }
                                  aria-disabled={searchActive || index <= 0}
                                  onClick={() => {
                                    if (!searchActive && index > 0)
                                      onMoveFavorite(
                                        item.provider,
                                        item.id,
                                        -1,
                                      );
                                  }}
                                >
                                  <ArrowUp size={18} aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  aria-label={t("Move {model} down").replace(
                                    "{model}",
                                    `${item.id} · ${labels[item.provider]}`,
                                  )}
                                  aria-describedby={
                                    searchActive ? reorderHintId : undefined
                                  }
                                  aria-disabled={
                                    searchActive ||
                                    index < 0 ||
                                    index === favorites.length - 1
                                  }
                                  onClick={() => {
                                    if (
                                      !searchActive &&
                                      index >= 0 &&
                                      index < favorites.length - 1
                                    )
                                      onMoveFavorite(item.provider, item.id, 1);
                                  }}
                                >
                                  <ArrowDown size={18} aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  aria-label={t(
                                    "Remove {model} from favorites",
                                  ).replace(
                                    "{model}",
                                    `${item.id} · ${labels[item.provider]}`,
                                  )}
                                  onClick={(event) => {
                                    focusAfterRemoval(
                                      event.currentTarget,
                                      favorites.length > 1 ||
                                        selections.length > 0,
                                    );
                                    onToggleFavorite(item.provider, item.id);
                                  }}
                                >
                                  <Trash2 size={18} aria-hidden="true" />
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </details>
                </div>
              )}
              {selections.length > 0 && (
                <div className="model-manage-group">
                  <details
                    ref={usageSection}
                    className="model-manage-section"
                    open
                  >
                    <summary>
                      <ChevronRight size={16} aria-hidden="true" />
                      <h3>{t("Frequently used")}</h3>
                      <span aria-hidden="true">
                        {searchActive
                          ? `${visibleUsage.length} / ${selections.length}`
                          : selections.length}
                      </span>
                    </summary>
                    <label className="model-sort-label">
                      {t("Sort usage by")}
                      <select
                        aria-label={t("Sort usage by")}
                        value={frequentSort}
                        onChange={(event) => {
                          onFrequentSort(
                            event.target.value as FrequentModelSort,
                          );
                        }}
                      >
                        <option value="most">{t("Most used")}</option>
                        <option value="recent">{t("Most recent")}</option>
                        <option value="model">{t("Model ID")}</option>
                      </select>
                    </label>
                    {searchActive && visibleUsage.length === 0 && (
                      <p className="model-manage-empty">
                        {t("No matching usage records.")}
                      </p>
                    )}
                    <div className="model-manage-list">
                      {visibleUsage.map((item) => (
                        <div
                          className="model-manage-row"
                          key={modelKey(item.provider, item.id)}
                        >
                          <ModelManageIdentity
                            id={item.id}
                            query={query}
                            name={savedNames.get(
                              modelKey(item.provider, item.id),
                            )}
                            locale={locale}
                            description={`${labels[item.provider]} · ${t(item.count === 1 ? "{count} attempt" : "{count} attempts").replace("{count}", String(item.count))}`}
                          />
                          <div className="model-manage-actions">
                            <button
                              type="button"
                              aria-label={t("Remove usage for {model}").replace(
                                "{model}",
                                `${item.id} · ${labels[item.provider]}`,
                              )}
                              onClick={(event) => {
                                focusAfterRemoval(
                                  event.currentTarget,
                                  favorites.length > 0 || selections.length > 1,
                                );
                                onRemoveUsage(item.provider, item.id);
                              }}
                            >
                              <Trash2 size={18} aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </details>
                </div>
              )}
              {selections.length > 0 &&
                !confirmClear &&
                !batchMode &&
                !pendingFavorites && (
                  <button
                    ref={clearButton}
                    type="button"
                    className="secondary"
                    onClick={() => {
                      setClearError(false);
                      setConfirmClear(true);
                    }}
                  >
                    {t("Clear usage history")}
                  </button>
                )}
              {confirmClear && (
                <div
                  className="model-clear-confirm"
                  role="group"
                  aria-label={t("Confirm clear usage history")}
                  aria-describedby={clearPromptId}
                >
                  <p id={clearPromptId}>
                    {t(
                      "Clear all model usage counts on this device? Favorites and conversations will be kept.",
                    )}
                  </p>
                  {clearError && (
                    <p role="status">
                      {t("Could not clear usage history. Try again.")}
                    </p>
                  )}
                  <div>
                    <button
                      type="button"
                      className="secondary"
                      ref={cancelClear}
                      aria-describedby={clearPromptId}
                      disabled={clearing}
                      onClick={() => {
                        setConfirmClear(false);
                        setClearError(false);
                        requestAnimationFrame(() =>
                          clearButton.current?.focus(),
                        );
                      }}
                    >
                      {t("Cancel")}
                    </button>
                    <button
                      type="button"
                      className="secondary"
                      disabled={clearing}
                      onClick={() => {
                        if (clearing) return;
                        setClearing(true);
                        void onClearUsage()
                          .then((saved) => {
                            if (!mounted.current) return;
                            if (saved) {
                              focusAfterClear.current = true;
                              setConfirmClear(false);
                              setClearError(false);
                              announce(t("Model usage history cleared."));
                            } else setClearError(true);
                          })
                          .catch(() => {
                            if (mounted.current) setClearError(true);
                          })
                          .finally(() => {
                            if (mounted.current) setClearing(false);
                          });
                      }}
                    >
                      {t(clearing ? "Clearing…" : "Clear usage history")}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </details>
      )}
    </>
  );
}
