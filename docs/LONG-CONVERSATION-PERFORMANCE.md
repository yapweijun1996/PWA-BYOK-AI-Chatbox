# Long conversation performance and virtualization design

## Baseline: first conversation load

Measured on 2026-11-27 with headless Chromium 156.0.8078.79, Node 24.22.3, a 1280×800 viewport, and an AMD EPYC 9V74 environment exposing five CPUs. The production build was served from localhost. The app shell was warm, IndexedDB was preseeded, and service workers were blocked to isolate the load from worker installation and network variability. This is not a cold-network or mobile-device measurement.

Each message contained two short paragraphs, a bold span, a link and inline KaTeX. Conversations alternated user and assistant messages. Three reloads were measured per size. `interactive` is the app's `luma:startup:interactive` performance measure from navigation start through startup reveal; all messages were verified present. DOM counts cover descendants of `.messages` and include KaTeX markup.

| Messages | Interactive samples (ms) | Median (ms) | Message DOM descendants |
| ---: | --- | ---: | ---: |
| 250 | 1301, 1139, 1283 | 1283 | 22,250 |
| 500 | 1479, 1989, 1557 | 1557 | 44,500 |
| 1000 | 3369, 2736, 3113 | 3113 | 89,000 |
| 2000 | 7126, 6196, 5628 | 6196 | 178,000 |

The sample is intentionally Markdown- and math-heavy; other content, devices, fonts and caches will differ. Measurements are observations, not performance budgets. Reproduce against a built app with `npm run build`, start `npm run preview -- --port 55167`, and run `node scripts/benchmark-long-conversation.mjs`. Set `MESSAGE_COUNTS`, `REPETITIONS` or `TEST_BASE_URL` to change the run. The script creates an isolated browser context and seeds a synthetic conversation.

The default implementation memoizes active paths and message rows but mounts the whole active path. It improves draft and streaming updates; it does not cap initial Markdown parsing, layout cost, or DOM size. For a single long streaming response, display updates after 8,192 characters are coalesced to at most one per 120 ms while data continues to accumulate and persist normally. Terminal states display their full raw source immediately. A local 24-chunk/18 ms experiment produced 24 Markdown DOM update batches before coalescing and 4 afterward; these values depend on scheduling and are not a device-independent speedup.

## Phase-one prototype

The experimental setting is in **Settings → Appearance**, off by default and limited to the current tab (including reloads). It activates at 200 messages. The full conversation remains the source of truth; only a window and height spacers are mounted. The prototype measures mounted rows, overscans two screens and maintains a visible-message anchor as rows or viewport dimensions change. Offscreen heights from an earlier width or font remain estimates until remeasured.

Code, attachments, reasoning, images and completed tool cards can appear in the virtual window. In-app search resolves a result against the complete active path, estimates its position, mounts its window and then focuses and highlights the measured message. Search follows existing branch activation and does not mount the complete conversation. Rapid navigation or a newer search cancels stale focus work. Browser Find and screen-reader traversal still require **Show full conversation**.

Interacting with or focusing a message retains that row, including open tool details and preview instances, even after it leaves the visible window. After scrolling settles, inactive retained rows beyond the two-screen overscan are automatically released. Focused or selected rows, open previews and details, images, pressed controls, scrolled code or tool output, and a message with an open action dialog remain protected. Cleanup is paused while a pointer is held, during text selection, and when the virtual list is inactive. **Release inactive views** also releases eligible retained rows and reports how many remain protected. **Release all retained views** asks for confirmation when protected content would be affected; it can close previews and stop running preview code. Both actions release temporary DOM views only; saved messages are unchanged. The list measures rows and captures the reading anchor before releasing them. Navigation and starting a reply follow their existing lifecycle; starting a reply disables the experiment. Text selection temporarily displays the complete active path until **Resume virtual mode**, so cross-screen selection can include unmounted messages. **Copy conversation** copies raw text for the entire active branch without mounting it; it excludes hidden branches and attachment data. Real mobile and assistive-technology validation remains outstanding, and this experiment remains off by default.

A local comparison used the same synthetic fixture and environment described above, with separate three-reload runs for each mode. The virtual run pre-enabled the per-tab switch; the full run used the default. Measurements are illustrative, not release budgets:

| Messages | Full median interactive (ms) | Prototype median interactive (ms) | Full / prototype DOM descendants |
| ---: | ---: | ---: | ---: |
| 500 | 1,935 | 329 | 44,502 / 661 |
| 1,000 | 2,905 | 312 | 89,002 / 661 |
| 2,000 | 5,697 | 312 | 178,002 / 661 |

