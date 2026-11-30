/** Explicit resource controls for script-disabled static previews. */
export const pauseStaticPreviewEvent = "luma:pause-static-preview";

type PauseDetail = { paused: boolean };

/** Exclude visible, focused, interactive, already-paused and full-screen views. */
export function offscreenStaticPreviews(pane: HTMLElement): HTMLElement[] {
  const bounds = pane.getBoundingClientRect();
  const top = Math.max(0, bounds.top), bottom = Math.min(window.innerHeight, bounds.bottom);
  const left = Math.max(0, bounds.left), right = Math.min(window.innerWidth, bounds.right);
  return Array.from(pane.querySelectorAll<HTMLElement>('.rich-code-preview[data-preview-kind="static"][data-paused="false"][data-fullscreen="false"]')).filter((panel) => {
    if (panel.contains(document.activeElement)) return false;
    const rect = panel.getBoundingClientRect();
    return rect.width === 0 || rect.height === 0 || rect.bottom <= top || rect.top >= bottom || rect.right <= left || rect.left >= right;
  });
}

/** A preview accepts or declines synchronously; its React state updates normally. */
export function requestStaticPreviewPause(panel: HTMLElement): boolean {
  if (!panel.isConnected) return false;
  const detail: PauseDetail = { paused: false };
  panel.dispatchEvent(new CustomEvent<PauseDetail>(pauseStaticPreviewEvent, { detail }));
  return detail.paused;
}
