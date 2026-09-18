# Notice

**Agent Board Plus** is a fork of [bb-plugin-agent-board](https://github.com/aaronphifer/bb-plugin-agent-board)
("Agent Board") by [Aaron Phifer](https://github.com/aaronphifer), forked at version 0.6.1 and
used and modified under the terms of its MIT License. The original copyright notice and license
text are preserved unmodified in [LICENSE](LICENSE), as the MIT License requires.

## What this fork adds

Forked from upstream commit `e05ce3c`.

### Unattended work
Finished work nobody has looked at is the thing worth surfacing, so the dashboard's "Recent"
summary tile is now **Unattended**: executions that reached a terminal state and whose thread has
not been opened since they finished. Individual rows carry a small marker.

This is derived from BB's own `lastReadAt` thread read-state rather than a private "seen" list, so
it cannot drift from what BB believes. Opening an execution from the board marks its thread read
through a `mark_attended` RPC, and the marker clears optimistically so it does not linger for a
poll cycle. The optimistic clear records *when* the user attended, so a thread that runs and
finishes a second time correctly becomes unattended again. Non-BB sources (Ollama Fleet, Redteam)
carry no BB read state and are never reported as unattended.

### Motion
A staged "power-on" entrance: the header chassis descends, telemetry traces in, the counts row
prints, and the body rises — chrome descends, data rises, readouts print left to right. Because BB
gives plugin panels no unmount hook, there is no closing animation to write; instead every change
of body state (loading to content, focus to Kanban and back, empty to populated, error in and out)
re-forms rather than cuts, and cards that leave a snapshot sink away instead of blinking out.
All of it is expressed in the stylesheet's existing `--ab-*` token vocabulary and neutralised under
both `prefers-reduced-motion` and `[data-motion="reduced"]`.

### Interaction
The whole card is the affordance for opening its thread, replacing the redundant "Open" button,
with Enter/Space parity. Active cards and completed rows answer the pointer differently on purpose:
a card rises to meet it, a row stays still and only depresses when pressed, because a rippling list
is nausea and a lift would claim finished work is live.

### Agent identity
A `ProviderMark` glyph shows which agent drove an execution (Claude, Codex, Cursor, Pi), resolved
from the provider id and falling back to the model name. Unknown stays unknown — no guessing a
brand. On completed rows it sits beside the model name it drove, not beside the status glyph.

### Fixes
- A goal with a zero token budget rendered `Infinity% budget` in the board header; the percentage
  is now hidden unless the budget is positive, matching the sibling context-window calculation.

See the git history for full detail and the test coverage added alongside each change.