The prototype measurements were taken near the end of the synthetic conversation after two animation frames; mounted counts and timings vary with content and viewport. Run `VIRTUAL=1 node scripts/benchmark-long-conversation.mjs` for the opt-in case. The comparison does not establish performance on real phones or for conversations that deliberately fall back to full mode.

## Retained-view stress measurements (2026-11-30)

Measured on v0.2.51 with headless Chromium 156.0.8078.79 and Node 24.22.3, Linux x86-64 on AMD EPYC 9V74, 1280×800 viewport, five visible logical CPUs and a cgroup quota of four CPUs. Each of three runs for each scenario used a new browser and isolated profile. The production build ran locally; the shell was warmed by an initial navigation, the service worker was blocked, and a synthetic 1,000-message conversation containing Markdown, a code block and a completed tool card was seeded into IndexedDB. No provider, real conversation or API key was used. These are local synthetic observations, not mobile or cold-start performance budgets.

The inactive-view stress case programmatically focuses message controls while holding a synthetic pointer down, deliberately suspending automatic cleanup until pointer-up. It is an adverse sustained-interaction scenario, not ordinary idle behavior. The protected-card case opens completed tool cards; the preview case opens static sandboxed HTML previews. Scripted interactions and scrolling are not human-speed simulations. In each table, values are medians of three independent runs. The input figures are the median of each run's p50 and p95 over 25 Playwright `fill` operations, each followed by two animation frames; they include driver and frame scheduling and are **not** physical key-to-paint measurements. The baseline's roughly 33 ms includes the two-frame wait.

Before each sample, CDP requests garbage collection for the main page target. **JS heap** is that target's `JSHeapUsedSize`, not the heap of every iframe or process. **Browser PSS** is the sum of Linux proportional-set sizes for Chromium processes reported by CDP; it apportions shared pages and excludes the Vite server and Playwright driver. All reported process entries were readable in these runs. Neither figure is a peak or total device-memory measurement. DOM counts cover descendants of `.messages` and exclude iframe documents.

| Scenario and checkpoint | Mounted messages | Message DOM descendants | Main JS heap MiB | Browser PSS MiB | Input proxy p50 / p95 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Tool scenario, no retained views | 4 | 731 | 7.1 | 308.4 | 33.4 / 46.9 |
| 50 expanded tool cards | 53 | 9,649 | 11.0 | 336.2 | 33.4 / 50.0 |
| 150 expanded tool cards | 153 | 27,849 | 16.6 | 374.7 | 66.7 / 83.6 |
| 300 expanded tool cards | 303 | 55,149 | 25.1 | 437.4 | 100.1 / 134.8 |
| After confirmed release of 300 cards | 6 | 1,096 | 9.4 | 332.4 | 33.3 / 45.6 |
| 300 inactive views under held-pointer stress | 303 | 55,149 | 25.0 | 416.4 | 100.1 / 145.2 |
| After pointer-up and idle cleanup | 8 | 1,460 | 9.4 | 320.4 | 33.4 / 46.0 |

All 300 open tool cards remained mounted during the idle protection check. The median end-to-end time for the confirmed release, including Playwright interaction, the confirmation and waiting for two frames after most offscreen rows disappeared, was **1,777 ms**. This is wall time, not a measurement of main-thread blocking or a pure algorithm benchmark. In the held-pointer stress case, automatic cleanup reached fewer than half the retained rows after a median **1,741 ms** from pointer-up; this includes the deliberate 1,500 ms quiet period and polling. Five of the original 300 remained in the rendered window. Release removes retention, so views still in the current window can remain mounted.

| Static HTML preview checkpoint | Mounted messages / preview frames | Main JS heap MiB | Browser PSS MiB | Input proxy p50 / p95 ms |
| --- | ---: | ---: | ---: | ---: |
| No retained previews | 4 / 0 | 7.1 | 310.5 | 33.3 / 33.5 |
| 10 open previews | 13 / 10 | 9.1 | 343.2 | 33.3 / 34.1 |
| 25 open previews | 28 / 25 | 10.5 | 374.4 | 33.3 / 46.1 |
| 50 open previews | 52 / 50 | 12.5 | 421.5 | 50.0 / 62.9 |
| After confirmed release | 5 / 3 | 10.2 | 401.7 | 33.3 / 33.9 |

