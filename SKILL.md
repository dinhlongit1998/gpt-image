---
name: gpt-image
description: Generate or edit images, write or improve image prompts, reconstruct prompts from pictures, and review visual results. Direct portraits, lookbooks, products, food, architecture, fantasy, cinematic stills, storyboard keyframes, illustration and posters. Use for consistent subjects across images and reference-based edits. Render via gpt_image_batch with OMP Codex OAuth.
compatibility: Requires the user-level gpt-image-batch.ts omp extension, discovered in a new omp session; existing Codex OAuth credentials are resolved by omp.
---

# GPT Image — Visual Director for OMP

Adapted from https://github.com/wuyoscar/GPT-Image2-Skill (MIT). Also consult the official execution guidance at https://github.com/openai/codex/tree/main/codex-rs/skills/src/assets/samples/imagegen. The gallery supplies prompt references, not evidence of transport/model availability.

Reference-image transport follows the typed Images request shape in [darkamenosa/codex-imagen](https://github.com/darkamenosa/codex-imagen/blob/main/scripts/codex-imagen.mjs): local images become base64 data URLs and references are sent as `images[].image_url` to `/images/edits`. This integration does not use that project's default `/responses` backend, credential-file access, refresh logic, retries, or default image model.

## Authentication and model policy

- Use `gpt_image_batch`, installed at `~/.omp/agent/extensions/gpt-image-batch.ts`. Start a new OMP session to discover a changed extension. Before execution check the native tool schema or `gpt_image_batch --help` when exposed through the shell. If unavailable, report the blocker instead of switching providers.
- Authentication is managed by omp using existing Codex OAuth. Never read, print, copy, or export access/refresh tokens, request an API key, or mutate credentials/configuration.
- Use `gpt-image-2-codex` by default. For explicit 2.6 requests use `gpt-image-2.6-sunburst` unless Flare is requested. Send the requested model unchanged. If the server reports a different model, save, inspect and deliver valid images with a clear warning naming both models and any quality downgrade. Do not label the output as the requested model, retry, or switch models because of the mismatch.
- No API-key fallback, upstream CLI fallback, `generate_image` fallback, or Codex built-in image-generation fallback is allowed. Do not use the `/responses` image-generation route: it did not honor the requested image model. The official Codex built-in has no image model selector.
- The extension uses only the official `https://chatgpt.com/backend-api/codex/images/generations` (text-only) and `/images/edits` (with references) endpoints. The chat carrier `openai-codex/gpt-6-luna` supplies authentication, not an image-model selector.
- Distinguish `requestedModel` from `reportedModel`. A successful request with an explicit selector establishes that the request was accepted, not independent identification of the backend model. If the server omits its model, report it as unreported/null; do not label the backend identity as verified.
- Official model IDs: [GPT Image 2.6 Sunburst](https://developers.openai.com/api/docs/models/gpt-image-2.6-sunburst) and [GPT Image 2.6 Flare](https://developers.openai.com/api/docs/models/gpt-image-2.6-flare), announced in [Introducing Images 2.6](https://openai.com/index/introducing-images-2-6/). The public Image API supports additional 2.6 capabilities, but that does not establish support on this Codex OAuth endpoint.

## Workflow
All paths below are relative to this skill directory (`skill://gpt-image/` in OMP). Load only the relevant guides. Reply in the user's language. Keep routine planning internal; a short request should still work in one turn.

1. **Decide the deliverable first.** For advice, planning, prompt writing, reverse engineering and review, do not call the image service. For direct creation/editing, render unless blocked. For a video brief supply only the requested stills or handoff; do not submit video tasks. Read [brief contract](core/parameter-lock.md) for creative tasks. If critical inputs conflict or are missing, ask a targeted question before spending quota.
2. **Special tasks:** read [image to prompt](tools/image-to-prompt.md), [prompt optimizer](tools/prompt-optimizer.md) or [diagnosis](tools/image-diagnosis.md) as appropriate. For pure QA go straight to [visual validation](core/visual-validation.md). For a verbatim prompt skip styling.
3. **Bind sources before styling.** For edits or references read [reference roles](core/reference-lock.md). For recurring subjects, related sets or dependent frames read [continuity](core/continuity-lock.md). Keep the same locks across guides. Read [router](core/director-router.md) and its selected guide when creative direction is needed. For additional inspiration use [gallery](references/gallery.md) and one matched category, or one relevant [craft](references/craft.md) section. Gallery examples are not attached inputs; attribute adapted examples. Historical API settings are not current tool options.
4. **Compose** using [prompt composer](core/prompt-composer.md). For planning only, stop at the requested artifact. For execution attach sources in actual `reference_images` arrays and pass requested controls as batch options. Explain unsupported masks or GIF/SVG output rather than sending invented fields.
5. **Dispatch** exactly N jobs for N requested files, no extra variants, comparisons or retries. Group independent jobs sharing settings (1–50 per invocation; split larger groups). Five independent images go in **one call with concurrency 5**. Dependencies take precedence: verify a required anchor before launching dependents. Use bounded concurrency, never guess a saved path.
6. **Verify** every delivered image with [visual validation](core/visual-validation.md). Surface material deviations and unknowns. Report actual successful paths, batch directory, manifest, failures, operation, reference count, observed concurrency, requested and reported model, settings vs reported quality/background/size, actual file dimensions and job warnings. Report usage once per job if provided; missing counts are unknown. Do not regenerate on a failed check without explicit permission.

## Tool arguments and five-image example

- `jobs`: 1–50 objects containing `prompt` and optional `reference_images`.
- `jobs[].reference_images`: omit or use `[]` for text-only generation. For edits, provide an ordered array of local paths, HTTP(S) URLs without embedded credentials, or base64 image data URLs. Local paths resolve from the tool working directory; PNG, JPEG, WebP, and GIF inputs are accepted, up to 50 MB per local/data image. Local files are encoded in memory; remote URLs are passed to the image backend, not fetched with OAuth credentials. Do not attach unrelated private images. Reference paths, URLs, and base64 data are omitted from manifests.
- `concurrency`: integer 1–10; default 5.
- `quality`: `high` (default, highest available request), `medium`, `low`, `auto`. Use `high` unless the user specifies otherwise. The server may return a lower quality.
- `size`: `auto` (default) or pixel dimensions such as `1024x1024`, `1536x1024` or `1024x1536`. The endpoint may reject or override a requested size.
- `background`: `auto` (default), `opaque`, `transparent`.
- These three options apply to all jobs, including edits. Example top-level options: `{"quality":"high","size":"1536x1024","background":"opaque"}`. Omit unspecified options.
- `model`: `gpt-image-2-codex` (default), `gpt-image-2.6-sunburst`, or `gpt-image-2.6-flare`.
- `output_dir`: optional destination root, relative to the current working directory unless absolute; defaults to `output/imagegen`. Each invocation creates a unique batch subdirectory.

When the user requests five botanical poster variations, make one `gpt_image_batch` call:

```json
{
  "jobs": [
    {"prompt": "An original minimalist botanical poster: one green monstera leaf centered on warm ivory paper, clean flat graphic shapes, generous negative space. No lettering or watermark."},
    {"prompt": "An original minimalist botanical poster: one silver-green eucalyptus branch centered on warm ivory paper, delicate gouache texture, generous negative space. No lettering or watermark."},
    {"prompt": "An original minimalist botanical poster: one golden ginkgo leaf centered on warm ivory paper, crisp screen-printed shapes, generous negative space. No lettering or watermark."},
    {"prompt": "An original minimalist botanical poster: one deep-green fern frond centered on warm ivory paper, fine ink detail, generous negative space. No lettering or watermark."},
    {"prompt": "An original minimalist botanical poster: one blue-green olive branch centered on warm ivory paper, soft watercolor edges, generous negative space. No lettering or watermark."}
  ],
  "concurrency": 5,
  "model": "gpt-image-2-codex",
  "output_dir": "output/imagegen"
}
```

## Reference-image generation and editing

To preserve a subject or style, attach the source image explicitly. Multiple references belong in the same job's array, in the order described by the prompt:

```json
{
  "jobs": [{
    "prompt": "Use reference image 1 as the character reference. Preserve the orange cat's face, pose, cream paper texture, composition, and teal mug. Add a small blue bow tie to the cat. No text.",
    "reference_images": ["./cat.png"]
  }],
  "model": "gpt-image-2-codex",
  "output_dir": "output/imagegen"
}
```

Jobs with references use `/images/edits`; jobs without references keep using `/images/generations`. A mixed batch is supported. An unreadable or unsupported local reference fails only its job before an image request is sent; other jobs continue. Never silently drop a failed reference and regenerate from text alone. New omp sessions load the updated schema; an already running session can still expose the old schema.

## Failure handling and results

Each job makes exactly one request, with no automatic retries or regeneration. The extension observes cancellation and a 300-second per-request deadline. Partial failure preserves successful files and returns per-job results, request start/finish times, `maxObservedConcurrency`, batch directory, and manifest path in JSON text and tool details. An invocation can indicate failure while still containing usable successful paths: report both, not an all-or-nothing summary.

Surface authentication, subscription, quota, policy, transport, timeout, and zero-image errors. Keep the manifest and successful files. Rerunning a failed job or generating any replacement requires user authorization; do not silently rerun the entire batch, switch providers/models, or rewrite prompts to evade errors. Use actual returned paths rather than guessing filenames.

## Design provenance

Original guidance informed by the public [portrait](https://github.com/liyue-aigc/female-portrait-director), [fashion](https://github.com/liyue-aigc/female-outfit-director), [outfit](https://github.com/liyue-aigc/outfit-director), [world design](https://github.com/liyue-aigc/xianxia-visual-director), [shot design](https://github.com/liyue-aigc/xianxia-cinematic-video-director) and [Seedance](https://github.com/liyue-aigc/seedance-2-5-video-director) projects. No external director installation or video submission is required. Historical [integration evidence](references/integration-history.md) is not a guarantee of current backend capability.
