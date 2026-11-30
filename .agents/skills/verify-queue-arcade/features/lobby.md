# Lobby and settings

The lobby at `/` is the start screen. It leads with Queue Daily, offers the public room and a party, shows a live-room card with the current format and clock, and holds the account entry. The header on every game screen has mute, volume and language controls. Each player's choices persist in that browser.

## Sub-features

- `lobby-entries` shows the three ways to play, with the daily first.
- `lobby-live-card` shows how many people are playing, the current format and the round clock.
- `settings-mute` turns game sounds off and on, and the choice survives a reload.
- `settings-volume` sets the master volume in steps of 5, and the level survives a reload.
- `settings-language` switches between English and Russian, and the choice survives a reload.

## How to get to it (user POV)

- Open `/`.
- Choose `Queue Arcade home` in the header of any game screen.
- For the controls: the header on `/`, `/play` and `/party`.

## Driving it with verify.mjs

Preconditions:

- `$V doctor` prints `"ok": true`.
- A fresh player name, for example `lobby1`.

- **Entries.** Run `$V open / --player lobby1` and `$V aria --player lobby1 --out lobby/lobby.aria.txt`. The snapshot has, in this order, the link `Play today's daily`, the button `Public room`, the link `Play with friends` and the link `Sign in with Steam`. The header has the `Language` navigation with links `EN` and `RU`, the button `Mute game sounds` (pressed while sound is on) and the slider `Game volume`.
- **Live card.** Run `$V state --player lobby1` and `$V eval --player lobby1 "document.querySelector('[data-testid=live-room]')?.innerText"`. The card reads `PUBLIC ROOM`, `ROOM OPEN` or `<n> PLAYING NOW`, the phase (`LIVE NOW · ANSWERING` or `LIVE NOW · SHOWING ANSWERS`), a format name and `NEXT ROUND IN 00:SS`. The text is upper case on screen.
- **Volume.** Focus the slider and step it down. Run `$V press --player lobby1 ArrowLeft --role slider --name "Game volume"`. `aria-valuetext` on `[data-testid=game-volume]` drops by 5, for example from `70 percent` to `65 percent`.
- **Mute.** Choose `Mute game sounds`. Run `$V click --player lobby1 --role button --name "Mute game sounds"`. The same button is now named `Enable game sounds` and is no longer pressed. `localStorage` key `queue-arcade:settings:v4` holds `"soundEnabled":false`.
- **Persistence.** Reload with `$V open / --player lobby1`. The button still reads `Enable game sounds`, and the slider keeps the new value.
- **Language.** Choose Russian in the `Language` navigation. Run `$V click --player lobby1 --css '[data-testid=language-ru]'`, then `$V state --player lobby1`. The page reloads with the Russian heading `Квесты по Dota между матчами`, and `$V eval --player lobby1 "document.cookie"` contains `queue_arcade_lang=ru`. Switch back with `--css '[data-testid=language-en]'`.
- **Proof.** Run `$V shot --player lobby1 --out lobby/after-settings.png` and keep the two snapshots.

## Gotchas

- Moving the volume slider turns sound back on. Mute after the volume step, or the mute is lost.
- The settings are saved only after the page sets `data-client-ready="true"` on `<main>`. Clicking earlier can be lost on reload. `open` waits for it.
- Chrome is muted for every run, so mute and volume are proven by the control state and the reload, not by sound. Real output is covered by `pnpm check:sounds`.
- A player started with `--lang ru` sends Russian `Accept-Language`, so its names are in Russian. Use an English player for recipes in this map.
- The language links are named `EN` and `RU` in both languages. Their `data-testid` values `language-en` and `language-ru` work too.
