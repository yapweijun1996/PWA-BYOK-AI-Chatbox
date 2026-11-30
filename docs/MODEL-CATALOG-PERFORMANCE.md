# Model catalog behavior and measurements

Model badges are based on metadata returned by the provider: image input is shown when the provider lists image input, and reasoning is shown when the provider lists reasoning support. A missing badge means the catalog did not establish the capability; it does not establish that the model lacks it. Actual availability, output and cost can vary. Manual model entries may have no catalog metadata. The selector explains this in **About capability labels**.

The selector searches configured and explicitly loaded models. It normalizes each catalog when the selector is open, reuses the index across search changes, and unmounts its results and index on close. Each provider initially renders up to 30 models. **Show more** expands the current window by 30 up to 150; **Next models** and **Previous models** navigate further without mounting the entire catalog. All matching entries remain searchable. No model catalog is loaded merely by opening or searching.

## Synthetic comparison (2026-11-30)

The same 10,000-model synthetic LM Studio response was run against v0.2.62 and the updated build on the same Linux machine (Chromium 156.0.8078.79, Node 24.22.3, 1280 × 800 viewport, AMD EPYC 9V74, five visible CPUs). Each build used three fresh browser processes. Each run loaded the catalog, performed six search changes, attempted up to nine **Show more** actions, closed the selector, and reopened it. Results are medians of three runs, except the search proxy, which is the median of all 18 search actions.

| Measure | v0.2.62 | Updated build |
| --- | ---: | ---: |
| Rows mounted after up to nine expansions | 300 | 150 (cap reached after four) |
| Rows retained after closing | 300 | 0 |
| Result-container DOM descendants after expansions | 4,869 | 2,478 |
| Main-renderer JS heap after close, forced GC | 9.21 MiB | 8.43 MiB |
| Search proxy, Playwright fill plus two animation frames | 49.8 ms | 33.5 ms |
| Catalog load proxy | 88.3 ms | 88.0 ms |

The expansion checkpoints deliberately have different row counts: the updated selector stops expanding at its cap and offers page navigation. The search measurement includes Playwright and two animation frames; it is not pure filtering time or real keystroke latency. The heap is a forced-GC snapshot of the main renderer, not peak memory or total browser/device memory. The small sample and synthetic data do not establish performance on real mobile devices, other providers, or long-running sessions.

Raw samples: [before](benchmarks/model-catalog-before-2026-11-30.ndjson) and [after](benchmarks/model-catalog-after-2026-11-30.ndjson). To reproduce, build and serve each revision separately, then run `TEST_BASE_URL=http://127.0.0.1:55177/ MODEL_COUNT=10000 REPETITIONS=3 node scripts/benchmark-model-catalog.mjs`. Keep the machine, browser, viewport and fixture the same when comparing revisions. The benchmark uses mocked responses and does not contact a model provider.
