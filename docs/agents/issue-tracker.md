# Issue tracker: Linear

Work for this repo lives in Linear: team `QQK`, project `Queue Arcade`. Use the Linear MCP tools (`save_issue`, `get_issue`, `list_issues`, `save_comment`, `list_comments`).

GitHub Issues on `Qqkyu/dota2-trivia` hold no open work. Older commits and docs cite them as `#<n>`; read those with `gh issue view <n> --comments` (a bare `#<n>` may be a PR, so fall back to `gh pr view <n>`).

## Conventions

- **Create an issue**: `save_issue` with `team: "QQK"`, `project: "Queue Arcade"` and a title that starts with `Queue Arcade: `. Search with `list_issues` first so you do not file a duplicate.
- **Read an issue**: `get_issue` for the body and status, then `list_comments` for the discussion.
- **List issues**: `list_issues` with `project: "Queue Arcade"`, plus `state` or `label` filters.
- **Comment on an issue**: `save_comment` with `issueId`. Comment when you start and when you finish.
- **Triage state**: see `docs/agents/triage-labels.md`.
- **Close**: comment with the result, then `save_issue` with `state: "Done"` (or `"Canceled"`).
- **Branch and PR**: branch `qqk-<n>-slug`, and put `QQK-<n>` in the PR title. The daily `verify-queue-arcade` maintenance run needs no Linear issue and uses `verify-maint/<YYYYMMDD>`.

## Pull requests as a triage surface

**PRs as a request surface: no.** _(Set to `yes` if this repo treats external PRs as feature requests; `/triage` reads this flag.)_

When set to `yes`, read external PRs with `gh pr view <number> --comments` and `gh pr diff <number>`, and file a Linear issue for each one you accept.

## When a skill says "publish to the issue tracker"

Create a Linear issue in project `Queue Arcade`.

## When a skill says "fetch the relevant ticket"

Run `get_issue` and `list_comments` on the `QQK-<n>` id.

## Wayfinding operations

Used by `/wayfinder`. The **map** is a single Linear issue with **child** issues as tickets.

- **Map**: a Linear issue whose body holds the Notes / Decisions-so-far / Fog sections as first written. Later updates go in comments on the map; the owner keeps issue descriptions as written.
- **Child ticket**: a Linear sub-issue of the map (`save_issue` with `parentId: "QQK-<map>"`). Put the type (`research`, `prototype`, `grilling`, `task`) in the title prefix after `Queue Arcade: `.
- **Blocking**: Linear relations. Add an edge with `save_issue` on the child and `blockedBy: ["QQK-<blocker>"]`. Read them with `get_issue` and `includeRelations: true`. A ticket is unblocked when every blocker is Done or Canceled.
- **Frontier query**: `list_issues` with `parentId: "QQK-<map>"`, keep the open ones with no open blocker and no assignee; first in map order wins.
- **Claim**: `save_issue` with `assignee: "me"` and `state: "In Progress"`, the session's first write.
- **Resolve**: comment with the answer, set the ticket to Done, then add a context pointer (gist + link) as a Decisions-so-far comment on the map.
