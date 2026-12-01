# Content review scope (#84)

The content review record now hashes only the catalog and the scripts that build or validate it.

Out of scope: browser check entry points (`scripts/check-*.mjs`, `scripts/visual-*.mjs`, `scripts/*-smoke.mjs`) and helpers that only those scripts import. These scripts read the running app. They do not write catalog data or asset rights, so a change to one does not change reviewed content.

In scope: every other script that no other script imports, and every script it imports, directly or through other helpers. A helper that a browser check and a content script share stays in scope.

No catalog file or content script changed in this record. `tests/content-release.test.mjs` proves that a new or changed browser check needs no review and a changed shared helper still does.
