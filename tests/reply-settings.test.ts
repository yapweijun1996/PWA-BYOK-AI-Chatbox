import { describe, expect, it } from "vitest";
import { sameReplySettings } from "../src/reply-settings";
import { defaultSettings } from "../src/types";

describe("reply settings consistency", () => {
  it("allows changes to model shortcuts while preserving request safety", () => {
    const captured = structuredClone(defaultSettings);
    const shortcuts = {
      ...captured,
      favoriteModels: [{ provider: "openai" as const, id: "model" }],
      modelSelections: [
        {
          provider: "lmstudio" as const,
          id: "model",
          count: 1,
          lastSelected: 100,
        },
      ],
    };
    expect(sameReplySettings(shortcuts, captured)).toBe(true);
    expect(
      sameReplySettings(
        { ...shortcuts, frequentModelSort: "recent" },
        captured,
      ),
    ).toBe(true);
    expect(
      sameReplySettings({ ...shortcuts, provider: "openai" }, captured),
    ).toBe(false);
    expect(
      sameReplySettings(
        {
          ...shortcuts,
          providers: {
            ...shortcuts.providers,
            lmstudio: {
              ...shortcuts.providers.lmstudio,
              endpoint: "http://other:1234/v1",
            },
          },
        },
        captured,
      ),
    ).toBe(false);
    expect(
      sameReplySettings({ ...shortcuts, localToolsEnabled: false }, captured),
    ).toBe(false);
  });
});
