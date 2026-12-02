# Provider error handling

Provider failures are classified from documented structured fields and, for HTTP responses, their matching status. Unknown codes use a generic error; provider messages and `metadata.raw` are never shown. The app does not automatically retry a failed request. Existing partial replies are retained.

- **OpenAI:** Chat Completions and Responses recognize credit balance, organization/project spend and usage limits, rate reduction, and overload. See [OpenAI error codes](https://developers.openai.com/api/docs/guides/error-codes).
- **Anthropic:** Recognizes billing, request size, timeout, conflict, internal and invalid-request types, and the structured organization/workspace spending limit detail. See [Anthropic errors](https://platform.claude.com/docs/en/api/errors).
- **OpenRouter:** Recognizes documented `error.metadata.error_type` categories, including authentication, limits, content policy, image inputs and service errors. Streaming errors can arrive in a successful HTTP response, so embedded error codes are not presented as HTTP status codes. See [OpenRouter errors](https://openrouter.ai/docs/api/reference/errors-and-debugging).
- **Gemini:** Recognizes selected canonical `error.status` values from generateContent; unsupported or unknown details remain generic.

Use mocked responses in `tests/provider-error-codes.test.ts` and `tests/provider-error-guidance-smoke.mjs` when extending the mapping. Match the active provider, field and documented status; never infer a cause from free-form text, and cover unknown values, streaming and localization.
