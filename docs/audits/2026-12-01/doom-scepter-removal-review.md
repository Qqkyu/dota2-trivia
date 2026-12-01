# Content review: Doom's Scepter question removed

This review covers the catalog change for issue #77. The owner decided to remove the question. No fact in the catalog changed. The [council polish review](../2026-11-11/council-polish/content-review.md) remains the basis for patch 7.41f. This note does not claim a new upstream audit.

- `aghanim-upgrade:doom_bringer:scepter` is no longer in the catalog. Its last clue showed the ability name "Doom", which is also the hero's name, so from clue stage 3 the round named its answer.
- `scripts/generate-aghanim.mjs` leaves out any upgrade whose ability name equals its hero's name. Doom is the only such upgrade in the reviewed source. The source record in `src/data/aghanim-upgrades.json` stays, because it is still a correct Valve fact.
- The generator still uses each record's source position for the answer order. The other 83 Aghanim questions are byte-for-byte the same, so their calibration revisions do not change.
- `scripts/validate-aghanim.mjs` matches questions to source records by ID and fails if a question names its hero this way.
- `src/data/i18n/questions.ru.json` drops the Russian text for the removed question. No other entry changed.
