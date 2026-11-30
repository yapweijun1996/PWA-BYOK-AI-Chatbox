import { afterEach, describe, expect, it, vi } from "vitest";
import { subscribePreviewMessages } from "../src/preview-console-router";

describe("preview message router", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("shares a listener and routes only to the matching iframe, then removes it", () => {
    const browserWindow = new EventTarget();
    const add = vi.spyOn(browserWindow, "addEventListener");
    const remove = vi.spyOn(browserWindow, "removeEventListener");
    vi.stubGlobal("window", browserWindow);
    const first = {} as Window, second = {} as Window, unknown = {} as Window;
    const firstMessages = vi.fn(), secondMessages = vi.fn();
    const offFirst = subscribePreviewMessages(first, firstMessages);
    const offSecond = subscribePreviewMessages(second, secondMessages);
    expect(add).toHaveBeenCalledTimes(1);
    const send = (source: Window, data: unknown) => {
      const event = new Event("message");
      Object.defineProperties(event, { source: { value: source }, data: { value: data } });
      browserWindow.dispatchEvent(event);
    };
    send(first, { text: "first" });
    send(unknown, { text: "spoof" });
    expect(firstMessages).toHaveBeenCalledExactlyOnceWith({ text: "first" });
    expect(secondMessages).not.toHaveBeenCalled();
    offFirst();
    send(second, { text: "second" });
    expect(secondMessages).toHaveBeenCalledExactlyOnceWith({ text: "second" });
    offFirst();
    expect(remove).not.toHaveBeenCalled();
    offSecond();
    expect(remove).toHaveBeenCalledTimes(1);
    send(second, "late");
    expect(secondMessages).toHaveBeenCalledTimes(1);
  });
});
