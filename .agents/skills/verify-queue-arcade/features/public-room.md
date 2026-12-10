# Public room

The public room is one shared, endless room at `/play`. Every player gets the same round from the server: 15 seconds to answer, then a reveal of about 6 seconds with the correct answer, the player's result and the crowd split. Then the next round starts by itself. On a reveal, a player can report the question. Gold from right answers buys items in the session rail.

## Sub-features

- `room-join` enters the room from the lobby or a direct `/play` link and reaches a live round.
- `room-answer` picks an answer by click or key and locks it.
- `room-reveal` shows the correct answer, the player's result and gold, and the crowd split.
- `room-advance` moves to the next round without input.
- `room-shop` spends gold on Aegis or Double Damage in the session rail.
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
- **Reach a live round.** Run `$V wait --player room1 --phase answering --timeout 30000`. `state` shows a `roundId` and a `timer` above `0`. The timer has the accessible name `<n> seconds remaining` (`1 second remaining` at one), and `<n> seconds until the next round` during the reveal.
- **Look before acting.** Run `$V aria --player room1 --css '[data-testid=public-room]' --out room/answering.aria.txt` and `$V shot --player room1 --out room/answering.png`. The snapshot has the `Answer choices` group. It holds the four cards or the format's own board (see Gotchas).
- **Answer.** In a four-choice round, pick the first card. Run `$V click --player room1 --css '[data-testid=arcade-answer]' --nth 0`, or press a key with `$V press --player room1 A`. The status `[data-testid=round-feedback]` reads `Answer locked`, the chosen card has `aria-pressed="true"` and the text `Your answer`, and all cards are disabled.
- **Reveal.** Run `$V wait --player room1 --phase reveal --timeout 20000`. Its `state` output has the round's `roundId`: note it for the store step. The reveal panel `[data-testid=reveal-panel]` shows `Correct`, `Incorrect` or `Time expired` (no answer). The status line above the board, `[data-testid=round-result-summary]`, reads `<result> · +<n> gold`, for example `Incorrect · +0 gold`. In a four-choice round, one answer card `[data-testid=arcade-answer]` has `data-correct="true"`. The crowd split rows and the feedback line carry `data-correct` too, so scope the selector to the cards.
- **Crowd split counts the vote.** Run `$V aria --player room1 --role region --name "Your session" --out room/reveal-rail.aria.txt`. A row named `<answer>: <p>%, ..., your pick` exists, and `[data-testid=crowd-split]` has `data-total` of at least `1`.
- **Second view.** With a second player in the same round, the crowd split counts both picks. Run `$V open /play --player room2` right after the first player joins, then `wait --phase answering` on both, and check that both `state` outputs show the same `roundId`. A player who loads `/play` mid-round waits for the next round, so if the IDs differ, `wait --new-round` on both. Answer with both, and compare `data-total` on both screens after the reveal.
- **Gold shop.** The `Your session` region has the `Gold` and `Streak` counters and the group `Shop` with two buttons: `Aegis. Keeps your streak after one wrong answer.` (300 gold) and `Double Damage. Bet 200 gold. A right answer next round pays 400.` (200 gold). Both stay disabled until the player has enough gold. One right answer earns 125 to 200 gold by speed, doubled with `2× beat the crowd`. To be sure one player gets it right, answer a four-choice round at once with four players in the same round, on `A` to `D`. The winner then has about 300 gold or more. Then run `$V click --player <winner> --css '[data-testid=shop-aegis]'`. The gold drops by the price, and the button has `data-state="active"`, reads `Active` and is disabled while the item waits. At a reveal where it was used, it reads `Saved` (Aegis) or `+400` / `−200` (Double Damage), with `data-state="outcome"`.
- **Report a question.** During the reveal, choose `Report question`, then a reason. Run `$V click --player room1 --role button --name "Report question"` and `$V click --player room1 --role button --name "Unclear"`. `[data-testid=report-confirmation]` reads `Report sent · Unclear`, and the button reads `Reported · Unclear`. The confirmation goes away after 5 s, so read it right after the reason click.
- **Advance.** Run `$V wait --player room1 --new-round --timeout 30000`. A new round starts without input, and `state` shows another `roundId` with the timer near `15`.
- **Leave.** Choose the brand link. Run `$V click --player room1 --role link --name "Queue Arcade home"`. `state` shows `main.phase` `lobby` and the URL `/`.
- **Recovery.** Run `env $($V env) pnpm -s check:resume`. It stalls the first round poll of a reveal, then freezes the tab until the server has started a new round (up to 35 s). It exits 0 on a pass and prints JSON that ends with `recoveredWithoutInput: true`. The pass rules are in `scripts/room-resume-smoke.mjs`.
- **Store.** Read the run's database with `$V sql`, which refuses writes. With `<R>` set to the `roundId` noted at the reveal, run `$V sql "select r.question_id, r.count_0+r.count_1+r.count_2+r.count_3 as counted, (select count(*)::int from queue_arcade_round_votes v where v.round_id = r.round_id) as votes, s.total, s.report_unclear from queue_arcade_rounds r join queue_arcade_question_stats s using (game_id, question_id) where r.round_id = '<R>'"`. With two players, `counted` and `votes` are `2`, and `report_unclear` is `1`. `total` counts the votes on that question in every round that served it, so it equals `votes` only while one round of it has votes.
- **Proof.** Keep the answering and reveal snapshots and screenshots, the `state` output with both round IDs, the `sql` output and the `check:resume` JSON.

