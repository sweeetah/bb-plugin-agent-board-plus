# Notice

**Agent Board Plus** is a fork of [bb-plugin-agent-board](https://github.com/aaronphifer/bb-plugin-agent-board)
("Agent Board") by [Aaron Phifer](https://github.com/aaronphifer), originally released at
version 0.6.1 under the MIT License. This fork is used and modified under the terms of that
license; the original copyright notice and license text are preserved unmodified in
[LICENSE](LICENSE), as MIT requires.

## What changed in this fork

Starting from upstream's `0.6.1` tree (commit `92efdcd`), this fork:

- Fixed a tool-call count that mis-classified plan/delegation/question/approval timeline rows
  as tool activity, inflating the count shown on board cards and in the Mission Control rollup.
- Fixed the History Lab comparison picker snapping back to its default pair a second after the
  user deselected it, caused by an effect re-firing on every 1-second dashboard tick.
- Fixed failed/interrupted agent cards rendering twice (once in Focus's "Other activity", once
  in the Output Dock).
- Fixed four runtime dependencies (`clsx`, `tailwind-merge`, `class-variance-authority`,
  `@radix-ui/react-dialog`) that were misfiled under `devDependencies`.
- Replaced an arbitrary ancestor-walk depth cap in the Agent Constellation graph with a cycle
  guard, so deep delegation chains no longer have lineage edges silently dropped.
- Consolidated the Mission Control / History / Model Lab redesign's motion and shadow values
  onto the project's existing design tokens (easing, duration, elevation, and theme-aware
  shadow colors), removed dead/unstyled CSS, and de-duplicated a triplicated number formatter.
- Removed the header's Refresh / realtime-status control from both Mission Control and the
  Global Dashboard, superseding an earlier upstream commit that had removed it from only one
  of the two.

See the git history for full detail and the corresponding test coverage added alongside each fix.
