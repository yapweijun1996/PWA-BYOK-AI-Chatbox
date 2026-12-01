/** The same normalization and whitespace rules used by model search. */
export const normalizeSearch = (value: string) =>
  value.normalize("NFKD").toLowerCase();
export const searchTerms = (query: string) =>
  normalizeSearch(query).trim().split(/\s+/).filter(Boolean);

/** Map normalized matches back to UTF-16 offsets without splitting characters. */
export function searchHighlightRanges(
  value: string,
  query: string,
): [number, number][] {
  const terms = searchTerms(query);
  if (!value || !terms.length) return [];
  let normalized = "";
  const starts: number[] = [];
  const ends: number[] = [];
  for (let i = 0; i < value.length;) {
    const char = String.fromCodePoint(value.codePointAt(i)!);
    const next = i + char.length;
    const part = normalizeSearch(char);
    normalized += part;
    for (let j = 0; j < part.length; j++) {
      starts.push(i);
      ends.push(next);
    }
    i = next;
  }
  const ranges: [number, number][] = [];
  for (const term of terms) {
    let index = normalized.indexOf(term);
    while (index !== -1) {
      ranges.push([starts[index], ends[index + term.length - 1]]);
      index = normalized.indexOf(term, index + 1);
    }
  }
  ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: [number, number][] = [];
  for (const [start, end] of ranges) {
    const previous = merged.at(-1);
    if (previous && start <= previous[1])
      previous[1] = Math.max(previous[1], end);
    else merged.push([start, end]);
  }
  return merged;
}
