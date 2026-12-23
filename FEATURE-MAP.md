# Luma Chat feature map

Use this map to find a user-facing feature, the code that owns it, and the limits that matter when changing it. Statuses marked implemented were checked against source entry points on 2026-12-23; unverified marks rows not inspected beyond file existence; runtime and device behavior were not independently qualified. The map does not describe the version installed on a particular device. See the [README](README.md) for setup and the [implementation backlog](docs/ISSUE-BACKLOG.md) for proposed work.

## Follow one reply

```mermaid
flowchart LR
    C[Composer] --> W[Workspace session]
    W -->|Save user message and reply placeholder| DB[(IndexedDB)]
    W -->|Only after save commits| P[Selected provider]
    P -->|Stream answer, reasoning and usage| W
    W -->|Render| B[Message bubble]
    W -->|Checkpoint and final save| DB
    W -.->|Tools enabled and model requests a tool| Q[Local tool dispatcher]
    Q -.->|Bounded result| W
    W -.->|Tool result in a follow-up request| P
```

The browser contacts the provider directly; there is no application server. On the ordinary path, a failed initial save leaves the draft visible and sends no request. The dotted path exists only for a tool-enabled reply; the worker never receives the provider key. The orchestration lives in [`send` and `runReply`](src/use-workspace.ts).

## Features by user journey

