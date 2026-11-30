import { useCallback, useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import type { Message } from "./types";

const emptyIds: ReadonlySet<string> = new Set();
const quietMs = 1500;

type Retained = { chatId: string; ids: Set<string> };
type Options = {
  chatId: string;
  enabled: boolean;
  messages: readonly Message[];
  pane: RefObject<HTMLElement | null>;
  list: RefObject<HTMLDivElement | null>;
  protectedMessageId?: string;
  notify: (message: string) => void;
  t: (message: string) => string;
};

/** State that would be lost if a mounted message were discarded. */
export function messageHasRetainedState(row: HTMLElement, selection: Selection | null, protectedMessageId?: string): boolean {
  if (row.dataset.messageId === protectedMessageId || row.contains(document.activeElement)) return true;
  if (selection && !selection.isCollapsed) {
    for (let i = 0; i < selection.rangeCount; i++) {
      if (selection.getRangeAt(i).intersectsNode(row)) return true;
    }
  }
  if (row.querySelector('details[open], .rich-code-preview, .rich-image-box, [aria-pressed="true"], [aria-expanded="true"], dialog[open]')) return true;
  return Array.from(row.querySelectorAll<HTMLElement>(".rich-scroll, .rich-preview-viewport, .tool-execution pre"))
    .some((element) => Math.abs(element.scrollLeft) > 1 || Math.abs(element.scrollTop) > 1);
}

/** Retain interacted rows, cleaning only inactive rows after scrolling settles. */
export function useRetainedMessages({ chatId, enabled, messages, pane, list, protectedMessageId, notify, t }: Options) {
  const [retained, setRetained] = useState<Retained>({ chatId: "", ids: new Set() });
  const ids = retained.chatId === chatId ? retained.ids : emptyIds;
  const prepareRelease = useRef<() => void>(() => {});
  const releaseVersion = useRef(0);
  const pointerHeld = useRef(false);
  const retain = useCallback((id: string) => setRetained((previous) => {
    if (previous.chatId === chatId && previous.ids.has(id)) return previous;
    return { chatId, ids: new Set([...(previous.chatId === chatId ? previous.ids : []), id]) };
  }), [chatId]);

  const inspect = useCallback((offscreenOnly: boolean) => {
    const root = list.current, viewport = pane.current;
    if (!root || !viewport) return { removable: [] as string[], protectedCount: ids.size };
    const rows = new Map(Array.from(root.querySelectorAll<HTMLElement>(":scope > [data-message-id]")).map((row) => [row.dataset.messageId!, row]));
    const activeIds = new Set(messages.map((message) => message.id));
    const bounds = viewport.getBoundingClientRect();
    const overscan = viewport.clientHeight * 2;
    const selection = window.getSelection();
    const removable: string[] = [];
    let protectedCount = 0;
    for (const id of ids) {
      const row = rows.get(id);
      if (!row) {
        if (!activeIds.has(id)) removable.push(id);
        else protectedCount++;
        continue;
      }
      if (messageHasRetainedState(row, selection, protectedMessageId)) { protectedCount++; continue; }
      const rect = row.getBoundingClientRect();
      if (!offscreenOnly || rect.bottom < bounds.top - overscan || rect.top > bounds.bottom + overscan) removable.push(id);
    }
    return { removable, protectedCount };
  }, [ids, list, pane, messages, protectedMessageId]);

  const remove = useCallback((removeIds: readonly string[]) => {
    if (!removeIds.length) return;
    releaseVersion.current++;
    prepareRelease.current();
    setRetained((previous) => {
      if (previous.chatId !== chatId) return previous;
      const next = new Set(previous.ids);
      for (const id of removeIds) next.delete(id);
      return next.size === previous.ids.size ? previous : { chatId, ids: next };
    });
  }, [chatId]);

  const releaseInactive = useCallback(() => {
    const { removable, protectedCount } = inspect(false);
    remove(removable);
    notify(t("Released {released} inactive views; {protected} remain protected. Messages remain saved.")
      .replace("{released}", String(removable.length)).replace("{protected}", String(protectedCount)));
  }, [inspect, remove, notify, t]);

  const releaseAll = useCallback(() => {
    const { protectedCount } = inspect(false);
    if (protectedCount && !window.confirm(t("Release all retained views? Messages remain saved, but open previews, expanded details and other local view state may close or reset. Running preview code may stop."))) return;
    remove(Array.from(ids));
    notify(t("Released all retained views. Messages remain saved."));
  }, [ids, inspect, remove, notify, t]);

  useEffect(() => {
    const viewport = pane.current;
    if (!enabled || !viewport) { pointerHeld.current = false; return; }
    let timer: number | undefined;
    const schedule = () => {
      window.clearTimeout(timer);
      if (!ids.size) return;
      timer = window.setTimeout(() => {
        if (!pointerHeld.current && !document.activeElement?.hasAttribute("data-retention-action")) remove(inspect(true).removable);
      }, quietMs);
    };
    const down = () => { pointerHeld.current = true; window.clearTimeout(timer); };
    const up = () => { pointerHeld.current = false; schedule(); };
    viewport.addEventListener("scroll", schedule, { passive: true });
    document.addEventListener("focusin", schedule);
    document.addEventListener("click", schedule);
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("pointerup", up, true);
    document.addEventListener("pointercancel", up, true);
    schedule();
    return () => {
      window.clearTimeout(timer);
      viewport.removeEventListener("scroll", schedule);
      document.removeEventListener("focusin", schedule);
      document.removeEventListener("click", schedule);
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("pointerup", up, true);
      document.removeEventListener("pointercancel", up, true);
    };
  }, [enabled, ids, inspect, pane, remove]);

  return { retainedIds: ids, retainMessage: retain, prepareRelease, releaseVersion: releaseVersion.current, releaseInactive, releaseAll };
}
