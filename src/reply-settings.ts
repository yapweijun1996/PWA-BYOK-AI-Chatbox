import type { Settings } from "./types";

/** Selector-only preferences cannot change a provider request. */
export function sameReplySettings(
  current: Settings,
  captured: Settings,
): boolean {
  if (current === captured) return true;
  const {
    favoriteModels: _currentFavorites,
    modelSelections: _currentSelections,
    ...currentRequestSettings
  } = current;
  const {
    favoriteModels: _capturedFavorites,
    modelSelections: _capturedSelections,
    ...capturedRequestSettings
  } = captured;
  return (
    JSON.stringify(currentRequestSettings) ===
    JSON.stringify(capturedRequestSettings)
  );
}