All 50 preview frames remained mounted during the idle protection check. The three frames still present after release were in the current window. In a **separate three-run follow-up**, its median browser PSS was 309.2 MiB at baseline, 420.9 MiB with 50 previews, and 400.4 MiB after release with three frames still visible. After scrolling to untouched messages and confirming zero preview frames, it was 338.1 MiB; after another 10 seconds and a main-target GC it was 331.7 MiB. This residual difference does not establish a leak: Chromium process lifecycle, allocators, caches and measurement noise can retain memory. No heap snapshot or long-duration leak analysis was performed.

The clearest next targets are reducing the cost of many protected rows and profiling confirmed bulk release; preserving active previews and focus still takes priority. Validate any improvement with repeated device measurements, browser traces and real mobile/assistive-technology testing before considering default-on rollout.

Reproduce with `npm run build`, then `npm run preview -- --port 55167 --strictPort` in another terminal, followed by `node scripts/benchmark-retained-views.mjs`. Use `TEST_BASE_URL`, `MESSAGE_COUNT` (at least 400), `REPETITIONS`, or `SCENARIOS=inactive,tool,preview` to adjust the run. Add `SCENARIOS=preview PREVIEW_RELEASE_DELAY_MS=10000` for the zero-frame follow-up. Linux `/proc` permissions are required for process PSS; an unavailable sample is reported as `null`. The raw synthetic measurements are available in [main run](benchmarks/retained-views-2026-11-30.ndjson) and [zero-frame follow-up](benchmarks/retained-preview-release-2026-11-30.ndjson). The added delay option and its metadata were added after the main run; its default zero-delay behavior matches that run.

## Deferred details comparison (2026-11-30)

In virtual mode, a message now defers the bodies of collapsed reasoning, tool cards and response inspectors until each is first opened. Once opened, the body remains mounted when the details are collapsed, so its state, scroll position and any active preview survive. Retained rows still follow the existing safe-release rules. Full-conversation mode continues to mount collapsed bodies, preserving its existing browser Find and accessibility behavior; consequently this optimization primarily benefits untouched details in the experimental virtual mode.

The same `benchmark-retained-views.mjs` fixture and method described above was run immediately before (v0.2.52) and after (v0.2.53), on the same local Chromium 156 / Node 24 environment and 1,000-message fixture. Each cell is the median of three independent fresh-browser runs per build. The data below are synthetic; the input proxy includes Playwright and two animation frames, and browser PSS is not peak or total device memory.

| Checkpoint | Before: message DOM descendants | After: message DOM descendants | Before / after main JS heap MiB | Before / after browser PSS MiB | Before / after input p50 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| 300 expanded tool cards (303 messages mounted) | 55,149 | 36,300 | 25.1 / 22.9 | 438.4 / 433.4 | 100.1 / 68.5 |
| 300 inactive retained views under held-pointer stress | 55,149 | 30,000 | 25.0 / 19.6 | 415.5 / 402.4 | 100.2 / 66.7 |
| 50 open static previews | 11,067 | 6,751 | 12.5 / 11.6 | 421.0 / 420.5 | 50.0 / 33.4 |

The 300-card DOM reduction is approximately **34%**; the inactive-view and preview checkpoints fell approximately **46%** and **39%**, respectively. Open tool bodies and preview frames were still present and were verified through idle and release; the savings come from other bodies that were never opened. The median confirmed release proxy for 300 cards changed from 1,731 ms to 1,245 ms, including the confirmation, Playwright and frame waits. These small samples are not proof of equivalent improvement on every machine, and PSS barely changed for the preview scenario because browser and iframe costs remain. No claim about peak memory, real keystroke latency, mobile devices or long-term leaks follows from this measurement.

Raw samples: [before](benchmarks/retained-dom-before-2026-11-30.ndjson) and [after](benchmarks/retained-dom-after-2026-11-30.ndjson). Reproduce using the benchmark command and limitations in the preceding section; retain the same scenario, browser, viewport, fixture and machine when comparing builds.

## Explicit static-preview suspension (2026-11-30)

Static previews can be paused individually or through the confirmed **More actions → Pause offscreen static previews** action for the current conversation. This removes each eligible iframe while keeping its message and a resume control mounted. Resume rebuilds the frame from the original source, including offline; temporary preview changes, inputs and scroll position are reset. Visible, focused, interactive and full-screen previews and JavaScript execution are excluded from the bulk action. No preview is paused automatically. Interactive frames retain separate execution contexts but share one console message listener, routed by the exact source window.

Using the same 1,000-message synthetic fixture, headless Chromium 156, Node 24 and machine, the medians of three fresh-browser runs were:

