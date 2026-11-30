# Party

A party at `/party` is a private room for friends. The host picks a party code and the round types, and shares a link. Friends join, rename themselves and chat in the wait lobby. The host starts a three-second countdown, and the party plays its own rounds with an in-game ranking. Leave removes a player, and the host role passes to the next player. Parties live in server memory and end when the server restarts.

## Sub-features

- `party-create` creates a party with a chosen code and round types.
- `party-join` joins by the invite link or by typing the code.
- `party-rename` changes a player's name. Names are unique in a party.
- `party-chat` sends a message that the other players see.
- `party-start` starts the countdown and the first round for everyone.
- `party-play` plays a round with the ranking and the party's crowd summary.
- `party-leave` leaves, and passes the host role.

## How to get to it (user POV)

- Choose `Play with friends` in the lobby, then `Create party` or `Join party`.
- Open an invite link `/play?room=<CODE>`.
- Open `/party` directly.

## Driving it with verify.mjs

Preconditions:

- `$V doctor` prints `"ok": true`.
- Two fresh player names: `host` and `guest`.
- A party code that no live party uses, for example `VERIFY` plus two digits.

- **Open party setup.** Run `$V open / --player host` and `$V click --player host --role link --name "Play with friends"`. The heading `Play with friends` and the buttons `Create party` and `Join party` appear.
- **Create.** Run `$V click --player host --role button --name "Create party"` and `$V fill --player host --role textbox --name "Choose a party code" --value "VERIFY01"`. In the `Choose round types` group, choose at least one type, for example `$V click --player host --role button --name "Classic Trivia"`. Then run `$V click --player host --role button --name "Create" --exact`. `[data-testid=private-room-wait]` appears, and `[data-testid=private-room-code]` reads `VERIFY01`.
- **Join by link.** Run `$V open "/play?room=VERIFY01" --player guest`. The guest reaches the same wait lobby. Both players' `Party players` lists show two entries.
- **Rename.** Run `$V fill --player guest --role textbox --name "Your name" --value "Verifier"` and `$V press --player guest Enter`. The host's player list shows `Verifier` within one poll (5 s).
- **Taken name.** Read the host's name from its list, then set the guest's name to the same value. The field shows `That name is taken.` and returns to the old name.
- **Chat.** Run `$V fill --player guest --role textbox --name "Party chat" --value "gg wp"` and `$V click --player guest --role button --name "Send"`. Run `$V wait --player host --text "gg wp" --timeout 10000`. The host's `Party messages` log shows the line under the guest's name.
- **Start.** Run `$V click --player host --role button --name "Start"`. Both players see `[data-testid=private-room-countdown]` count 3, 2, 1, then `main.phase` becomes `answering` on both with the same `roundId`.
- **Play.** Answer with both players as in the public room. After the reveal, `[data-testid=crowd-summary]` reads `2 answered · <p>% got it right`, and `[data-testid=private-room-ranking]` lists both players.
- **Leave and host pass.** Run `$V click --player host --role link --name "Queue Arcade home"` while playing, or `--role button --name "Leave"` in the wait lobby. The guest's list marks the guest as host.
- **Proof.** Snapshot both players at each step: `$V aria --player host --out party/<step>-host.aria.txt` and the same for `guest`. Keep a screenshot of both screens after the start.

## Gotchas

- The `Create` button name is a prefix of `Create party`. Use `--exact`.
- A code is free again only after its party ends. Pick a new code for each run.
- The host picks the code. The field takes 3 to 16 characters and shows them in upper case.
- Two players in one Chrome share nothing but cookies; the guest ID is per tab. Still use two `--player` names so each has its own storage, like two people.
- A player whose tab goes silent for 90 s is tagged `Away` but keeps the seat. Only Leave removes a player.
- Parties are in server memory. `cleanup` and any server restart end them.
- `Copy link` writes to the clipboard, which headless Chrome may refuse. The link is `<run url>/play?room=<CODE>`.
