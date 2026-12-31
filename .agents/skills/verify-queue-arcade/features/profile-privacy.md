# Profile and privacy

A guest's profile at `/profile` explains what a Steam connection adds and offers `Sign in with Steam`. The privacy page at `/privacy` says who runs the site, what stays in the browser and what the server stores. The Question stats page at `/calibration` shows answer counts and player reports for every question. A guest does not see accuracy: every row reads `—` for accuracy and `0 correct`. Steam sign-in itself leaves the site, so a run can verify only the first step.

## Sub-features

- `profile-guest` shows the guest profile with the Steam sign-in link.
- `profile-steam-entry` starts Steam sign-in and stops at the redirect to Steam.
- `profile-steam-error` shows an alert when Steam sign-in fails.
- `privacy-page` shows the privacy sections.
- `question-stats` shows the answer and report counts, with filters.

## How to get to it (user POV)

- Choose `Profile`, `Privacy` or `Question stats` in the footer of the lobby.
- Choose `Sign in with Steam` in the lobby or on the profile.
- Open `/profile`, `/privacy` or `/calibration` directly.

## Driving it with verify.mjs

Preconditions:

- `$V doctor` prints `"ok": true`.
- A fresh player name, for example `prof1`.

- **Guest profile.** Run `$V open / --player prof1` and `$V click --player prof1 --role link --name "Profile"`. `state` shows the URL `/profile`. `<main>` has `data-authenticated="false"`, the heading is `Keep your streak.`, and the link `Sign in with Steam` exists.
- **Steam entry.** Read where the link goes without leaving the site. Run `$V eval --player prof1 "document.querySelector('[data-testid=steam-sign-in]').href"`. The value is `<run url>/api/auth/steam?returnTo=%2Fprofile`. Then run `curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' '<that URL>'`. Expect a redirect to `https://steamcommunity.com/openid/login`.
- **Steam error.** Open the callback without a valid Steam answer. Run `$V open "/api/auth/steam/callback?openid.mode=id_res" --player prof1`. The URL becomes `/profile?authError=steam`, and the alert reads `Steam could not verify that sign-in. Your account was not connected. Try again.`
- **Privacy.** Run `$V click --player prof1 --role link --name "Privacy"`. The headings include `Privacy, without fog.`, `Who is responsible`, `What stays in your browser` and `What the server stores`. Take the proof now, before the next step leaves the page: `$V aria --player prof1 --out profile/privacy.aria.txt` and `$V shot --player prof1 --out profile/privacy.png --full`.
- **Question stats.** Run `$V open / --player prof1` and `$V click --player prof1 --role link --name "Question stats"`. The URL is `/calibration`, `<main>` has `data-testid="calibration-dashboard"`, and the heading is `Question calibration`. The region `Calibration overview` counts the answers and reports this run made. Choose `Reported` in the group `Calibration filter` with `$V click --player prof1 --role button --name "Reported" --exact`. The list shows each question that a player reported, for example after the report step in [`public-room.md`](public-room.md). Each row reads `Reported`, the count and reason (for example `1 · Unclear`) and `Open review`. The table shows 80 questions at a time, with `Next` and `Previous` both above and below it. Those names match two buttons each, so use `--css '[data-testid=calibration-top-next-page]'` or `--css '[data-testid=calibration-top-previous-page]'`. To find one question, fill the searchbox `Search calibration questions`.
- **Proof.** Keep the privacy snapshot and screenshot, and run `$V aria --player prof1 --out profile/calibration.aria.txt` on Question stats.

## Gotchas

- A run cannot finish a Steam sign-in. That needs a real Steam login on steamcommunity.com and a callback to the run's `127.0.0.1` URL. The empty `STEAM_WEB_API_KEY` is not the cause: the key only loads the Steam name and avatar after sign-in. In the browser, report the signed-in profile, the lobby avatar link, `Sign out` and `Delete profile` as not verified.
- `env $($V env) pnpm -s check:multiplayer` runs the HTTP smoke test against the run. It seeds a Steam account in the run's database, then checks the signed-in `/profile` page, `DELETE /api/me`, the Steam redirect and the guest `/ops` gate, and exits 0 on a pass. Report what it covers as checked by HTTP, not by a player. It does not click `Sign out` or `Delete profile`, and nothing drives `Sign out` against a run. The run has no reviewer, so its JSON shows `reviewWorkflowVerified: false` and `alphaOpsVerified: false`. It also posts one fake browser error, so `$V errors` then lists a `window-error` on `/play` with the fingerprint `a1b2c3d4`. That line is not an app error. It also votes and files two reports on one public-room question, so afterwards `Reported` on Question stats lists that question with `2 · Outdated`, and the `Calibration overview` totals include its answers and reports.
- Do not click `Sign in with Steam` in the browser. The page leaves for steamcommunity.com, and the player is no longer on the run.
- The lobby's `Sign in with Steam` goes to `/api/auth/steam?returnTo=%2F`. Only the profile's link uses `returnTo=%2Fprofile`.
- A signed-in player sees an avatar link `[data-testid=profile-action]` to `/profile` in the lobby's account slot. A guest sees `Sign in with Steam` there, and reaches `/profile` through the footer link `Profile`.
- On `/profile`, `/privacy` and `/calibration`, the footer shows the current page as plain text, not a link.
- A guest reads a shared Question stats snapshot. The first load after the server starts builds one at any time. After that, the server builds a new one only when the last one is more than 30 s old and the public room is in the first 5 s of a reveal. Answers and reports made since the last rebuild can be missing, and with no load early in a reveal that rebuild can be minutes old. To see it, wait 30 s, then load the page right after a reveal starts (`$V wait --player room1 --phase reveal`, then `open /calibration` at once).
- The run is a production build, so a guest can load `/calibration` only 20 times a minute per address and 60 times a minute in total. The run trusts no proxy header, so every player and every `curl` share one address: 20 loads a minute for the whole run. After that, `<main>` has `data-testid="calibration-busy"` and the heading `Calibration lab is busy.` Every `curl` of the page counts. Wait a minute to load it again.
- `/ops` and the review controls on `/calibration` need a signed-in Steam account on the reviewer list. A guest on `/ops` gets the sign-in gate: `<main>` has `data-testid="ops-gate"` and `data-access="signed-out"`, the heading is `Steam sign-in required.`, and its sign-in link goes to `/api/auth/steam?returnTo=%2Fops`. Report the reviewer views as not verified.
