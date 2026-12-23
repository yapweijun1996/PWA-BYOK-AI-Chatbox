# Repository context

Last checked: 2026-12-23.

Luma Chat is a local-first, installable browser chat with user-supplied provider credentials. Conversations and settings live in browser storage; inference is requested directly from a selected provider. There is no application backend or account sync.

## Where things live

- `src/`: React/TypeScript UI, provider adapters, local tools, storage and PWA update logic. Start with [module boundaries](docs/MODULE-ARCHITECTURE.md); search `src/use-workspace.ts` for the operation instead of reading the whole file.
- `tests/`: unit and browser regression tests; `scripts/`: architecture, token and benchmark utilities.
- `public/`: PWA manifest, icons and service worker; `vite.config.ts`: build and precache configuration.
- `tokens/`, `DESIGN/`: design tokens and design references. `docs/`: focused specifications, checks and historical measurements.
- [Feature index](FEATURES.md); [current focus and backlog](task.md#current-focus).

## Run, test and release

Use [Run locally](README.md#run-locally), [Checks](README.md#checks), and [GitHub Pages deployment](README.md#github-pages-deployment), including its release-version subsection. The deployment workflow is [deploy.yml](.github/workflows/deploy.yml). The README is long: use these headings or search for the feature name.

## Task → read

| Task | Read first |
| --- | --- |
| Any change | [Agent rules](AGENTS.md), then the relevant row below |
| Find behavior or implementation | [Feature map](FEATURE-MAP.md#features-by-user-journey); search its feature name |
| UI or design | [Agent rules](AGENTS.md), [design](DESIGN/DESIGN.md), relevant feature; check locked decisions and project memory as instructed in the rules |
| Provider, model or errors | [Configure a provider](README.md#configure-a-provider), [provider errors](docs/provider-errors.md), [reasoning effort](docs/MODEL-REASONING-EFFORT.md) |
| Storage, backups, replies or architecture | [Module boundaries](docs/MODULE-ARCHITECTURE.md), then search the relevant operation in `src/storage.ts`, `src/backup.ts` or `src/use-workspace.ts` |
| PWA, offline or updates | [Data and offline behavior](README.md#data-and-offline-behavior), [deployment](README.md#github-pages-deployment), `public/sw.js` |
| Browser-first agent, CSV, file or network tools | [Current tasks](task.md#browser-first-agent-tasks), [agent architecture](docs/BROWSER-FIRST-AGENT.md), [CSV spec](docs/COMPOSER-CSV.md), [file access](docs/BROWSER-FILE-ACCESS.md), [network tools](docs/BROWSER-NETWORK-TOOLS.md) |
| Performance or mobile verification | [Long conversation](docs/LONG-CONVERSATION-PERFORMANCE.md) (search the relevant phase), [catalog measurements](docs/MODEL-CATALOG-PERFORMANCE.md), [device checklist](docs/MOBILE-DEVICE-CHECKLIST.md) |
| Prior reliability findings | [Historical review](ROADMAP.md#historical-reliability-review) and [LC issue proposals](docs/ISSUE-BACKLOG.md); verify their status against current code and tasks |

## External dependencies

- Gemini, OpenAI, Anthropic and OpenRouter provide optional cloud inference and model catalogs. Without a configured reachable provider, its chat and catalog requests fail; saved local content remains accessible. A new owner can supply their own credentials or choose another supported provider. See [provider setup](README.md#configure-a-provider) and [errors](docs/provider-errors.md).
- LM Studio is an optional local inference server. Without a reachable server its requests fail; install and configure a compatible server address as described in [provider setup](README.md#configure-a-provider).
- OpenAI also supplies voice transcription and live voice sessions; those features need an OpenAI key and network access even when another chat provider is selected. See the voice entries in the [feature map](FEATURE-MAP.md#features-by-user-journey).
- Static hosting serves the app and updates; without a reachable host initial installation and updates are unavailable, though a previously cached build can open offline. A new owner can use a static host and follow [deployment](README.md#github-pages-deployment) or adapt its workflow.
- Package installation and the optional Pages workflow require their respective package registry and hosting service. The owner can use their own accounts and hosting; no provider key is required to deploy.

The UI rule in [AGENTS.md](AGENTS.md) refers to project memory, which may require private access and may not accompany a transfer. No knowledge-base identifier or required private integration was found in the application code. Treat unavailable private memory as a handover gap and obtain the locked decisions from the owner before UI changes; it is not needed to run the app.
