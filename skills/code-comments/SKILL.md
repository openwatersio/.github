---
name: code-comments
description: Open Waters house rules for writing code comments — when to comment, format, and annotations.
---

# Code Comments

- Comment the WHY (constraint, workaround, business rule), never the what/how.
  - ❌ `// Increment x by 1`
  - ✅ `// Offset by 1: the API is 1-indexed`
- One line. Longer rationale goes in the commit message or a linked issue.
- Place the comment on, directly above, or as close as possible to the exact line it explains.
- Always comment: workarounds for external bugs (with the cause and a link to the upstream report), preconditions, "editing this breaks X",
  non-obvious regexes/math, code adapted from elsewhere (link the source).
- Never comment: self-explanatory code, restating names, section headers.
- Write for a reader with no history. Never reference how the code used to be
  ("like the legacy X", "replaces the old Y", "previously this did Z"), the change being
  made, or the task/conversation/plan that produced it — that context belongs in the commit
  message. A comment must make sense to someone seeing only the current file.
- Link tickets/issues for TODOs: `// TODO(#123): ...`. Use FIXME only for known-broken code.
- Before commenting, try renaming/extracting so the code explains itself.
- When editing existing code, delete comments the change makes stale or redundant.
- Never count what we ship, such as features, stations, gates or records: the next release makes the number wrong. See [Don't count our own things](../../docs/agents/writing-style.md#dont-count-our-own-things).
- Outside its source and the tests that pin it, never restate a value that is set elsewhere. Name the constant or link the doc that defines it. See [State each fact once](../../docs/agents/writing-style.md#state-each-fact-once).
