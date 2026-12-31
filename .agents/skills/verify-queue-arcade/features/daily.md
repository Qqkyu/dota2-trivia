# Queue Daily

Queue Daily at `/daily` is six rounds a day with no clock: fogged hero, Soundcheck, Echo Hunt, Quote Hunt, Flashback and an estimate. A round is worth up to 3 points, and each clue the player opens costs 1. After the sixth round the page shows the total out of 18, a share text, a day streak and a grid of results. A reload keeps the finished day.

## Sub-features

- `daily-entry` opens the daily from the lobby, first among the entries.
- `daily-round` shows one round with its worth, and accepts an answer.
- `daily-clue` opens a clue and lowers the worth by 1.
- `daily-reveal` shows the points for the round and leads to the next one.
- `daily-finish` shows the total, the share text, the streak and the result grid.
- `daily-persist` keeps the finished day after a reload and shows the total in the lobby.

## How to get to it (user POV)

- Choose `Play today's daily` in the lobby.
- Open `/daily` directly.

## Driving it with verify.mjs

Preconditions:

- `$V doctor` prints `"ok": true`.
- A fresh player name, for example `daily1`. A player that already finished today shows the finished screen.

- **Entry.** Run `$V open / --player daily1` and `$V click --player daily1 --role link --name "Play today's daily"`. `state` shows the URL `/daily`. `$V wait --player daily1 --css '[data-testid=daily][data-state=answering]'` passes.
- **Round and worth.** Run `$V eval --player daily1 "document.querySelector('[data-testid=daily-round-label]').innerText + ' / ' + document.querySelector('[data-testid=daily-worth]').innerText"`. It reads `Round 1 of 6 · <game> / Worth 3 points`.
- **Clue.** Choose the clue button. Run `$V click --player daily1 --role button --name "Open clue"`. The name is `Open clue <n> (−1 point)`, and `<n>` starts at 2 when the round opens with its first clue shown. The worth drops by 1, for example to `Worth 2 points`. In the first round, the fogged portrait gets clearer.
- **Answer.** The six slots always come in this order. The board inside a slot can change from day to day, and two runs on the same day can show different boards, so read the snapshot first:
  1. Fogged Vision: a hero grid. Run `$V click --player daily1 --role button --name "Axe"`.
  2. Soundcheck: `Play this clip`, then the shop board with buttons named `<item>, <gold> gold`, or the `A <answer>` to `D <answer>` choice board for ability sounds and some item sounds. Run `$V click --player daily1 --role button --name "Play this clip"`, then `$V click --player daily1 --role button --name "Magic Wand"`. Without `--exact` the name also matches the price that follows it. The shop opens on `Upgrades`. Other items, such as `Blink Dagger`, have no button until you choose `Basics` or type the name in the textbox `Search shop items`. `Enter` in that field answers when only one item matches.
  3. Echo Hunt: `Play this clip`, then the hero grid. The searchbox `Filter heroes` narrows the grid. Click the hero by name.
  4. Quote Hunt: the quote and the hero grid. Each opened clue adds one hint to `[data-testid=daily-hints]`, up to two.
  5. Flashback: one of three boards. Choice rounds have buttons `[data-testid=daily-choice]` named `A <answer>` to `D <answer>`. Run `$V click --player daily1 --role button --name "B <answer>"` with the answer text from the snapshot. Year rounds have the slider `Year` and `Lock`. Order rounds have the groups `Your order` and `Events to order`. They have no `Lock`: the fourth card sends the answer.
  6. Estimate: the slider `Your estimate` and `Lock`. The range depends on the question: item price 0 to 7000 in steps of 25, hero move speed 270 to 340 in steps of 5, attack range 100 to 700 in steps of 25. The slider starts in the middle. `PageDown` and `PageUp` move it by a tenth of the range, rounded to a step (attack range 400 goes to 350), and the arrow keys by one step. Read the value with `eval "document.querySelector('input[type=range]').value"`, then run `$V click --player daily1 --role button --name "Lock"`.
