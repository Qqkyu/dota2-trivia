# Queue Arcade council notes

Project-specific rules for the global `council` skill. Settled rulings live in `.agents/council/decisions.md`. The six-dimension rubric lives in `.agents/council/references/judge.md`.

## Scope and constraints

- Read `PRODUCT.md`, `README.md`, and relevant ADRs before starting.
- For a player UI review, cover the lobby, entry wait, all ten round formats, answering, locked answers, reveals, party setup and play, profiles, and shared controls. Include keyboard operation, sound controls, error recovery, desktop, short windows, phone reflow, and both English and Russian. Operator pages stay out of scope unless requested.
- Preserve the Dota visual style, game rules, and prior maintainer decisions. The 7 November 2026 simplicity audit keeps the public answer split only in the Room split card. Do not add accounts, daily gates, leaderboards, monetization, or new game modes during polish.

## Evidence and comparison

- Default comparison apps: Dotadle (`https://dotadle.net/`) and Guess the Hero (`https://www.guessthehero.com/`). Their daily or match-guessing loops are not requirements for Queue Arcade.
- Freeze the unchanged committed `main` baseline and competitor captures across the entire run. Give subjects neutral labels, rotate their order each round, and track the candidate's gap against `main` to spot judge drift.
- Capture helpers live in `.agents/council/scripts/` (`capture-ui.mjs`, `compare-shots.py`). You can also run `node scripts/check-responsive-ui.mjs` with `APP_URL`, `RESPONSIVE_SCREENSHOTS`, `RESPONSIVE_ARTWORK=1`, `RESPONSIVE_VIEWPORTS`, and `RESPONSIVE_CASES`. Label synthetic presence, empty votes, and fixture timers in every review packet, and supplement with real server interactions for locked answers, entry waits, crowd results, and errors.

## Review and approval

- Keep council UI edits uncommitted until annotated before/after screenshots with red highlights on each change are shown and approved.
- Store review screenshots in an ignored project folder, not only under `/tmp`.
