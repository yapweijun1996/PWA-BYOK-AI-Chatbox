/** Catalogs are memory-only; age is advisory and never removes models. */
export const catalogRefreshIntervalMs = 30 * 60_000;
export function catalogRefreshRecommended(
  updatedAt: number,
  now: number,
): boolean {
  return now - updatedAt >= catalogRefreshIntervalMs;
}