| I want to… | Status | Detail | Code entry points |
| --- | --- | --- | --- |
| Open or recover my workspace | unverified | The themed launch screen waits for local settings, the selected chat and its draft before revealing the UI. Recovery offers retry or explicit reload without clearing data. | [Startup gate](src/startup.ts) · [Storage](src/storage.ts) |
| Find and organize a chat | unverified | The sidebar groups pinned, project and recent chats. `Ctrl/⌘ + K` searches locally. Use conversation actions to rename, pin, move, archive or delete; restore a chat from **Archived**. Desktop has a resizable sidebar; mobile uses a drawer. | [Sidebar](src/components/Sidebar.tsx) · [Grouping and search](src/workspace.ts) · [Conversation actions](src/components/WorkspaceActions.tsx) |
| Connect my model | implemented | **Settings → AI providers** supports Gemini, OpenAI, Anthropic, OpenRouter and LM Studio. Keys can stay in memory or be saved in a password-encrypted vault. LM Studio tokens are bound to the configured server base URL, including its path. | [Provider requests](src/providers.ts) · [Credential binding](src/credential-destination.ts) · [Encryption](src/crypto.ts) |
| Choose which model answers | unverified | Search on-demand catalogs in the composer, or enter a model ID in provider settings. A chat can inherit the global model or pin its own. Retry can reuse the original model selection with current credentials. Catalog listing is not proof of inference access. | [Model picker](src/components/ModelSelector.tsx) · [Model capabilities](src/model-options.ts) · [Configuration precedence](src/request-config.ts) |
| Compose, attach and send | implemented | Drafts and attachments belong to each chat. Voice calls connect directly to OpenAI with the user’s key, show live captions, and save the call transcript on the selected branch without sending a chat request. Voice input records up to 60 seconds and sends audio directly to OpenAI using the user’s OpenAI key; the transcription is appended for review and never sent automatically. Use the picker, drop or paste files; images, text, PDF, DOCX and XLSX are limited to 5 MiB each. PDF and Office documents are extracted locally as text (up to 100,000 characters). Image input is capability-gated. Desktop Enter sends, Shift+Enter adds a line, and IME composition does not submit. Stop retains partial output. | [Composer](src/components/Composer.tsx) · [Voice transcription](src/voice-transcription.ts) · [Voice calls](src/voice-call.ts) · [Attachment reader](src/attachments.ts) · [Send, stop and retry](src/use-workspace.ts) |
| Preview attached images | unverified | Open a thumbnail in a message or draft to view the image locally. Zoom or fit the image, drag to pan, and move between the images attached to that message or draft. | [Image viewer](src/components/ImagePreview.tsx) |
| Explore message branches | unverified | Retry replies or edit user messages to create versions. Switch with the version controls, or delete a confirmed subtree. Only the selected path is sent to a model. | [Branch data and migration](src/branches.ts) · [Conversation actions](src/use-workspace.ts) |
| Find a message in a branch | unverified | Search returns individual message matches, including hidden branches. Opening a result saves the selected path and focuses the matching message; shared ancestors keep the current path. | [Workspace search](src/components/WorkspaceSearch.tsx) · [Search matching](src/workspace.ts) |
| Read or copy a reply | unverified | Answers and available reasoning are displayed separately. Markdown, tables, math and highlighted code render locally. Copy a whole answer as raw Markdown or copy one code block. External images load only on request. | [Rich messages](src/components/RichMessage.tsx) · [Streaming Markdown and URL rules](src/rich-markdown.ts) · [Copy behavior](src/message-copy.ts) |
| Understand response speed or cost | unverified | Expand a reply footer for the requested/served model, arrival timings, throughput, tokens, cost and finish reason where available. Missing values show `N/A`; estimates are distinguished from provider reports. | [Response inspector](src/components/ResponseInspector.tsx) · [Provider normalization](src/provider-telemetry.ts) · [Metric calculations](src/response-telemetry.ts) |
| Let a model use local tools | unverified | **Tools** controls the persisted tool setting, which is enabled by default. Tool-capable models can use time, calculation, attachment analysis, text processing, local memory, and the QuickJS sandbox. Each reply allows up to two tool rounds and four executions. The card shows inputs, results, status, and timings. **Stop generating** cancels the active reply and supported tool execution. | [Tool rounds](src/tool-turn.ts) · [Local tools](src/local-tools.ts) · [Isolated runtime](src/js-tool-runtime/index.ts) · [Execution card](src/components/ToolExecutionCard.tsx) |
| Inspect what the app is using | unverified | The top-bar **Workspace Inspector** has six read-only tabs: Runtime, Context, Configuration, Telemetry, Storage and PWA. Export a sanitized diagnostic summary, not a chat backup. | [Inspector UI](src/components/WorkspaceInspector.tsx) · [Diagnostic export](src/workspace-inspection.ts) · [Session state](src/workspace-state.ts) |
| Back up or restore conversations | unverified | **Settings → Local data** exports JSON with conversations, branches, attachments, projects and preferences, excluding the key vault. Branch backups use version 2; version 1 remains importable. Oversized workspaces offer downloadable groups and name conversations that cannot fit. Import previews conflicts, offers skip or replace, and applies optional preferences in the same transaction as the selected records. This screen also requests persistent storage. Confirming **Clear all local data** invalidates outstanding unlocks and backup reads in this tab; a committed clear resets the key form, session keys and import preview. | [Byte-limited export groups](src/backup.ts) · [Import actions](src/use-workspace.ts) · [IndexedDB commit](src/storage.ts) · [Data contracts](src/data-contracts.ts) |
| Transfer one conversation | unverified | **Export conversation** in a sidebar row’s actions downloads one backup JSON with all branches, draft and message attachments, and the associated project, if any. **Import conversation** in the sidebar accepts a one-conversation backup and opens the same preview and conflict controls under **Settings → Local data**. Workspace preferences are excluded from this transfer. | [Conversation actions](src/components/WorkspaceActions.tsx) · [Backup format](src/backup.ts) · [Import plan](src/backup-import-plan.ts) |
| Reopen offline or update | unverified | After production assets are cached, saved chats, drafting, math rendering and the local JS runtime work offline. The installed worker serves one build’s HTML and integrity-pinned assets; a failed install leaves that build in place. Cleanup only removes obsolete builds of the same registration. The version button checks for updates without reloading an active reply. | [Service worker](public/sw.js) · [Precache generation](vite.config.ts) · [Update control](src/pwa-update.ts) |
| Preview generated code | unverified | Sandboxed code preview and offline JavaScript execution. See [Rich messages](README.md#rich-messages). | [Preview UI](src/components/WebPreview.tsx) · [Runtime](src/web-preview.ts) |
| Long conversations | partial | Experimental windowed rendering is off by default; device and accessibility validation remains. See [measurements](docs/LONG-CONVERSATION-PERFORMANCE.md#phase-one-prototype). | [Window layout](src/virtual-message-layout.ts) · [Message list](src/components/MessageList.tsx) |
| Change language or appearance | implemented | **Settings → Appearance** supports English, Simplified Chinese, Malay, and light, dark or system appearance. Reduced-motion preferences are respected during launch. Chat content is not translated. | [Preferences](src/components/Preferences.tsx) · [Translations](src/i18n.ts) · [Theme](src/theme.ts) |

## Boundaries worth knowing

- **Local history is not local-only inference.** Sending includes user messages, completed assistant answers and their supported attachments. Browsing provider tabs does not change the recipient. Use **Set as default provider** for unpinned chats or explicitly choose a model. Before existing history goes to a new cloud provider, [the sharing dialog](src/components/HistorySharingDialog.tsx) offers to include history, open a blank chat, or cancel. Reasoning, telemetry and raw execution cards are not replayed as ordinary chat history.
- **Stored is not synced.** IndexedDB is the persistent store; the session also contains buffered drafts and in-flight updates. There is no cross-device sync or live tab mirroring. Conversation writes check their last observed revision; on conflict **Save a separate copy** keeps this tab’s work without touching the original. Settings writes merge unrelated preferences against the latest stored record. Finished replies show a separate local-save status. **Retry local save** does not generate another reply. Archive and restore move the row only after the IndexedDB commit.
- **Backup and diagnostics serve different audiences.** Treat backup JSON as private: it includes raw conversation content and provider settings. A backup file is capped at 100 MiB on both export and import. Each file restores atomically; separate group files are independent. Diagnostics omit content, credentials, headers and endpoint addresses.
- **Offline execution is not an offline model.** Cloud inference still needs connectivity; LM Studio needs a reachable server. Tool results go back to the selected model and can trigger another billable request. A tool-assisted reply's footer describes the latest model request, not the cost of the entire turn.

For the rationale behind proposed storage, backup and offline-update changes, see the [engineering roadmap](ROADMAP.md). They are not listed above as implemented features.

## Planned Agent capabilities

| Capability | Planned change | Status |
| --- | --- | --- |
| Multi-step task | With tools enabled, the model may automatically use CSV analysis on a selected, authorized file. A valid tool call starts a task with budgets, stop reasons, and a visible timeline. | planned |
| Tool permissions | Restrict access to selected files or a user-authorized directory. Directory reads and changes follow the chosen permission level. CSV analysis keeps its input read-only. | planned |
| File workspace | Select individual files or authorize a directory for reading, creation, modification and deletion where supported. Mobile fallback uses file selection and download. | planned |
| Resume on this device | Store checkpoints by conversation branch, resume by user action, and reuse committed results. | planned |
| Task output | Preview the generated table and download a new CSV. | planned |
| Browser network tools | Make direct page retrieval available by default, and offer search when a compatible API is configured. Apply the selected permission mode. | planned |
| Context and usage | Summarize branch context and expand per-round usage reporting. | planned |

See the [Browser-first Agent architecture](docs/BROWSER-FIRST-AGENT.md), [Composer and CSV specification](docs/COMPOSER-CSV.md), and [Agent tasks](task.md#browser-first-agent-tasks).
