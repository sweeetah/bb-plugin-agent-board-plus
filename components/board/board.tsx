// Mission Control overlay for bb-plugin-agent-board (Batches 1–3 cumulative).
import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import type { BoardSnapshot } from "@/contract/rpc";
import { formatElapsed } from "@/lib/board-model";
import { buildFocusModel } from "@/lib/focus-model";
import { useBoard } from "@/hooks/useBoard";
import { KanbanBoard } from "@/components/board/kanban-board";
import { SingleAgentFocus } from "@/components/board/single-agent-focus";
import { AgentConstellation } from "@/components/board/agent-constellation";
import { ContextHealthHud } from "@/components/board/context-health-hud";
import { MissionTelemetry } from "@/components/board/mission-telemetry";
import { HandoffRail } from "@/components/board/handoff-rail";
import { OutputDock } from "@/components/board/output-dock";
import { StatusChip } from "@/components/board/status-chip";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";

type BoardMode = "mission" | "graph";

export function Board({ rootThreadId }: { rootThreadId: string }) {
  const { snapshot, loading, error, tick, refetch } = useBoard(rootThreadId);
  const [mode, setMode] = useState<BoardMode>("mission");
  const now = useMemo(() => Date.now(), [tick]); // eslint-disable-line react-hooks/exhaustive-deps

  const focusModel = useMemo(
    () => (snapshot !== null && snapshot.cards.length > 0 ? buildFocusModel(snapshot) : null),
    [snapshot],
  );

  // Focus's "Other activity" section renders failed/interrupted cards that are
  // also dockable; without this the same card appears twice, stacked.
  const dockExclusions = useMemo(
    () => (focusModel === null ? [] : focusModel.otherAttention.map((card) => card.key)),
    [focusModel],
  );

  return (
    <div className="ab-mission-control flex h-full min-h-0 flex-col bg-background text-foreground">
      <header className="border-b border-border/80 bg-background/92 px-4 py-3 backdrop-blur-xl">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="ab-mission-mark grid size-6 shrink-0 place-items-center rounded-lg border border-primary/20 bg-primary/8">
                <Icon name="Workflow" className="size-3.5 text-primary" aria-hidden="true" />
              </span>
              <h2 className="min-w-0 truncate text-sm font-semibold">{snapshot?.root.title ?? "Agent Board"}</h2>
              {snapshot !== null ? <StatusChip status={boardStatusForChip(snapshot.root.status)} /> : null}
              {snapshot?.counts.running ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-primary/15 bg-primary/5 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-primary">
                  <span className="ab-live-dot size-1.5 rounded-full bg-primary" aria-hidden="true" />{snapshot.counts.running} live
                </span>
              ) : null}
            </div>

            {snapshot?.root.goal ? (
              <p className="mt-1.5 line-clamp-2 max-w-3xl text-xs text-muted-foreground" title={snapshot.root.goal.objective}>
                <span className="font-medium text-foreground/80">Mission:</span>{" "}{snapshot.root.goal.objective}
                {snapshot.root.goal.tokenBudget !== null && Number.isFinite(snapshot.root.goal.tokenBudget) && snapshot.root.goal.tokenBudget > 0 ? <span className="ml-2 font-mono text-[10px]">{Math.min(100, Math.round((snapshot.root.goal.tokensUsed / snapshot.root.goal.tokenBudget) * 100))}% budget</span> : null}
              </p>
            ) : null}

            {snapshot !== null ? (
              <p className="mt-1 text-[11px] text-muted-foreground">
                {[snapshot.root.providerLabel ?? snapshot.root.providerId, snapshot.root.model]
                  .filter(Boolean)
                  .map((part) => <span key={part} className="font-mono">{part}</span>)
                  .reduce<ReactNode[]>((nodes, node, index) => { if (index > 0) nodes.push(" · "); nodes.push(node); return nodes; }, [])}
                {snapshot.root.updatedAt !== null ? ` · updated ${formatElapsed(Math.max(0, now - snapshot.root.updatedAt))} ago` : ""}
              </p>
            ) : null}
          </div>

        </div>

        {snapshot !== null ? <ContextHealthHud snapshot={snapshot} /> : null}

        {snapshot !== null ? (
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <div className="ab-mode-switch inline-flex rounded-lg border border-border/70 bg-card/50 p-0.5" role="tablist" aria-label="Agent Board view">
              <button type="button" role="tab" aria-selected={mode === "mission"} className={cn("ab-mode-button", mode === "mission" && "ab-mode-button-active")} onClick={() => setMode("mission")}>
                <Icon name="ListTodo" className="size-3" aria-hidden="true" /> Mission Control
              </button>
              <button type="button" role="tab" aria-selected={mode === "graph"} className={cn("ab-mode-button", mode === "graph" && "ab-mode-button-active")} onClick={() => setMode("graph")}>
                <Icon name="Workflow" className="size-3" aria-hidden="true" /> Graph
              </button>
            </div>

            <div className="flex flex-1 flex-wrap items-center justify-end gap-x-3 gap-y-1 text-[10px] text-muted-foreground">
              <span><strong className="text-foreground">{snapshot.counts.running}</strong> running</span>
              <span><strong className="text-foreground">{snapshot.counts.waiting}</strong> waiting</span>
              <span><strong className="text-foreground">{snapshot.counts.queued}</strong> queued</span>
              <span><strong className="text-foreground">{snapshot.counts.completed}</strong> done</span>
              {snapshot.counts.failed > 0 ? <span className="text-destructive"><strong>{snapshot.counts.failed}</strong> failed</span> : null}
              {snapshot.counts.interrupted > 0 ? <span className="text-orange-600 dark:text-orange-400"><strong>{snapshot.counts.interrupted}</strong> interrupted</span> : null}
              {snapshot.partial ? <span className="italic" title="The observed tree was capped (24 threads / depth 4)">partial tree</span> : null}
            </div>
          </div>
        ) : null}
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {error !== null ? (
          <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm">
            <p className="font-medium text-destructive">Could not load the board</p>
            <p className="mt-1 break-words text-xs text-destructive/80">{error}</p>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => refetch({ fresh: true })}>Retry</Button>
          </div>
        ) : loading && snapshot === null ? (
          <div className="grid h-full place-items-center text-sm text-muted-foreground"><span className="flex items-center gap-2"><Icon name="Loading" className="size-4 animate-spin" aria-hidden="true" />Loading mission telemetry…</span></div>
        ) : snapshot === null ? null : snapshot.cards.length === 0 ? (
          <div className="grid h-full place-items-center text-sm text-muted-foreground"><div className="max-w-sm text-center"><Icon name="Workflow" className="mx-auto size-8 opacity-50" aria-hidden="true" /><p className="mt-2">Nothing to observe yet.</p><p className="mt-1 text-xs">Plans, queued work, agents, delegations and outputs will appear here as the mission wakes up.</p></div></div>
        ) : mode === "graph" ? (
          <AgentConstellation snapshot={snapshot} />
        ) : (
          <div className="space-y-3">
            <MissionTelemetry snapshot={snapshot} />
            <HandoffRail snapshot={snapshot} />
            {focusModel !== null ? (
              <SingleAgentFocus snapshot={snapshot} model={focusModel} now={now} hideCompleted />
            ) : (
              <KanbanBoard snapshot={snapshot} now={now} hideColumns={["output"]} />
            )}
            <OutputDock snapshot={snapshot} excludeKeys={dockExclusions} />
          </div>
        )}
      </div>
    </div>
  );
}

function boardStatusForChip(status: string): Parameters<typeof StatusChip>[0]["status"] {
  switch (status) {
    case "active": return "running";
    case "error": return "failed";
    case "pending":
    case "starting": return "queued";
    case "stopping": return "interrupted";
    default: return "completed";
  }
}
