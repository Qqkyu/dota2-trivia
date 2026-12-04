# Triage roles

The skills speak in terms of five canonical triage roles. This file maps each role to Linear state in team `QQK`, project `Queue Arcade`.

| Role in mattpocock/skills | In Linear                                         | Meaning                                  |
| ------------------------- | ------------------------------------------------- | ---------------------------------------- |
| `needs-triage`            | Status `Triage`                                   | Maintainer needs to evaluate this issue  |
| `needs-info`              | Status `Triage`, plus a comment with the question | Waiting on reporter for more information |
| `ready-for-agent`         | Status `Todo`                                     | Fully specified, ready for an AFK agent  |
| `ready-for-human`         | Status `Todo`, plus label `human-only`            | Requires human implementation            |
| `wontfix`                 | Status `Canceled`                                 | Will not be actioned                     |

When a skill mentions a role (e.g. "apply the AFK-ready triage label"), set the Linear status and label from this table.

Agents and the Linear pickup schedule skip issues labelled `human-only`.
