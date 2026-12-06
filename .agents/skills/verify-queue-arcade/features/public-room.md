# Public room

The public room is one shared, endless room at `/play`. Every player gets the same round from the server: 15 seconds to answer, then a 7 second reveal with the correct answer, the player's result and the crowd split. Then the next round starts by itself. On a reveal, a player can report the question.

## Sub-features

- `room-join` enters the room from the lobby or a direct `/play` link and reaches a live round.
- `room-answer` picks an answer by click or key and locks it.
- `room-reveal` shows the correct answer, the player's result and gold, and the crowd split.
- `room-advance` moves to the next round without input.
- `room-report` sends a question report from the reveal, and offers it again in the next round if it was left open.
- `room-leave` returns to the lobby through the home link.
- `room-recover` recovers from a stalled request and from a frozen tab without input.

## How to get to it (user POV)

- Choose `Public room` in the lobby at `/`.
- Open `/play` directly. The room starts at once.
- After Queue Daily, choose `Play the public room`.

## Driving it with verify.mjs

Preconditions:

- `$V doctor` prints `"ok": true`.
- A fresh player name, for example `room1`.

- **Join from the lobby.** Open the lobby and choose `Public room`. Run `$V open / --player room1` and `$V click --player room1 --role button --name "Public room"`. `state` shows `main.phase` as `waiting`: a new player always waits for the next round, even when the current round has just started. While waiting, the heading reads `Waiting for the next round`. If the next round starts in less than 3 s, the lobby stays on screen instead, and the button reads `Joining…` and is disabled until the next round.
- **Reach a live round.** Run `$V wait --player room1 --phase answering --timeout 30000`. `state` shows a `roundId` and a `timer` above `0`. The timer has the accessible name `<n> seconds remaining`.
- **Look before acting.** Run `$V aria --player room1 --css '[data-testid=public-room]' --out room/answering.aria.txt` and `$V shot --player room1 --out room/answering.png`. The snapshot has the `Answer choices` group. It holds the four cards or the format's own board (see Gotchas).
- **Answer.** In a four-choice round, pick the first card. Run `$V click --player room1 --css '[data-testid=arcade-answer]' --nth 0`, or press a key with `$V press --player room1 A`. The status `[data-testid=round-feedback]` reads `Answer locked`, the chosen card has `aria-pressed="true"` and the text `Your answer`, and all cards are disabled.
- **Reveal.** Run `$V wait --player room1 --phase reveal --timeout 20000`. The reveal panel `[data-testid=reveal-panel]` shows `Correct`, `Incorrect` or `Time expired` (no answer), and `[data-testid=round-result-summary]` shows the gold. One answer card `[data-testid=arcade-answer]` has `data-correct="true"`. The crowd split rows and the feedback line carry `data-correct` too, so scope the selector to the cards.
- **Crowd split counts the vote.** Run `$V aria --player room1 --role region --name "Your session" --out room/reveal-rail.aria.txt`. A row named `<answer>: <p>%, ..., your pick` exists, and `[data-testid=crowd-split]` has `data-total` of at least `1`.
- **Second view.** With a second player in the same round, the crowd split counts both picks. Run `$V open /play --player room2` right after the first player joins, then `wait --phase answering` on both, and check that both `state` outputs show the same `roundId`. A player who loads `/play` mid-round waits for the next round, so if the IDs differ, `wait --new-round` on both. Answer with both, and compare `data-total` on both screens after the reveal.
- **Report a question.** During the reveal, choose `Report question`, then a reason. Run `$V click --player room1 --role button --name "Report question"` and `$V click --player room1 --role button --name "Unclear"`. `[data-testid=report-confirmation]` reads `Report sent · Unclear`, and the button reads `Reported · Unclear`. The confirmation goes away after 5 s, so read it right after the reason click.
- **Advance.** Run `$V wait --player room1 --new-round --timeout 30000`. A new round starts without input, and `state` shows another `roundId` with the timer near `15`.
- **Leave.** Choose the brand link. Run `$V click --player room1 --role link --name "Queue Arcade home"`. `state` shows `main.phase` `lobby` and the URL `/`.
- **Recovery.** Run `APP_URL=<run url> pnpm -s check:resume`. It stalls the first round poll of a reveal, then freezes the tab across a deadline for the seconds left on the round plus 8 (at least 9 s). It exits 0 on a pass and prints JSON that ends with `recoveredWithoutInput: true`. The pass rules are in `scripts/room-resume-smoke.mjs`.
- **Store.** Read `<dataDir>/votes.json` (`doctor` prints `dataDir`), and do not edit it. Under `questions`, the reported question has `counts` with one vote per player, `total`, and `reports` with `unclear: 1`.
- **Proof.** Keep the answering and reveal snapshots and screenshots, the `state` output with both round IDs, and the `check:resume` JSON.

## Gotchas

- The first `/play` load may show `Waiting for the next round` for up to about 22 s, while the current round and its reveal finish. Wait for `answering`. Do not reload.
- Formats with their own board have no `[data-testid=arcade-answer]` cards. Shopkeeper rounds that ask for an item have the search box `Search shop items` and item buttons named `<item>, <gold> gold`. Recipe rounds (`Build <item>.`) use the same shop: each item click fills one slot (named `Remove <item>` once filled), and `Build` locks the pick and turns into `Locked`. Other Shopkeeper rounds, such as the shared component of two recipes, use the four cards. Hero rounds have `Filter heroes` and hero-name buttons. Order Up has the group `Cards to order`, and the fourth card locks. Flashback order has the groups `Your order` and `Events to order` and the button `Undo last card`, and the fourth card locks. Keys `1` to `4` toggle a card, so press each key once. Flashback year has the slider `Year` and the button `Lock`. Read `main.questionKind` in `state`, or the format with `$V eval "document.querySelector('[data-testid=public-room]')?.dataset.roundGame"` (`state` prints only the attributes of `<main>`). Then either drive that board or wait for the next round.
- `First Blood` and streak names such as `Killing Spree` are not in the reveal panel. They show in `[data-testid=kill-streak-banner]` inside an `aria-hidden` box, so ARIA snapshots do not list it. Read its `data-callout`. First Blood is the player's own first right answer of the session. Other players' answers do not matter.
- Soundcheck and Echo Hunt play audio. Chrome is muted, so sound is not proof. Read `data-audio-state` and `data-play-count` on `[data-testid=soundcheck-player]` or `[data-testid=echo-player]`.
- A reveal lasts only 7 s. Take the snapshot first, then report. A report opened late carries over as `Report previous question` in the next round.
- The guest player ID lives in `sessionStorage` per tab. Two players need two `--player` names, not two pages in one Chrome.
- `/play` has no Leave button. The way out is the `Queue Arcade home` link.
- `wait --new-round` waits for a round other than the one on screen when the command starts. If the next round has already begun, it waits for the one after, up to 22 s. Use a 30 s timeout.
- `check:resume` drives its own Chrome against `APP_URL`. Point it at the run's URL, not port 3000.
