---
name: verify-queue-arcade
description: Drive the Queue Arcade web app (dota2-trivia) like a player in isolated headless Chrome and capture proof. Use before a production deploy, after a change to a screen, round format, room sync, Queue Daily or party flow, or when asked to verify, click through or reproduce a bug in this app.
---

# Verify Queue Arcade

Queue Arcade is a Next.js web game. Players answer Dota 2 trivia in one shared public room (`/play`), play six rounds of Queue Daily (`/daily`) or host a private party (`/party`). The only surface is the browser. This skill starts your own production build with a throwaway PostgreSQL database and drives it with Playwright through [`scripts/verify.mjs`](scripts/verify.mjs).

`pnpm check` is the deterministic gate: unit tests, data validation, a build and scripted browser checks. This skill covers the other part: drive the real paths in [`features/`](features/), vary them, and keep proof. Run both before a deploy.

All commands run from the repository root. Set a short alias first:

```bash
V=.agents/skills/verify-queue-arcade/scripts/verify.mjs
```

## Launch

```bash
$V launch            # prints {run, url, evidenceDir, runDir}
```

- The first launch builds into `.next-verify` (log in `<runDir>/build.log`). Later launches reuse that build while the code on disk is the same. Edits under [`.agents/`](../../) and [`docs/`](../../../docs/) do not trigger a rebuild. Pass `--rebuild` to force a build.
- In a new checkout or worktree, run `pnpm install` first. Without it, launch stops with `Cannot find package 'postgres'`.
- Launch needs PostgreSQL 17 binaries in `/opt/homebrew/opt/postgresql@17/bin` (`brew install postgresql@17`), or `PG_BIN_DIR` set to another PostgreSQL 17 `bin` folder.
- Each run starts its own PostgreSQL 17 on a free port, with its data and log in `<runDir>/postgres`, and applies the schema. The app then starts with [`scripts/start-production.mjs`](../../../scripts/start-production.mjs) on another free port, with that database and random secrets. Steam keys are empty. A run cannot complete a Steam sign-in with or without them (see [`features/profile-privacy.md`](features/profile-privacy.md)).
- Launch returns only when `/api/health` reports `ready` and `/play` answers 200.
- `.next` is untouched, so `pnpm dev` keeps working beside a run. `pnpm check` launches, checks and cleans up one run of its own (`pnpm check:verify-launch`), so it fails while another live run serves an older `.next-verify`.
- Several runs can share one build. A run that needs a rebuild refuses while another live run serves `.next-verify`. To verify two versions at once, use a second git worktree.
- The run folder is `/tmp/dota2-trivia-verify-<run>`, and cleanup deletes it. Do not put a git worktree at that path. Launch refuses a run ID whose folder is the checkout, and cleanup then keeps the folder.

## Doctor

Run this first, and again whenever anything looks wrong:

```bash
$V doctor            # exit 0 and "ok": true when the run is worth driving
```

It is read-only. It checks that the server process is alive and owns the port, health is `ready`, the run's PostgreSQL is alive and all three stores report `postgres` and ok, the build matches this run and the code on disk, each player's Chrome answers, and the evidence folder exists. If `buildMatchesSource` is false, the code changed after launch: clean up and launch again.

## Drive

Each `--player` is its own headless, muted Chrome with its own profile, so two players have separate guest IDs and cookies, like two people. The default player is `p1`. A player starts on its first `open`. Size and language are fixed at that moment.

```bash
$V open /play --player p1 --size phone        # sizes: desktop 1440x1000 (default), phone 390x844, small 360x740, tablet 820x1180, or WxH
$V open / --player ru --lang ru               # Russian copy (the app reads Accept-Language)
$V state                                      # URL, <main> data attributes, round timer, headings, alerts
$V wait --phase answering --timeout 30000     # waits for <main data-phase="answering">
$V click --role button --name "Public room"
$V fill --role textbox --name "Party chat" --value "gg"
$V press Enter
$V back                                       # the browser's Back button
$V wait --new-round --timeout 30000                # the next round is answering
$V wait --expr "Number(document.querySelector('[data-testid=round-timer]')?.textContent) <= 5"
$V aria --out play/reveal.aria.txt
$V shot --out play/reveal.png
$V eval "localStorage.length"
$V errors                                     # error lines from the server log, including browser error reports
$V sql "select count(*) from queue_arcade_round_votes"   # one query in a read-only transaction on the run's database
env $($V env) pnpm -s check:resume            # $V env prints APP_URL, DATABASE_URL and ARCADE_VOTER_SALT of the run
```

Every browser command prints the page state afterwards, so you see the result of each action. Pass each option and its value as separate arguments. An unknown option stops the command, so a typo never drives the default player by mistake.

Locators, in order of preference:

1. `--role R --name N` with the English accessible name (add `--exact` when a name is a prefix of another).
2. `--label L` for form fields.
3. `--css '[data-...]'` for the app's data attributes. `<main>` carries `data-phase` (`lobby`, `waiting`, `answering`, `reveal`), `data-round-id` and `data-client-ready`. The round clock is `[data-testid="round-timer"]`.
4. `--text T` only for content that has no role, such as a reveal line.

Do not use coordinates or DOM position. Add `--nth I` only when several equal controls are expected, such as four answer cards.

Rounds run on a 22 second server clock: 15 seconds to answer, then a 7 second reveal. On screen the answering phase holds at `00` for about one more second, so the reveal shows for about 6 seconds. Act inside one phase, and wait for the next phase with `wait --phase` instead of a fixed sleep. Your own pause between two tool calls can outlast a reveal, so the next command lands in a later round. Put the steps that must land in one phase, such as the answers, the reveal checks, a report or a purchase, in one shell command. Which format comes next is set by the server, so a journey that needs one format waits for it (see [`features/public-room.md`](features/public-room.md)).

## Evidence

Relative `--out` paths go under `.local/verify/<run>/` in the repository. That folder is ignored by git, and cleanup keeps it.

Proof standards:

- Drive the real user path: the visible control, with keyboard or click. Do not call internal setters, write `localStorage` to skip a step, or call an API the page would call for you.
- Capture the action and the result. Take an ARIA snapshot or screenshot before the action and after it, plus `state`.
- Check side effects with a second, read-only view. For example, the reveal's crowd split counts your vote, `GET /api/daily/summary` counts the finish, or a second player sees the chat line.
- Do not mock. The run already isolates the outside world: its own database, no Steam key, no production data.
- Report what you could not drive, with the command and the unmet precondition. Do not report a path as verified through another path. For example, Steam sign-in stops at the Steam redirect.
- Name the run, the commit (`doctor` prints `head`) and the feature file with every proof.

## Cleanup

```bash
$V cleanup           # or: $V cleanup --all
```

Cleanup stops only the processes this run started: Chrome and the server by their process group, PostgreSQL through its `postmaster.pid`. Then it deletes `/tmp/dota2-trivia-verify-<run>`. It keeps `.local/verify/<run>/` and prints its path. It also keeps `.next-verify` for the next launch. Run it after every run, including failed ones. `$V runs` lists runs that were left behind.

## Helpers

- [`scripts/verify.mjs`](scripts/verify.mjs): the only helper. `$V help` prints all commands and options.

## Feature map

[`features/README.md`](features/README.md) indexes one file per user-facing feature. Each file says how a player reaches the feature, how to drive it with [`verify.mjs`](scripts/verify.mjs), and which end state proves it works. Read the matching file before you drive. When a route, accessible name, data attribute or the round cadence changes, update the feature file in the same change.
