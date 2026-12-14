# Feedback sound contract

In Chrome, the first Shopkeeper Rush item tap clicks even when it brings the
window forward. The first Aghanim's Lab hero tap and later picks in the same
run click too. A wrong answer plays one complete copy of
[magic_immune.wav](../public/assets/dota2/sounds/magic_immune.wav) without an echo.

Changes to playback, the lock WAV, tab ownership or the sound check must pass
`pnpm check:sounds`, including native Chrome capture and the per-voice tests.
The `raw-lock`, `double-result`, `silent-lock` and `cut-lock` controls must fail.
Move the `checkpoint-sounds-ok` tag only after the maintainer hears the correct
cues in a live run.

## Tab ownership

The last game tab used owns audio. Focus or trusted input transfers ownership;
the old tab stops its sounds and drops pending results. Returning to an old tab
does not replay its old result. One game tab can still play a result while hidden
by a different application. If local storage is unavailable, playback is limited
to the focused, visible page. This applies to feedback and round audio.

A pick click still plays when `document.hasFocus()` is still false. That happens
on the first click that brings the game window forward. Ownership also transfers
on that click. Result cues stay owner-only so a background tab cannot echo.

## Diagnostics

Keep the 20 Hz tone enabled during play. Some Bluetooth speakers go to sleep
during silence and clip the start of the next cue.

Open the site with `?audio-debug=1` to show the sound diagnostics panel for the
rest of that tab's session (`?audio-debug=0` hides it). It lists every cue and
round clip the client asked the browser to play, with the player's answer
(requested, skipped and why, started), the tab's focus and ownership, the
output keep-alive state and the volume. "Test cues" plays lock, correct, wrong
and start in a row; "Copy log" puts the whole log on the clipboard as JSON. A
silent pick on a real speaker is diagnosed from that log, not from a guess.

## Run

With the app already running at `http://localhost:3000`:

```bash
pnpm check:sounds
```

`APP_URL` and `CHROME_BIN` can select another app URL or Chrome binary. The native
check records with PulseAudio (`pulseaudio` and `parec`). It starts its own temporary
audio server and records a null sink; it does not use speakers or change the user's
audio server. Missing recorder tools fail the check instead of skipping native
verification.

On Linux the check runs directly. An unpacked PulseAudio package tree can be supplied
with `SOUND_PULSE_ROOT`, or placed in `~/.cache/queue-arcade/sound-tools`.

On macOS, Chrome plays through Core Audio, so the same check runs in a Linux container
with Google Chrome and PulseAudio ([`scripts/native-audio/`](../scripts/native-audio/)). It needs a running Docker
engine, for example `colima start`, and fails without one. The first run builds the
image. A new month or a changed Dockerfile builds it again, so Chrome stays current.
The container sees only [`scripts`](../scripts/), [`src`](../src/) and [`public`](../public/), read-only, and reaches the app
on the same `127.0.0.1` address. `CHROME_BIN` has no effect there.

The native check covers cold first picks in separate browser profiles, first
Shopkeeper picks while `hasFocus()` is still false, individual wrong results, two
game tabs with staggered results, and return to the old tab.
It compares both recorded channels with the expected full waveforms at the UI
volume. Missing samples, reduced gain, or another delayed copy fail the check.
Two negative controls must fail: the original unpadded click, and a second native
wrong-sound playback delayed by 75 ms. The latter bypasses the per-tab call log,
so only the actual mixed recording can expose it.

The second check retains the per-voice tap for broad UI coverage: PCM cases
including Aghanim mouse and keyboard picks, recipe edits, ordering picks,
correct/wrong results, reveal races, next-round picks, hidden-tab return, and
mute. Its silent and cut-short controls must also fail.

Supporting checks:

```bash
pnpm exec vitest run tests/feedback-player.test.mjs
node scripts/validate-feedback-sounds.mjs
```

All browser API responses are fixtures and all real API requests are blocked,
including writes and beacons. Only round data is replaced in the native check;
application handlers, audio files, decoding, autoplay policy, and final output
remain real. The tests cannot use server API stores.

## Limits

Native capture measures the mixed output from Chrome on Linux. A successful
`play()` call or a Web Audio tap alone can miss a clipped attack or a second
tab playing the same cue. Only listening on the device can confirm that a
sleeping speaker wakes in time for the first click.
