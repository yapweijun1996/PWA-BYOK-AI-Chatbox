/** Route messages only to the exact iframe WindowProxy that produced them. */
type Listener = (data: unknown) => void;
const routes = new Map<Window, Set<Listener>>();
const receive = (event: MessageEvent<unknown>) => {
  if (!event.source) return;
  const listeners = routes.get(event.source as Window);
  if (listeners) for (const listener of listeners) listener(event.data);
};

/** One window listener is shared by all explicitly enabled interactive previews. */
export function subscribePreviewMessages(source: Window, listener: Listener): () => void {
  if (!routes.size) window.addEventListener("message", receive);
  const listeners = routes.get(source) ?? new Set<Listener>();
  listeners.add(listener);
  routes.set(source, listeners);
  let active = true;
  return () => {
    if (!active) return;
    active = false;
    listeners.delete(listener);
    if (!listeners.size) routes.delete(source);
    if (!routes.size) window.removeEventListener("message", receive);
  };
}
