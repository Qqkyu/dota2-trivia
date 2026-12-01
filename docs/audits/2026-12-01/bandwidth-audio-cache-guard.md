# Bandwidth validator: round audio cache guard

`scripts/validate-bandwidth.mjs` checked that round audio stays out of shared caches by searching the round audio route for the text `"Cache-Control": "private, max-age=60"`. The route only had that text in a comment. PR #86 deleted the comment, and `pnpm check` failed although the behavior did not change.

The validator no longer searches source text for this rule. `tests/round-audio-offset.test.mjs` calls the real route in the answering and reveal phases, with and without a byte range, and requires `Cache-Control: private, max-age=60`. The test fails when `cachedAudioResponse` sends `public, max-age=60`.

No catalog file or content generator changed.