- **Reveal.** Run `$V wait --player daily1 --css '[data-testid=daily][data-state=reveal]'`. `[data-testid=daily-verdict]` reads a colored square and `+<n> points` (`+1 point` for one), or `⬛` and `No points this round`. Flashback year and Estimate also give 1 or 2 points for a near miss, and an estimate on the slider step nearest the answer always gets 3, for example `🟨` and `+2 points` (on two lines in `innerText`) with `[data-testid=daily-estimate-answer]` reading `Answer: <value>`, such as `Answer: <n> move speed`. In a choice round, the right button has `data-state="correct"`. Choose `Next round`. Run `$V click --player daily1 --role button --name "Next round"`. The label moves to `Round 2 of 6`.
- **Finish.** Repeat the answer and reveal steps for all six rounds. On the last reveal the button is `See results`. Then `[data-testid=daily][data-state=finished]` exists, the heading is `Daily done`, `[data-testid=daily-total]` reads `<t> of 18 points`, and `[data-testid=daily-streak]` starts with `1`. The link `Play the public room` and the countdown to the next daily `[data-testid=daily-next]` are there too. The crowd line `[data-testid=daily-crowd]` has `data-summary="pending"` and reads `Counting today's players…` until the server has saved the finish. Run `$V wait --player daily1 --css '[data-testid=daily-crowd][data-summary=ready]'`. On a new run it then reads `Nobody else has finished today yet.`, and after other finishes `Better than <x>% of today's players.` `failed` reads `Could not load today's crowd results.`
- **Share text.** Run `$V eval --player daily1 "document.querySelector('[data-testid=daily-share-text]').innerText"`. It has three lines: `Queue Daily #<n> <t>/18`, six colored squares, and `<run url>/daily`.
- **Server counted it.** After the crowd line is `ready`, run `curl -s '<run url>/api/daily/summary?day=<n>&total=<t>'`. The JSON has `summary.players` of at least 1, `summary.averageTotal`, `summary.beatShare` and one `summary.slots` entry per round.
- **Reload and lobby.** Run `$V open /daily --player daily1`. The finished screen, the same share text and a `ready` crowd line come back. Then `$V open / --player daily1`. The first entry `[data-testid=daily-start]` reads `Today's daily: <t> of 18` (upper case on screen) instead of `Play today's daily`.
- **Proof.** Run `$V shot --player daily1 --out daily/finished.png --full` and `$V aria --player daily1 --out daily/finished.aria.txt`. Keep the `curl` output.

## Gotchas

- The daily has no start button. Round 1 loads as soon as the page opens.
- The hero filter does not remove other heroes from the accessibility tree. Click the hero by its exact name.
- To set the estimate in one command, run `$V fill --player daily1 --role slider --name "Your estimate" --value <n>`. The value must be on a slider step, or `fill` fails. To test the keyboard, move with `PageDown` or `PageUp` first, then with the arrow keys.
- After a finish, the lobby link is no longer named `Play today's daily`. Use `--css '[data-testid=daily-start]'`.
- At local midnight an open `/daily` moves to the new day's round 1 by itself, even from the finished screen, and an answer clicked on the old day is not sent. Do not drive the daily across midnight.
- The daily number `#<n>` comes from the browser's local date (day 1 is 2026-11-27). The run's Chrome uses the Mac's time zone, so `#<n>` can differ from the UTC date near midnight. The server accepts any day that is open somewhere from UTC-12 to UTC+14.
- A reload while a round is being answered keeps its opened clues and the lower worth. A reload during a reveal skips that reveal and opens the next round. After the sixth round it opens the finished screen. Reload only while a round is being answered.
- The finish is stored in the browser's `localStorage`, so each player can finish a day once. The server counts every finish it gets. Use a fresh player to replay.
- The first four slots each have two clues. After both are open, the worth is 1 and there is no clue button.
- While the sound plays, `Play this clip` is named `Playing…`. A second click on `Play this clip` then finds nothing, so answer instead of replaying.
- `Play this clip` plays even after `Mute game sounds` in the lobby. Chrome is muted, so read `data-playing="true"` on `[data-testid=daily-play-sound]` right after the click.
- The clue button name has a real minus sign (`−`, U+2212), not a hyphen.
- `Copy result` writes to the clipboard, which headless Chrome may refuse. Read `[data-testid=daily-share-text]` instead.
- `pnpm check` already plays all six rounds in `check-daily`. Here, vary the path: open no clue, open every clue, use a phone size, or reload in the middle of a round.
