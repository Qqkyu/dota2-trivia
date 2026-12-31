# Party

A party at `/party` is a private room for friends. The host picks a party code and the round types, and shares a link. Friends join, rename themselves and chat in the wait lobby. The host starts a three-second countdown, and the party plays its own rounds with an in-game ranking. Leave removes a player, and the host role passes to the player who joined earliest. Parties live in server memory and end when the server restarts.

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
- **Create.** Run `$V click --player host --role button --name "Create party"` and `$V fill --player host --role textbox --name "Choose a party code" --value "VERIFY01"`. All ten buttons in the `Choose round types` group start pressed. Click one only to turn it off. Then run `$V click --player host --role button --name "Create" --exact`. The URL becomes `/play?room=VERIFY01`, `[data-testid=private-room-players]` appears, `[data-testid=private-room-code]` reads `VERIFY01`, and the host's entry in the player list has `data-host="true"` and the tag `Host` (upper case on screen only).
- **Join by link.** Run `$V open "/play?room=VERIFY01" --player guest` and `$V wait --player guest --css '[data-testid=private-room-players] li[data-self=true]'`. The guest's list `[data-testid=private-room-players]` has two entries: its own (`data-self="true"`, with the textbox `Your name` holding `Guest-<id>`) and the host (`data-host="true"`).
- **Join by code.** Run `$V open /party --player guest2`, `$V click --player guest2 --role button --name "Join party"`, `$V fill --player guest2 --role textbox --name "Party code" --value VERIFY01` and `$V click --player guest2 --role button --name "Join" --exact`. The URL becomes `/play?room=VERIFY01`, and the list has three entries. Run `$V click --player guest2 --role button --name "Leave"` before the start, so the other steps keep two players.
- **Rename.** Run `$V fill --player guest --role textbox --name "Your name" --value "Verifier"` and `$V press --player guest Enter`. The host's player list shows `Verifier` within a few seconds. Each client polls once a second.
- **Taken name.** Read the host's name from its list, then set the guest's name to the same value. The field goes back to the old name at once, and the status `[data-testid=private-room-name-error]` reads `That name is taken.` for about 2.5 s. The check ignores case.
- **Chat.** Run `$V fill --player guest --role textbox --name "Party chat" --value "gg wp"` and `$V click --player guest --role button --name "Send"`. Run `$V wait --player host --text "gg wp" --timeout 10000`. The host's log `Party messages` shows the guest's name and `gg wp` on one line.
- **Start.** Only the host has `Start`. The guest reads `Waiting for <host name> to start`. Run `$V click --player host --role button --name "Start" --exact`. Both players see `[data-testid=private-room-countdown]` count 3, 2, 1, then `main.phase` becomes `answering` on both with the same `roundId`.
- **Play.** Answer with both players as in the public room, for example `$V press --player host A` and `$V press --player guest B`. After the reveal, `[data-testid=crowd-summary]` reads `2 answered · <p>% got it right`. It ends with ` · most picked <letter> · <answer>` only when the most picked answer is wrong and has more votes than the right one. In a hero or item pick the label has no letter, and Order Up and Flashback order never show it. `[data-testid=private-room-ranking]` lists both players from the first round's answering phase, and shows their gold after the reveal. The gold arrives with the next poll, so read the ranking a second or two into the reveal. Right at the reveal it can still read `0`. `main` has `data-party="true"`.
- **Leave.** While playing, run `$V click --player host --role link --name "Queue Arcade home"`. The host is back in the lobby (`main.phase` `lobby`), and within about 2 s the guest's ranking has only the guest. In the wait lobby, the button is `Leave`. It takes the player to `/`, and the guest's entry then gets `data-host="true"`. The play dock has no host marker. Back after leaving through the home link returns to `/play?room=<CODE>` and joins the party again.
- **Proof.** Snapshot both players at each step: `$V aria --player host --out party/<step>-host.aria.txt` and the same for `guest`. Keep a screenshot of both screens after the start.

## Gotchas

- `[data-testid=private-room-wait]` renders before the party loads. Wait for `[data-testid=private-room-players]` instead.
- A code is free again only after its party ends. A party ends as soon as its last player leaves, or after 30 minutes with no activity. Pick a new code for each run.
- The host picks the code. The field takes 3 to 16 characters and turns them to upper case as you type.
- The guest ID is stored per tab. Use two `--player` names anyway, so each player also has its own cookies and local storage, like two people.
- The name a player commits is saved in the browser: a rename, leaving the `Your name` field even without a change, or the `Guest-<id>` name a host still has when it presses `Start`. That `--player` joins its next party under the saved name.
- A player whose tab goes silent for 90 s is tagged `Away` but keeps the seat. If the host goes Away, the host role moves to the first active player. Only `Leave`, the home link or the browser's Back (`$V back --player <name>`) removes a player. Back needs an earlier page in that player's Chrome: join through `/party` first, or `back` refuses. Back returns to `/party` with the `Create party` and `Join party` doors, and within about 2 s the player is gone from the other lists. A player who pressed Back in the wait lobby stays on `/party` when the host starts. A Back or `open` that loads a new page keeps the seat, and the player is tagged `Away` after 90 s. To test this, run `$V open /privacy --player host` and `$V wait --player guest --css '[data-testid=private-room-players] li[data-away=true]' --timeout 110000`. When the player opens the invite link again, the tag clears and the seat is the same, but the host role stays with the player who got it.
- A player who opens the invite link of a party that is already playing skips the wait lobby and lands in the current round. Use `wait --phase answering` for that player, not `[data-testid=private-room-players]`.
- Parties are in server memory. `cleanup` and any server restart end them.
- An invite link to a party that has ended opens the `Play with friends` screen with the alert `Party not found.` `Join party` with an unknown code stays on the join screen with the alert `No party with that code.`
- `Copy link` writes to the clipboard. On success the check icon `[data-testid=private-room-copied]` replaces the copy icon for about 1.6 s, so check that it exists right after the click. It has no text. If the clipboard refuses, the link `<run url>/play?room=<CODE>` shows in `[data-testid=private-room-error]`.