## Gotchas

- The first `/play` load may show `Waiting for the next round` for up to about 22 s, while the current round and its reveal finish. Wait for `answering`. Do not reload.
- Formats with their own board have no `[data-testid=arcade-answer]` cards. Shopkeeper rounds that ask for an item, and Soundcheck rounds that play one item sound, have the search box `Search shop items` and item buttons named `<item>, <gold> gold`. Recipe rounds (`Build <item>.`) use the same shop: each item click fills one slot (named `Remove <item>` once filled), and `Build` locks the pick and turns into `Locked`. Other Shopkeeper rounds, such as the shared component of two recipes, use the four cards. Hero rounds have `Filter heroes` and hero-name buttons. Order Up has the groups `Cards to order` and `Your order` and the button `Undo last card`, and the fourth card locks. Flashback order has the groups `Your order` and `Events to order` and the same undo button, and the fourth card locks. In both, keys `1` to `4` toggle a card, so press each key once. Flashback year has the slider `Year` and the button `Lock`. Read `main.questionKind` in `state`, or the format with `$V eval "document.querySelector('[data-testid=public-room]')?.dataset.roundGame"` (`state` prints only the attributes of `<main>`). Then either drive that board or wait for the next round.
- `First Blood` and streak names such as `Killing Spree` are not in the reveal panel. They show in `[data-testid=kill-streak-banner]` inside an `aria-hidden` box, so ARIA snapshots do not list it. Read its `data-callout`. First Blood is the player's own first right answer of the session. Other players' answers do not matter.
- Soundcheck and Echo Hunt play audio. Chrome is muted, so sound is not proof. Read `data-audio-state` and `data-play-count` on `[data-testid=soundcheck-player]` or `[data-testid=echo-player]`.
- The answering phase holds at timer `00` for about 1 s, and the reveal then shows for about 6 s. Take the snapshot first, then report. A report menu still open when the round changes carries over as `Report previous question` in the next round, with focus on its first reason. While a button has focus, the answer keys do nothing.
- The guest player ID lives in `sessionStorage` per tab. Two players need two `--player` names, not two pages in one Chrome.
- `/play` has no Leave button. The way out is the `Queue Arcade home` link.
- `wait --new-round` waits for a round other than the one on screen when the command starts. If the next round has already begun, it waits for the one after, up to 22 s. Use a 30 s timeout.
- `check:resume` drives its own Chrome against `APP_URL`. Without it, the script uses port 3000. `env $($V env)` sets it to the run's URL. It aborts requests on purpose, so `$V errors` can list a `round-image.proxy` line with `ResponseAborted` afterwards. That line is not an app error.
- A round with no answers has no row in `queue_arcade_rounds`. Note the `roundId` during the reveal: by the time a later command runs, the next round may have started.
