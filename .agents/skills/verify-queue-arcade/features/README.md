# Queue Arcade verification map

This folder is the maintained source for verifying what a player can do in Queue Arcade. Read this index, then use the matching feature file as the recipe. `$V` below means `.agents/skills/verify-queue-arcade/scripts/verify.mjs`, run from the repository root.

## Baseline preconditions

- A run started with `$V launch`, and `$V doctor` printed `"ok": true`.
- The run's file store is new. No votes, reports, parties or daily finishes exist until you make them.
- Steam is not configured. Every player is a guest.
- Each player is a separate Chrome (`--player NAME`), so each has its own guest ID, cookies and local stats.
- Never drive an instance that this run did not start, such as `pnpm dev` on port 3000 or production.

## Driving conventions

- Start each recipe from a fresh player (a new `--player` name) unless the recipe says otherwise.
- Use English accessible names with `--role` and `--name`. Use `data-testid` and `data-*` attributes through `--css` only where the feature file names them.
- The public room runs on the server clock: 15 s to answer, then a 7 s reveal. Wait for a phase with `wait --phase`. Do not sleep for a fixed time.
- The server picks the next round format. A recipe that needs one format waits for it and says how.
- Answer keys: `A` to `D` or `1` to `4` pick an answer in a four-choice round.

## Proof and skip reporting

- Capture the action and the resulting state: an ARIA snapshot or screenshot before and after, and the `state` output.
- Check a side effect from a second view: the crowd split, another player's screen, or a read-only API GET.
- Save artifacts with `--out <feature>/<step>.<ext>`. They land in `.local/verify/<run>/<feature>/`.
- With each artifact, record the feature file, the entry point used, the run ID and the commit from `doctor`.
- Report a path you could not reach with the command you ran and the unmet precondition. Do not report it as verified through another entry point.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph on the behavior a player sees. Then come four H2 sections in this order:

1. `Sub-features`: short IDs, one line each.
2. `How to get to it (user POV)`: every entry point a player uses.
3. `Driving it with verify.mjs`: starts with `Preconditions:`, then labeled steps that pair a player action with an exact command and the observable result.
4. `Gotchas`: traps that waste or invalidate a run.

Keep implementation details out. Name only player paths, stable handles, required state, commands and observable proof.

## Features

- [Lobby and settings](./lobby.md): the three entry points, the live-room card, mute, volume and language.
- [Public room](./public-room.md): join, answer, lock, reveal, crowd split, report a question, leave, and recovery after a stalled request or a frozen tab.
- [Queue Daily](./daily.md): six rounds, clues, reveals, the share text, the day streak and a reload.
- [Party](./party.md): create, invite by link, rename, chat, start, play and leave, with two players.
- [Profile and privacy](./profile-privacy.md): the guest profile, the Steam sign-in entry, the privacy page and the Question stats page.

## Deterministic checks for the same features

`pnpm check` runs scripted checks for most of these paths. Use them as a baseline. The map covers what they do not: real server rounds, varied paths and proof that a person can read.

| Feature             | Scripted checks (all inside `pnpm check:ui`)                                                                                       |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Lobby and settings  | `check-pages`, `check-layout`, `check-feedback-sounds`, `check-responsive-ui`                                                      |
| Public room         | `check-public-play`, `check-round-copy`, `check-gameplay-recovery`, `room-resume-smoke` (`pnpm check:resume`), `check-reports-api` |
| Queue Daily         | `check-daily`                                                                                                                      |
| Party               | `check-party-lobby`, `check-party-api`, `check-party-nicks`, `check-party-crowd`, `check-party-ended`                              |
| Profile and privacy | `check-pages`, `check-user-journeys`                                                                                               |
