/** A diagnostic is bounded and cancelled when the workspace closes. */
export async function runProviderDiagnostic<T>(
  parent: AbortSignal,
  duration: number,
  operation: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  parent.throwIfAborted();
  const controller = new AbortController();
  let timedOut = false;
  const cancel = () => controller.abort();
  parent.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, duration);
  let onAbort: (() => void) | undefined;
  try {
    const cancelled = new Promise<never>((_, reject) => {
      onAbort = () =>
        reject(
          new DOMException(
            timedOut ? "Timed out" : "Cancelled",
            timedOut ? "TimeoutError" : "AbortError",
          ),
        );
      controller.signal.addEventListener("abort", onAbort, { once: true });
    });
    return await Promise.race([operation(controller.signal), cancelled]);
  } finally {
    clearTimeout(timer);
    parent.removeEventListener("abort", cancel);
    if (onAbort) controller.signal.removeEventListener("abort", onAbort);
  }
}

export type DiagnosticResult = {
  kind: "catalog" | "model";
  state: "success" | "error";
  message: string;
  network?: "local" | "cloud";
};
