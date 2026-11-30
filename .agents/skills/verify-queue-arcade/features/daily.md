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
- **Clue.** Choose the clue button. Run `$V click --player daily1 --role button --name "Open clue 1 (−1 point)"`. The worth reads `Worth 2 points`. In the first round, the fogged portrait gets clearer.
- **Answer.** Choice rounds have buttons `[data-testid=daily-choice]` named `A …` to `D …`. Run `$V click --player daily1 --css '[data-testid=daily-choice]' --nth 0`. Sound rounds first need `Play sound`. The estimate round has the slider `Your estimate` and the button `Lock`. Hero, shop and Flashback rounds use the same boards as the public room.
- **Reveal.** `[data-testid=daily-verdict]` reads `+<n> points` or `No points this round`. One choice has `data-state="correct"`. Choose `Next round`. Run `$V click --player daily1 --role button --name "Next round"`. The label moves to `Round 2 of 6`.
- **Finish.** Repeat the answer and reveal steps for all six rounds. On the last reveal the button is `See results`. Then `[data-testid=daily][data-state=finished]` exists, the heading is `Daily done`, `[data-testid=daily-total]` reads `<t> of 18 points`, and `[data-testid=daily-streak]` starts with `1`.
- **Share text.** Run `$V eval --player daily1 "document.querySelector('[data-testid=daily-share-text]').innerText"`. It has three lines: `Queue Daily #<n> <t>/18`, six colored squares, and `<run url>/daily`.
- **Server counted it.** Run `curl -s '<run url>/api/daily/summary?day=<n>&total=<t>'`. The JSON shows at least 1 player.
- **Reload and lobby.** Run `$V open /daily --player daily1`. The finished screen and the same share text come back. Then `$V open / --player daily1`. The first entry reads `Today's daily: <t> of 18`.
- **Proof.** Run `$V shot --player daily1 --out daily/finished.png --full` and `$V aria --player daily1 --out daily/finished.aria.txt`. Keep the `curl` output.

## Gotchas

- The daily has no start button. Round 1 loads as soon as the page opens.
- The daily day is the server's UTC day. Its number `#<n>` in the share text is the day number, and a player can finish each day once. Use a fresh player to replay.
- Quote Hunt has two clues. After both are open, there is no clue button.
- The clue button name has a real minus sign (`−`, U+2212), not a hyphen.
- `Copy result` writes to the clipboard, which headless Chrome may refuse. Read `[data-testid=daily-share-text]` instead.
- `pnpm check` already plays all six rounds in `check-daily`. Here, vary the path: open no clue, open every clue, use a phone size, or reload in the middle of a round.
