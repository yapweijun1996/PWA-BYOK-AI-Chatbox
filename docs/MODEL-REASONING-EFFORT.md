# Model reasoning effort

The selector offers **Model default** and a model-specific list only when the exact provider/model ID has documented levels. The list is a local snapshot, reviewed on 2026-12-01; it is not live capability negotiation and does not establish account access. A model alias, dated snapshot, OpenRouter model or LM Studio model is not assumed to behave like a similarly named direct model. Unknown models retain provider-format options with an unverified label.

For GPT-6.2 Astra and GPT-6.2 Sol, the documentation explicitly rejects `none` but does not enumerate all supported levels on the referenced model pages. The selector excludes `none` and marks the remaining values unverified. It does not infer positive support from the partial restriction.

The exact known list and supported wire-format values are maintained in `src/reasoning-effort.ts`. Sources:

- [OpenAI reasoning guide](https://developers.openai.com/api/docs/guides/reasoning) and the individual [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna), [GPT-6 Sol](https://developers.openai.com/api/docs/models/gpt-6-sol), [GPT-6 Astra](https://developers.openai.com/api/docs/models/gpt-6-astra), [GPT-6.1 Sol](https://developers.openai.com/api/docs/models/gpt-6.1-sol), [GPT-6.1 Terra](https://developers.openai.com/api/docs/models/gpt-6.1-terra), [GPT-5.5](https://developers.openai.com/api/docs/models/gpt-5.5), [GPT-5.4](https://developers.openai.com/api/docs/models/gpt-5.4), [GPT-5.2](https://developers.openai.com/api/docs/models/gpt-5.2) and [GPT-5.1](https://developers.openai.com/api/docs/models/gpt-5.1) pages.
- [Gemini thinking levels](https://ai.google.dev/gemini-api/docs/thinking), for the listed Gemini 3 model IDs. Interactions-only information is not used to infer Gemini 2.5 `generateContent` settings.
- [Claude effort](https://platform.claude.com/docs/en/build-with-claude/effort) and [Claude model IDs](https://platform.claude.com/docs/en/about-claude/models/overview).
- [OpenRouter reasoning](https://openrouter.ai/docs/guides/best-practices/reasoning-tokens) describes its request format, not a reliable list of levels for every routed model. Catalog metadata that advertises reasoning does not prove specific levels.

Previously saved choices are retained even if the current documented list marks one unsupported. The UI displays the saved value as unavailable and asks the user to choose a supported value or the default. Request construction rejects known unsupported values before a provider request. The existing GPT-6 Luna Chat Completions local-tools compatibility override still sends `none`, and Responses sends the explicitly chosen supported value. The default omits effort. No fallback silently changes a user's saved setting.
