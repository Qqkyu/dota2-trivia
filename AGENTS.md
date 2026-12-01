## Agent skills

### Issue tracker

Issues live in GitHub Issues on `Qqkyu/dota2-trivia` via `gh`. See `docs/agents/issue-tracker.md`.

### Triage labels

Default five-role labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `CONTEXT.md` + `docs/adr/` at the repo root. See `docs/agents/domain.md`.

### Feedback sounds

Lock click, pick silence, wrong-answer cave/echo, or `pnpm check:sounds`: follow
`docs/adr/0001-feedback-sounds.md`. Known-good tag: `checkpoint-sounds-ok`.

### Verification

Verify every code change with the `verify-queue-arcade` skill
(`.agents/skills/verify-queue-arcade/SKILL.md`) and its own helper,
`scripts/verify.mjs`, before you merge. Choose the depth to match the risk. A
big feature gets full passes through each affected path in the app. A small fix
gets one targeted check of the behavior it changes.

In the PR and in your final report, state what you verified, the evidence path
(`.local/verify/<run>/`), and why that depth was enough. If a check could not
run, name it and give the reason.