| Checkpoint | Retained preview messages | Iframes | Browser process PSS | Main JS heap |
| --- | ---: | ---: | ---: | ---: |
| Before change, 50 open previews | 50 | 50 | 418.6 MiB | 11.6 MiB |
| After change, before pausing (idle) | 50 | 50 | 416.8 MiB | 11.8 MiB |
| After confirmed batch pause | 50 | 0 | 358.0 MiB | 11.9 MiB |
| Ten seconds after batch pause | 50 | 0 | 348.7 MiB | 12.0 MiB |

The immediate PSS change from the after-change idle checkpoint is 58.8 MiB, about 14%. The median batch action took 238.8 ms, including Playwright, confirmation and frame waits. The retained rows and their controls stayed mounted; DOM count and main-page heap did not decrease in this fixture. Before a user pauses anything, iframe resource use remains comparable to the earlier build. Browser process PSS is a snapshot, not peak or total device memory; the input proxy and timing include automation overhead. These small synthetic measurements do not establish savings on real mobile devices or prove the absence of leaks.

Raw samples: [before](benchmarks/preview-resource-before-2026-11-30.ndjson) and [after](benchmarks/preview-resource-paused-2026-11-30.ndjson). Build and serve the app as described above, then run `SCENARIOS=preview REPETITIONS=3 PREVIEW_PAUSE_OFFSCREEN=1 PREVIEW_PAUSE_SETTLE_MS=10000 node scripts/benchmark-retained-views.mjs`. The earlier baseline used the prior benchmark revision without pause-specific metadata; its fixture and measurement method were the same. Linux `/proc` access is needed for PSS.

## Later virtualization work (design only)

**Goal:** bound mounted message DOM for large active branches while retaining branch isolation, reliable scroll anchoring and explicit access to every message. Do not change the persisted conversation schema or provider request history.

- **Model and indexing.** Build the virtual list from the full ordered active-path message IDs. Search the full persisted text and branch graph, including existing hidden-branch rules; do not search only mounted nodes. Map result IDs to active-path indices after branch activation. Keep exports, provider history, metrics and deletion based on the full model, never the visible window.
- **Window and size estimates.** Enable only above a measured threshold, with overscan above and below the viewport. Use stable message IDs and a height cache keyed by message ID plus width, theme, font settings and relevant expansion state. Measure actual mounted heights with `ResizeObserver`; invalidate estimates on width, locale, font, image, tool, math or expansion changes. Retain the streaming message and its nearby context. Use bounded caches and a fallback estimate for unseen messages.
- **Anchoring and following.** Preserve the first visible message ID and its pixel offset when estimates or heights change. At the bottom, keep the existing follow behavior; when reading earlier content, do not jump as new tokens arrive. Restore anchors after branch switches, device rotation and viewport changes. Avoid synthetic scroll events being mistaken for user intent, and test repeated fast scrolls, font loading and oversized messages.
- **Search and focus.** For an in-app search result, activate the appropriate branch, resolve its ID to an index, mount the range, wait for layout, adjust the anchor, then focus and highlight the actual message. Cancel stale requests on navigation or a newer search. Native browser Find cannot discover unmounted text: provide a clearly labeled full-conversation mode or use in-app search; do not claim native Find searches unloaded messages. Screen-reader traversal likewise needs an accessible full-content mode or an equivalent tested navigation mechanism.
- **Copy and selection.** Partial text selection inside a mounted message remains native. A drag selection cannot span nodes that are not mounted; offer an explicit full-conversation selection mode that mounts the active path, and retain the existing raw-Markdown mapping for selections across bubbles. Provide separate copy-message and copy-conversation actions backed by the active-path model. Do not silently truncate a selection or include hidden branches. Explain the memory cost of full-content mode.
- **Interactive state and lifecycle.** Store reasoning/tool expansion, code wrap, preview settings and other user-visible state outside disposable rows or pin affected rows. Never silently restart an interactive preview or terminate a running worker because its row leaves the viewport. Close, stop and navigation semantics must remain explicit. Downloads and streaming execution retain their current security boundaries.
- **Cross-tab and failures.** Invalidate indices and measurements on committed external changes, conflict resolution, imports, deletion and branch changes. Recover gracefully if a requested message disappears. Avoid persisting virtualization state in backups or treating viewport data as conversation content.
- **Rollout and verification.** Prototype behind an opt-in setting, compare cold and warm initial loads, interaction latency, DOM count and memory at 250/500/1000+ messages on desktop and real mobile devices. Test keyboard, screen readers, reduced motion, browser Find/full-content mode, long and short messages, images, code preview, tool execution, branch search, cross-message copy and anchor restoration. Establish budgets and regression thresholds from repeated device measurements before enabling by default. Provide a full-render fallback for unsupported environments or failed measurements.
