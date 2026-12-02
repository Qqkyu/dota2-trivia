# Agent notes

Lasting owner rulings for agents that work on this repository. Technical traps go in code, lint rules or tests, not here.

## Merging and checks (2026-12-01)

- Agents merge their own PRs. The owner does not merge by hand. Rebase on `main`, run the checks, then merge.
- GitHub Actions does not run, because the owner does not pay for CI minutes. This is intended. Run `pnpm check` locally before a merge. For a small change, the checks for the changed area are enough, but run the full `pnpm check` before a production deploy.
- Do not ask the owner to fix CI billing.

## Content

- Remove a question whose clue names its answer. Do not keep it as a known exception (#77).

## Verify skill upkeep (2026-12-02)

- The daily `verify-queue-arcade` maintenance run needs no Linear issue. Its branch is `verify-maint/<YYYYMMDD>`, not `qqk-<n>-slug`.
