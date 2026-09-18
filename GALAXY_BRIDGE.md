# Agent Board → BB Galaxy bridge (Batch 3)

Batch 3 adds an intentionally small, dependency-free browser event contract so a separate BB Galaxy / Obsidian visualization can react to a user selecting an execution.

Event name:

```text
bb-agent-board:galaxy-focus
```

Payload (`event.detail`):

```ts
{
  version: 1,
  executionKey: string,
  threadId: string | null,
  projectId: string | null,
  source: "bb" | "redteam" | "ollama-fleet",
  status: "queued" | "starting" | "running" | "waiting" | "completed" | "failed" | "interrupted" | "skipped",
  title: string,
  model: string | null,
  kind: "thread" | "workflow-agent" | "delegation" | "plan-step" | "queued-message" | "phase" | "operation",
  emittedAt: number
}
```

## `executionKey` convention

Use the **global execution identity**, not a card-local key:

| Surface | Key |
|--------|-----|
| Global dashboard / History Lab | `execution.key` → `bb:<rootThreadId>` (also `redteam:…` / fleet keys) |
| Scoped board Output dock | `bb:<rootThreadId>` via `galaxyExecutionKeyForBoard()` |

Sub-card disambiguation stays in `kind` + `threadId` + `title`. Do **not** emit raw `thread:…` / `workflow:…` card keys as `executionKey`.

Example listener in another BB frontend/plugin:

```ts
window.addEventListener("bb-agent-board:galaxy-focus", (event) => {
  const signal = (event as CustomEvent).detail;
  // Focus/highlight the corresponding thread/execution in your Galaxy.
  console.log(signal.executionKey, signal.threadId);
});
```

> Note: brain-galaxy listens for this event (overlay queue + Galaxy canvas focus).

The bridge deliberately excludes prompts, raw output, reasoning, tool payloads, file contents, paths, credentials, and other sensitive material. It is a UI integration seam, not a data-export mechanism.
