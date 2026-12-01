# Content review for the database test gate

This review covers the script added for issue #74. The catalog, content generators and question data are unchanged. The [council polish review](../2026-11-11/council-polish/content-review.md) remains the basis for patch 7.41f. This note does not claim a new upstream audit.

- `scripts/test-with-database.mjs` is the new `pnpm test`. When `TEST_DATABASE_URL` and `LAUNCH_DATABASE_TEST_URL` are both set, as in CI, it passes them to Vitest unchanged. When neither is set, it starts a disposable PostgreSQL 17 cluster from Homebrew (`/opt/homebrew/opt/postgresql@17/bin`, or `PG_BIN_DIR`) on a free loopback port with password login, runs Vitest against it, and deletes the cluster after the run. It also deletes the cluster after a test failure, Ctrl-C or SIGTERM. It fails with the setup fix when PostgreSQL 17 is missing or when only one of the two variables is set.
- Without arguments, it also fails when any test did not run. Before this change, a normal local run skipped 59 database tests, and two stale database tests passed the local gate (fixed later in db37fc7 and 4895798). On the tree before 4895798, the new gate fails on the stale launch migration test, where the old gate passed with 58 skipped tests.
- CI still runs `pnpm exec vitest run --maxWorkers=2` with its own database service, so CI does not use this script.
