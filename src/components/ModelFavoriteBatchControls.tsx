import type { RefObject } from "react";
import { translate, type Locale } from "../i18n";

type BatchState = {
  mode: boolean;
  clearingUsage: boolean;
  pendingCount?: number;
  busy: boolean;
  error: boolean;
  selectedCount: number;
  hiddenCount: number;
  visibleCount: number;
};
type BatchActions = {
  toggleMode: () => void;
  selectAll: () => void;
  clearSelection: () => void;
  requestRemoval: () => void;
  cancelRemoval: () => void;
  confirmRemoval: () => void;
};
export function ModelFavoriteBatchControls({
  locale,
  state,
  actions,
  promptId,
  cancelRef,
  removeRef,
}: {
  locale: Locale;
  state: BatchState;
  actions: BatchActions;
  promptId: string;
  cancelRef: RefObject<HTMLButtonElement | null>;
  removeRef: RefObject<HTMLButtonElement | null>;
}) {
  const t = (text: string) => translate(locale, text);
  const pending = state.pendingCount !== undefined;
  return (
    <>
      {!state.clearingUsage && (
        <button
          type="button"
          className="secondary model-batch-mode"
          disabled={pending || state.busy}
          onClick={actions.toggleMode}
        >
          {t(state.mode ? "Done selecting" : "Select favorites")}
        </button>
      )}
      {state.mode && !pending && (
        <div className="model-batch-toolbar">
          <p role="status" aria-atomic="true">
            {t("{count} selected").replace(
              "{count}",
              String(state.selectedCount),
            )}
            {state.hiddenCount > 0
              ? ` · ${t("{count} outside this search").replace("{count}", String(state.hiddenCount))}`
              : ""}
          </p>
          <div>
            <button
              type="button"
              className="secondary"
              disabled={!state.visibleCount || state.busy}
              onClick={actions.selectAll}
            >
              {t("Select all matching")}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={!state.selectedCount || state.busy}
              onClick={actions.clearSelection}
            >
              {t("Clear selection")}
            </button>
          </div>
          <button
            type="button"
            ref={removeRef}
            className="secondary"
            disabled={!state.selectedCount || state.busy}
            onClick={actions.requestRemoval}
          >
            {t("Remove selected favorites")}
          </button>
        </div>
      )}
      {pending && (
        <div
          className="model-clear-confirm model-batch-confirm"
          role="group"
          aria-label={t("Confirm remove favorites")}
          aria-describedby={promptId}
          aria-busy={state.busy || undefined}
        >
          <p id={promptId}>
            {t(
              "Remove {count} selected favorites? Usage records and conversations will be kept.",
            ).replace("{count}", String(state.pendingCount))}
          </p>
          {state.error && (
            <p role="status">{t("Could not remove favorites. Try again.")}</p>
          )}
          <div>
            <button
              type="button"
              className="secondary"
              ref={cancelRef}
              aria-describedby={promptId}
              disabled={state.busy}
              onClick={actions.cancelRemoval}
            >
              {t("Cancel")}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={state.busy}
              onClick={actions.confirmRemoval}
            >
              {t(state.busy ? "Removing…" : "Remove favorites")}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
