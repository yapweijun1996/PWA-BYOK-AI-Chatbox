import anthropic from "../assets/providers/anthropic.svg";
import gemini from "../assets/providers/googlegemini.svg";
import lmstudio from "../assets/providers/lmstudio.svg";
import openrouter from "../assets/providers/openrouter.svg";
import type { ProviderId } from "../types";

const marks: Partial<Record<ProviderId, string>> = {
  anthropic,
  gemini,
  lmstudio,
  openrouter,
};
export function ProviderMark({ provider }: { provider: ProviderId }) {
  const mark = marks[provider];
  return (
    <span className="provider-initial" aria-hidden="true">
      {mark ? <img src={mark} alt="" /> : "O"}
    </span>
  );
}
