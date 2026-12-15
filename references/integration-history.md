## Integration evidence

### Reference-image integration

Live mixed-batch smoke passed on 2026-11-09 in a fresh omp session loading the updated extension. The batch requested `gpt-image-2.6-sunburst`, configured concurrency 2, and observed concurrency 2, with no retries or fallbacks:

| Job | Operation | References | Result |
| --- | --- | --- | --- |
| Relative local PNG | edit | 1 | HTTP 200; saved PNG |
| Missing local reference | edit | 1 | Failed locally; request timestamps and HTTP status remained null |
| Text-only prompt | generation | 0 | HTTP 200; saved PNG |

Batch directory: `~/Desktop/output/gpt-image-reference-smoke/batch-8l1vCk`
- Manifest: `~/Desktop/output/gpt-image-reference-smoke/batch-8l1vCk/manifest.json`
- Reference edit: `~/Desktop/output/gpt-image-reference-smoke/batch-8l1vCk/job-001-image-001.png`
- Text-only generation: `~/Desktop/output/gpt-image-reference-smoke/batch-8l1vCk/job-003-image-001.png`

The source and edited PNG were opened and visually compared: the orange cat, closed-eye expression, seated pose, teal mug, cream background, and composition appeared preserved, with the requested cobalt-blue bow tie added. This is visual preservation evidence, not a pixel-exact guarantee. The text-only output showed the requested navy origami boat. Both successful jobs had `reportedModel: null`; backend identity remains unreported.

A throwaway loader smoke also exercised local PNG loading, data-URL round-trip, HTTP(S) pass-through, rejected embedded URL credentials, MIME mismatch, non-image inputs, unsupported URL scheme, and cancelled local reading. It made no network requests. Live backend verification covers one local PNG reference with Sunburst; multiple references, remote/data URL delivery, other input formats, and Flare editing were not live-tested.

### Historical GPT Image 2.6 upgrade

At the time of this test the extension defaulted to GPT Image 2.6 Sunburst and accepted GPT Image 2.6 Flare explicitly. These results do not establish current model availability.

Live smoke passed on 2026-11-09 with omp 18.18.3 in a fresh, ephemeral session loading the updated extension explicitly. Exactly two independent calls generated one PNG each through existing omp-managed Codex OAuth; both returned HTTP 200 with zero failures, retries, cancellations, or fallbacks. Both files were opened and visually matched the requested orange cat beside a teal coffee mug on cream paper, without text.

| Selection | Requested model | Configured concurrency | Observed concurrency | Reported model |
| --- | --- | --- | --- | --- |
| Model and concurrency omitted | `gpt-image-2.6-sunburst` | 5 | 1 | `null` |
| Explicit Flare | `gpt-image-2.6-flare` | 1 | 1 | `null` |

Sunburst evidence:
- Batch directory: `~/Desktop/output/gpt-image-2.6-smoke/sunburst/batch-KyIqH7`
- Manifest: `~/Desktop/output/gpt-image-2.6-smoke/sunburst/batch-KyIqH7/manifest.json`
- Image: `~/Desktop/output/gpt-image-2.6-smoke/sunburst/batch-KyIqH7/job-001-image-001.png`

Flare evidence:
- Batch directory: `~/Desktop/output/gpt-image-2.6-smoke/flare/batch-ghe6nQ`
- Manifest: `~/Desktop/output/gpt-image-2.6-smoke/flare/batch-ghe6nQ/manifest.json`
- Image: `~/Desktop/output/gpt-image-2.6-smoke/flare/batch-ghe6nQ/job-001-image-001.png`

The endpoint accepted both requested 2.6 selectors but omitted backend model identity. This smoke verifies the new default and successful generation for each selector, not independent backend identification or five-way concurrency on 2.6.

### Historical GPT Image 2.5 evidence

On 2026-10-21, with omp 18.12.5 and Codex CLI 0.163.0, a single request to the official Codex OAuth `/backend-api/codex/images/generations` endpoint explicitly requested `gpt-image-2.5-sunburst` and returned HTTP 200 with a PNG in `data[].b64_json`. Existing omp OAuth was resolved in memory without copying secrets or using an API-key fallback. The server did not report its actual image model: Sunburst was the accepted requested selector, not an independently verified backend identity. Flare has not been live verified on this endpoint.

Live five-image smoke passed on 2026-10-21 in a fresh omp session using the auto-discovered extension and `skill://gpt-image`. The tool call omitted `concurrency` and `model`, exercising actual defaults: concurrency 5 and `gpt-image-2.5-sunburst`. All five jobs returned HTTP 200 and one decodable PNG each; zero failures, cancellations, retries, or provider fallbacks. `maxObservedConcurrency` was 5. Every request started at `2026-10-21T16:36:51.911Z`, before the first response finished at `16:37:14.977Z`, proving all five overlapped. Complete batch duration was 46.916 seconds.

Evidence manifest: `/tmp/gpt-image-batch-smoke/batch-O97w1x/manifest.json`. Five output PNGs and a visually inspected `preview-5-cats.jpg` are in that batch directory. All images matched their requested cat subjects. The server omitted model metadata for all jobs; report Sunburst as the requested/accepted selector, not independently verified backend identity. These `/tmp` artifacts are smoke evidence, not the default destination for future outputs.
