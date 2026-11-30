# Profile and privacy

A guest's profile at `/profile` explains what a Steam connection adds and offers `Sign in with Steam`. The privacy page at `/privacy` says who runs the site, what stays in the browser and what the server stores. Steam sign-in itself leaves the site, so a run can verify only the first step.

## Sub-features

- `profile-guest` shows the guest profile with the Steam sign-in link.
- `profile-steam-entry` starts Steam sign-in and stops at the redirect to Steam.
- `privacy-page` shows the privacy sections.

## How to get to it (user POV)

- Choose `Profile` or `Privacy` in the footer of the lobby.
- Choose `Sign in with Steam` in the lobby or on the profile.
- Open `/profile` or `/privacy` directly.

## Driving it with verify.mjs

Preconditions:

- `$V doctor` prints `"ok": true`.
- A fresh player name, for example `prof1`.

- **Guest profile.** Run `$V open / --player prof1` and `$V click --player prof1 --role link --name "Profile"`. `state` shows the URL `/profile`. `<main>` has `data-authenticated="false"`, the heading is `Keep your streak.`, and the link `Sign in with Steam` exists.
- **Steam entry.** Read where the link goes without leaving the site. Run `$V eval --player prof1 "document.querySelector('[data-testid=steam-sign-in]').href"`. The value is `<run url>/api/auth/steam?returnTo=%2Fprofile`. Then run `curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' '<that URL>'`. Expect a redirect to `https://steamcommunity.com/openid/login`.
- **Privacy.** Run `$V click --player prof1 --role link --name "Privacy"`. The headings include `Privacy, without fog.`, `Who is responsible`, `What stays in your browser` and `What the server stores`.
- **Proof.** Run `$V aria --player prof1 --out profile/privacy.aria.txt` and `$V shot --player prof1 --out profile/privacy.png --full`.

## Gotchas

- The run has no `STEAM_WEB_API_KEY` and cannot finish an OpenID sign-in. Report the signed-in profile, `Sign out` and `Delete profile` as not verified. `pnpm check:multiplayer` against Postgres covers them.
- Do not click `Sign in with Steam` in the browser. The page leaves for steamcommunity.com, and the player is no longer on the run.
- The footer link `Profile` and the header avatar link both go to `/profile`. A guest sees only the footer link.
