# Content review for the room resume check

This review covers the scripts that changed for issue #70. The catalog, content generators and question data are unchanged. The [council polish review](../2026-11-11/council-polish/content-review.md) remains the basis for patch 7.41f. This note does not claim a new upstream audit.

- `scripts/room-resume-smoke.mjs` now starts its own headless, muted Chrome through `scripts/lib/feedback-browser.mjs`. It no longer needs a Chrome on port 9222. It waits up to 10 s for the stalled poll, so the stall can start anywhere in the 7 s reveal. After the stall, the room must reach the next round with at least 10 s on the clock. Before the fix, it reached the next round about 10 s after the stall, with 6 or 7 s left.
- `scripts/check-ui.mjs` runs `room-resume-smoke.mjs` after `check-gameplay-recovery.mjs`, so `pnpm check` now includes it. No retry rule changed.
- `scripts/check-gameplay-recovery.mjs` now waits until the page shows the round the mock serves, with an enabled answer card, before it clicks. A room poll sent just before the mock moved to the next round could still land with the previous round. The click then hit a disabled card and sent no vote. The check failed this way on the build before #70 (1 of 10 runs) and after it (4 of 17 runs), including twice in one `pnpm check`. What the check proves is unchanged.
