# Lobby and settings

The lobby at `/` is the start screen. It leads with Queue Daily, offers the public room and a party, shows a live-room card with the current format and clock, and holds the account entry. The header on `/`, `/play` and `/party` has mute, volume and language controls. The header on `/daily`, `/profile`, `/privacy` and the `/ops` sign-in gate has only the home link and the language links. Each player's choices persist in that browser.

## Sub-features

- `lobby-entries` shows the three ways to play, with the daily first.
- `lobby-round-types` lists the ten round types.
- `lobby-live-card` shows how many people are playing, the current format and the round clock.
- `settings-mute` turns game sounds off and on, and the choice survives a reload.
- `settings-volume` sets the master volume in steps of 5, and the level survives a reload.
- `settings-language` switches between English and Russian, and the choice survives a reload.

## How to get to it (user POV)

- Open `/`.
- Choose `Queue Arcade home` in the header of `/play` or `/party`. On `/daily`, `/profile`, `/privacy` and the `/ops` sign-in gate the home link has the name `Queue Arcade Dota 2 trivia`. Use `--css '[data-testid=site-home]'` there.
- For mute and volume: the header on `/`, `/play` and `/party`. For language: the header on every app page except these. The reviewer's `/ops` dashboard has its own header without them, and a guest only reaches the `/ops` sign-in gate. The Question stats dashboard at `/calibration` has its own header with the links `Queue Arcade Calibration lab` and `Back to arcade`, and no language links. Its busy page has them. The 404 and error pages have no language links.

## Driving it with verify.mjs

Preconditions:

- `$V doctor` prints `"ok": true`.
- A fresh player name, for example `lobby1`.

- **Entries.** Run `$V open / --player lobby1`, `$V wait --player lobby1 --css 'main[data-account-ready=true]'` and `$V aria --player lobby1 --out lobby/lobby.aria.txt`. The snapshot has, in this order, the link `Play today's daily`, the button `Public room`, the link `Play with friends` and the link `Sign in with Steam`, then the list `Round types` with ten items. The list sits inside `[data-testid=round-mix]`, so count `[data-testid=round-mix] li`. The header has the `Language` navigation with links `EN` and `RU`, the button `Mute game sounds` (pressed while sound is on) and the slider `Game volume`.
- **Live card.** Run `$V state --player lobby1` and `$V eval --player lobby1 "document.querySelector('[data-testid=live-room]')?.innerText"`. The card reads `PUBLIC ROOM`, `ROOM OPEN` or `<n> PLAYING NOW`, the phase (`LIVE NOW · ANSWERING` or `LIVE NOW · SHOWING ANSWERS`), a format name such as `Order Up`, and `NEXT ROUND IN` with `00:SS`. `innerText` is upper case except the format name and the join line. The server sends the room state with the page, so the format and the clock show from the first paint.
- **Volume.** Focus the slider and step it down. Run `$V press --player lobby1 ArrowLeft --role slider --name "Game volume"`. `aria-valuetext` on `[data-testid=game-volume]` drops by 5, for example from `70 percent` to `65 percent`. The lowest level is `10 percent`. Only mute turns the sound off.
- **Mute.** Choose `Mute game sounds`. Run `$V click --player lobby1 --role button --name "Mute game sounds"`. The same button is now named `Enable game sounds` and is no longer pressed. `localStorage` key `queue-arcade:settings:v4` holds `"soundEnabled":false`.
- **Persistence.** Reload with `$V open / --player lobby1`. The button still reads `Enable game sounds`, and the slider keeps the new value.
- **Language.** Choose Russian in the `Language` navigation. Run `$V click --player lobby1 --css '[data-testid=language-ru]'`, then `$V state --player lobby1`. The page reloads with the Russian heading on two lines. `state` lists it as `Квесты по Dotaмежду матчами`, and `innerText` is upper case. Match `Квесты по Dota` without case. `$V eval --player lobby1 "document.cookie"` contains `queue_arcade_lang=ru`. Switch back with `--css '[data-testid=language-en]'`.
- **Proof.** Run `$V shot --player lobby1 --out lobby/after-settings.png` and keep the two snapshots.

## Gotchas

- Moving the volume slider turns sound back on. Mute after the volume step, or the mute is lost.
- The settings are saved only after the page sets `data-client-ready="true"` on `<main>`. Clicking earlier can be lost on reload. `open` waits for it.
- Chrome is muted for every run, so mute and volume are proven by the control state and the reload, not by sound. Real output is covered by `pnpm check:sounds`.
- A player started with `--lang ru` sends Russian `Accept-Language`, so its names are in Russian. Use an English player for recipes in this map.
- `Sign in with Steam` stays an empty placeholder until the account loads. Wait for `main[data-account-ready=true]` before a snapshot of the entries.
- The language links are named `EN` and `RU` in both languages. Their `data-testid` values `language-en` and `language-ru` work too.
