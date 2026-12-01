import { Fragment } from "react";
import { searchHighlightRanges } from "../search-highlight";

export function SearchHighlight({
  value,
  query,
}: {
  value: string;
  query: string;
}) {
  const ranges = searchHighlightRanges(value, query);
  if (!ranges.length) return value;
  let cursor = 0;
  return (
    <>
      {ranges.map(([start, end]) => {
        const before = value.slice(cursor, start);
        cursor = end;
        return (
          <Fragment key={start}>
            {before}
            <mark className="model-search-match">
              {value.slice(start, end)}
            </mark>
          </Fragment>
        );
      })}
      {value.slice(cursor)}
    </>
  );
}
