# Content review for the room resume check

This review covers the scripts that changed for issue #70. The catalog, content generators and question data are unchanged. The [council polish review](../2026-11-11/council-polish/content-review.md) remains the basis for patch 7.41f. This note does not claim a new upstream audit.

- `scripts/room-resume-smoke.mjs` now starts its own headless, muted Chrome through `scripts/lib/feedback-browser.mjs`. It no longer needs a Chrome on port 9222. It waits up to 10 s for the stalled poll, so the stall can start anywhere in the 7 s reveal. After the stall, the room must reach the next round with at least 10 s on the clock. Before the fix, it reached the next round about 10 s after the stall, with 6 or 7 s left.
- `scripts/check-ui.mjs` runs `room-resume-smoke.mjs` after `check-gameplay-recovery.mjs`, so `pnpm check` now includes it. No retry rule changed.
