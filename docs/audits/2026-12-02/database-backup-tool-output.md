# Database backup: wait for the full pg_restore output

Issue #105 changed one line in `scripts/database-backup.mjs`. `runPostgresTool` now resolves on the child's `close` event in place of `exit`.

- Node can emit `exit` before it has read all of the child's piped stdout. `restoreDatabase` then received an empty `pg_restore --list` output, wrote an empty restore list, and restored nothing.
- `close` fires after the process exits and its stdio streams end, so the captured output is complete.
- The exit code and signal handling did not change.

No catalog file, content generator or content validator changed.
