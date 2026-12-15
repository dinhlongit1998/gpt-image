# Sets and handoffs

Use one shared card for a sequence, catalog or recurring cast. Track fixed subject cues and wardrobe, product markings and proportions, landmark positions, camera side and travel direction, time/weather, key light and palette. Keep a short per-frame delta: visible action, position, shot scale, changed prop state, and the end state inherited by the next frame. A wet coat stays wet until something changes it. A reverse angle needs an intentional bridge or a new orientation cue.

Determine the dependency graph before grouping jobs:

- With a supplied anchor, independent variants can share the same ordered inputs and run together. Vary only the requested axes. Repeat the concrete invariants inside each standalone prompt; the endpoint cannot see the card or earlier chat.
- Without an anchor, if the same recognizable subject is required, use the first requested output as anchor when suitable. Render that one first, inspect it, then attach its real saved file to the remaining independent jobs. Keep the original reference when it controls identity. If a frame depends on the preceding result, wait for that result instead of guessing a path. In a plan use symbolic outputs, never present them as existing files.
- Count the anchor within the budget: five requested stills means 1 + 4, not 1 + 5. If an additional asset is necessary, obtain permission first. If the anchor fails or drifts, hold dependent jobs, explain why, preserve successful files and ask before regenerating. A contact sheet is not a substitute for separate frames.
- Split groups that require different batch-level model, quality, size or background. Preserve logical output numbering across groups. Do not invoke a video generator or paid submission from an image handoff.

Compare the whole set in order, then inspect each output for continuity. Report the first frame where a drift appears and the smallest change that would address it.
