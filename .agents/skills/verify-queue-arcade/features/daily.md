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
- **Answer.** The six slots always come in this order. Each has its own board, as seen on 2026-11-30:
  1. Fogged Vision: a hero grid. Run `$V click --player daily1 --role button --name "Axe"`.
  2. Soundcheck: `Play sound`, then the shop board with buttons named `<item>, <gold> gold`. Run `$V click --player daily1 --role button --name "Play sound"`, then `$V click --player daily1 --role button --name "Magic Wand, 460 gold"`.
  3. Echo Hunt: `Play sound`, then the hero grid. The searchbox `Filter heroes` narrows the grid. Click the hero by name.
  4. Quote Hunt: the quote, two clues and the hero grid.
  5. Flashback: buttons `[data-testid=daily-choice]` named `A <answer>` to `D <answer>`. Run `$V click --player daily1 --role button --name "B 7.23"` with the real answer text.
  6. Estimate: the slider `Your estimate` (0 to 7000, step 25) and `Lock`. Run `$V press --player daily1 Home --role slider --name "Your estimate"`, then `ArrowRight` once per 25, then `$V click --player daily1 --role button --name "Lock"`.
- **Reveal.** `[data-testid=daily-verdict]` reads a colored square and `+<n> points`, or `⬛` and `No points this round`. In a choice round, the right button has `data-state="correct"`. Choose `Next round`. Run `$V click --player daily1 --role button --name "Next round"`. The label moves to `Round 2 of 6`.
- **Finish.** Repeat the answer and reveal steps for all six rounds. On the last reveal the button is `See results`. Then `[data-testid=daily][data-state=finished]` exists, the heading is `Daily done`, `[data-testid=daily-total]` reads `<t> of 18 points`, and `[data-testid=daily-streak]` starts with `1`.
- **Share text.** Run `$V eval --player daily1 "document.querySelector('[data-testid=daily-share-text]').innerText"`. It has three lines: `Queue Daily #<n> <t>/18`, six colored squares, and `<run url>/daily`.
- **Server counted it.** Run `curl -s '<run url>/api/daily/summary?day=<n>&total=<t>'`. The JSON has `summary.players` of at least 1, `averageTotal` and one `slots` entry per round.
- **Reload and lobby.** Run `$V open /daily --player daily1`. The finished screen and the same share text come back. Then `$V open / --player daily1`. The first entry `[data-testid=daily-start]` reads `Today's daily: <t> of 18` (upper case on screen) instead of `Play today's daily`.
- **Proof.** Run `$V shot --player daily1 --out daily/finished.png --full` and `$V aria --player daily1 --out daily/finished.aria.txt`. Keep the `curl` output.

## Gotchas

- The daily has no start button. Round 1 loads as soon as the page opens.
- The hero filter does not remove other heroes from the accessibility tree. Click the hero by its exact name.
- The estimate slider moves only by keyboard here. Each `press` takes about a second, so start from `Home` or `End`, whichever is closer.
- After a finish, the lobby link is no longer named `Play today's daily`. Use `--css '[data-testid=daily-start]'`.
- The daily day is the server's UTC day. Its number `#<n>` in the share text is the day number, and a player can finish each day once. Use a fresh player to replay.
- Quote Hunt has two clues. After both are open, there is no clue button.
- The clue button name has a real minus sign (`−`, U+2212), not a hyphen.
- `Copy result` writes to the clipboard, which headless Chrome may refuse. Read `[data-testid=daily-share-text]` instead.
- `pnpm check` already plays all six rounds in `check-daily`. Here, vary the path: open no clue, open every clue, use a phone size, or reload in the middle of a round.
