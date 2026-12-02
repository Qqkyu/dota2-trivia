# Feedback sound validator: baked gain and lead-in guards

Issue #85 removed the comment in `src/lib/feedback-sounds.mjs` that explained the padded pick click. Its rules now live in `scripts/validate-feedback-sounds.mjs`.

- `runtimeGain` is now `bakedGain`. The value 1.6 is the gain written into the WAV samples, not a gain applied at playback.
- The 20 ms silence before the click is the named field `leadInSeconds: 0.02`. The validator computes the silent sample count from it and the sample rate, in place of the fixed 882.
- The validator fails if the lead-in is not 20 ms, if `bakedGain` is not 1.6, or if the lock clip does not play at gain 1. Each failure message gives the reason.

The WAV file, its hash and playback did not change. No catalog file or content generator changed.
