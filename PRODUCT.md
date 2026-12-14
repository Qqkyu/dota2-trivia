# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

The primary player is a Dota 2 player who has pressed Find Match and is waiting for Accept.
They most often have Queue Arcade open in a browser on the same PC, beside the Dota client
(maintainer: "probably"). Accept can appear at any second, so they must be able to leave
mid-round with nothing lost.

Sometimes the same player opens it outside a queue as a normal trivia session (maintainer:
"sometimes maybe"). Phone play is supported but is not the primary situation.

Secondary audiences:

- Friends in a private party room at `/party`, joined by link or code, with a shared round
  clock, ranking, and small chat.
- The maintainer, who is the only developer, reviewer, and operator (binding). There are no
  team workflows to design for. Reviewer tools (`/calibration`, `/ops`) are for one person.

## Product Purpose

Queue Arcade is an unofficial browser arcade for the gap between Find Match and Accept.
Dota 2 is its first content pack. It began as a recreation of Valve's Queue Trivia, which
shipped with The International 2017 Battle Pass and disappeared with that event model after 2022.

Success over the next year, as stated by the maintainer:

1. Players come back. Return rate and rounds per visit on `/ops` grow after the public
   soft launch, so the public loop proves sticky.
2. A second game's content pack ships once the Dota loop is proven. The product is a
   multi-game arcade, not a Dota-only quiz.

Reach, community recognition, and portfolio value were offered and not selected as goals.

## Positioning

The claim: the old drop-in queue loop, which no neighbouring project runs. One shared public
room, 15-second rounds, a global answer reveal, speed and streak scoring, and double points
when you are right while most of the crowd is wrong. Ten round formats rotate inside that one
room, and each one stays short enough to abandon the moment a match appears.

Since 27 November 2026 the lobby leads with Queue Daily (`/daily`): six rounds a day, the
same for everyone on the same date, with no clock. The player opens each clue and each clue
costs a point. The day ends with a spoiler-free share text, a day streak and today's figures.
The maintainer chose it as one more try before deciding whether to keep the project: four
weeks after the launch post, they judge it on next-day return (`/ops`).

## Operating Context

- The Dota client is open on the same machine. Its audio and the Accept prompt compete with
  the arcade for attention. Tabs go hidden and come back.
- Every browser shares one server-owned public room per game and content version. A new
  player always waits on a synchronized countdown and starts with the next full round.
- Players who are silent for 90 seconds in a party are tagged Away but keep seat and score;
  only Leave removes anyone (maintainer rule).
- Anonymous play works immediately with browser-local lifetime stats. Steam OpenID is
  optional and only verifies the SteamID; it adds cross-browser records.
- Content is patch-stamped and shown as such in the UI. The data
  pipeline reads OpenDota, Dotabase, and an audited decompiled client, then validates every
  question, asset, clue leak, and answer-slot balance before release.

## Capabilities and Constraints

Confirmed functionality:

- Endless, instantly interruptible public sessions with automatic round transitions; `/`
  lobby and `/play` session URLs with Back and Forward support.
- Ten round formats: Classic Trivia, Shopkeeper Rush, Spell Link, Fogged Vision, Echo Hunt,
  Soundcheck, Quote Hunt, Aghanim's Lab, Order Up, Flashback. A deterministic
  thirteen-slot cadence never repeats a family back to back.
- Visible speed scoring, hint penalties, hidden difficulty bonuses, streaks, and
  majority-wrong double points. Per-round crowd results after a server-enforced deadline.
- Progressive clues delivered at server-owned stages; the browser never receives the
  marked answer or the answer catalog before reveal.
- Reveal-phase question reports (incorrect, outdated, ambiguous, unclear), deduplicated per
  anonymous player, carried into the next round.
- Calibration lab at `/calibration` and an operations dashboard at `/ops`, both behind a
  Steam reviewer allowlist. Reviewed and quarantined states never silently change the live
  deck.
- Keyboard controls, responsive layouts from 320 px up, persistent mute and master volume
  (fresh profiles start at 70%), sound cues sourced from the Dota client, local lifetime
  stats, optional Steam profiles with self-service deletion, a plain-language privacy page.

Technical constraints:

- Next.js 16, React 19, TypeScript, CSS Modules, Postgres in production. One instance only
  until private rooms, presence, and rate limits use shared storage.

Terminology:

- "format" or "round identity": one of the ten named round types; never a separate queue.
- "content pack": one game's question catalog; "content version": one release of it.
- "public room": the single shared room per game and content version. "party room": a
  private room with its own clock.
- "crowd split": the per-round distribution of answers shown at reveal.
- "majority-wrong": double points for a correct answer when most of the room was wrong.
- "Away": a party member whose tab has been silent for 90 seconds; still seated and scored.
- "report", "calibration", "reviewed", "quarantined": the question-quality workflow.
- "reviewer": a Steam account on `ARCADE_REVIEWER_STEAM_IDS`. Today that is the maintainer.

Current state, not binding (the maintainer declined to make these product commitments on
20 October 2026):

- No ads, pricing, or payments exist. Monetization is undecided.
- The public arcade has one room with no mode, category, or difficulty queues. Difficulty is
  hidden question metadata.
- Public leaderboards are excluded until answer-replay protection exists (GitHub #5).
- "No UI shifts between phases" and the feedback-sound contract are engineering rules
  enforced by checks, not product commitments.

Undecided product facts:

- Which game the second content pack covers, and when.
- Whether phone-first play ever becomes a primary situation.
- Backup retention and recovery targets for the hosted database.

## Brand Commitments

- Name: Queue Arcade. Site title: "Queue Arcade — Dota side quests between matches".
  Social description: "One live Dota arcade for the seconds between Find Match and Accept."
- Unofficial fan project. Not affiliated with or endorsed by Valve. Dota 2 and its assets
  are trademarks of Valve Corporation. Attribution to OpenDota and Dotabase stays in the
  README and [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
- Steam sign-in uses Valve's OpenID provider and an inline Steam brand mark. Queue Arcade
  never receives a Steam password.
- Every audible UI cue is a real Dota client sound sourced through Dotabase; the runtime
  synthesizes no substitute tones.

## Product Principles

1. Leave at any second. A live round never asks for more than 15 seconds, the daily has no
   clock, and leaving costs nothing. Nothing in the product may make a player hesitate to
   press Accept.
2. One room, one clock. Everyone sees the same question, deadline, and reveal. The daily is
   one set for everyone each day. The server owns timing and answers; the browser only
   renders what the current phase or opened clue allows.
3. The crowd is the payoff. The per-round split and the majority-wrong bonus are the reason
   to answer, so every live format must end in a shared reveal. The daily ends with today's
   figures: how many scored each round and how the player compares.
4. Only audited, current game facts. Every prompt traces to the patch-stamped client or a
   dated source, and content that cannot be verified is cut rather than shipped. Remove any
   question whose clue names its answer instead of keeping it as a known exception.
5. Return visits before reach. Prove the daily's next-day return on `/ops` before adding
   packs or rankings.

## Accessibility & Inclusion

No formal standard is declared. Established needs and limits:

- Full keyboard play; persistent mute and master volume; three timed audio cuts per audio
  round so one missed clip does not end the round.
- Untested: physical iPhone, VoiceOver and other screen readers, and full native mobile
  gameplay. Treat screen-reader support as unverified.
