import { useMemo, useState } from "react";
import { useBbNavigate } from "@get-bb/plugin-sdk/app";
import type { BoardCard, BoardSnapshot } from "@/contract/rpc";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { StatusChip } from "@/components/board/status-chip";
import { ExecutionTimelineDialog, timelineTargetForCard } from "@/components/timeline/execution-timeline-dialog";
import { ExecutionReplayDialog } from "@/components/history/execution-replay-dialog";
import { GalaxySignalButton } from "@/components/bridge/galaxy-signal-button";
import { galaxyExecutionKeyForBoard } from "@/lib/galaxy-key";
import { cn } from "@/lib/utils";

function terminal(card: BoardCard): boolean {
  return card.column === "output" || ["completed", "failed", "interrupted", "skipped"].includes(card.status);
}

function hasOutputSignal(card: BoardCard): boolean {
  return Boolean(card.errorPreview || card.outputPreview || card.latestPublicUpdate);
}

/** Terminal work should appear even when BB left preview fields empty (ACP). */
function dockable(card: BoardCard): boolean {
  if (!terminal(card)) return false;
  if (hasOutputSignal(card)) return true;
  return card.kind === "delegation" || card.kind === "workflow-agent" || card.kind === "thread";
}

export function OutputDock({
  snapshot,
  excludeKeys = [],
}: {
  snapshot: BoardSnapshot;
  /** Keys already shown in Focus "Completed" (avoid duplicate cards). */
  excludeKeys?: readonly string[];
}) {
  const navigate = useBbNavigate();
  const [expanded, setExpanded] = useState(true);
  const excluded = useMemo(() => new Set(excludeKeys), [excludeKeys]);
  const outputs = useMemo(() => (
    snapshot.cards
      .filter(dockable)
      .filter((card) => !excluded.has(card.key))
      .sort((a, b) => (b.completedAt ?? b.startedAt ?? 0) - (a.completedAt ?? a.startedAt ?? 0))
      .slice(0, 6)
  ), [snapshot.cards, excluded]);

  if (outputs.length === 0) return null;

  const galaxyKey = galaxyExecutionKeyForBoard(snapshot.root.threadId);

  return (
    <section className="ab-output-dock overflow-hidden rounded-xl border border-border/70 bg-card/45" aria-label="Output dock">
      <button
        type="button"
        className="flex w-full items-center gap-2 border-0 bg-transparent px-3 py-2.5 text-left text-foreground"
        onClick={() => setExpanded((value) => !value)}
        aria-expanded={expanded}
        aria-label={expanded ? "Collapse output dock" : "Expand output dock"}
      >        <Icon name="CircleCheck" className="size-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
        <span className="text-[10px] font-semibold uppercase tracking-wider">Output dock</span>
        <span className="rounded-full bg-muted px-1.5 text-[9px] text-muted-foreground">{outputs.length}</span>
        <span className="flex-1" />
        <span className="text-[9px] text-muted-foreground">{expanded ? "Hide" : "Show"}</span>
      </button>
      {expanded ? (
        <div className="grid gap-2 border-t border-border/60 p-2.5 lg:grid-cols-2">
          {outputs.map((card) => {
            const timelineTarget = timelineTargetForCard(card, galaxyKey);
            const summary = card.errorPreview ?? card.outputPreview ?? card.latestPublicUpdate ?? card.subtitle;
            const failed = card.status === "failed";
            return (
              <article key={card.key} className={cn("ab-output-card min-w-0 rounded-lg border border-border/60 bg-background/55 p-2.5", failed && "border-destructive/30")}>
                <div className="flex min-w-0 items-start gap-2">
                  <Icon name={failed ? "AlertCircle" : "CircleCheck"} className={cn("mt-0.5 size-3.5 shrink-0", failed ? "text-destructive" : "text-emerald-600 dark:text-emerald-400")} aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 items-center gap-2">
                      <p className="min-w-0 flex-1 truncate text-xs font-medium" title={card.title}>{card.title}</p>
                      <StatusChip status={card.status} />
                    </div>
                    {summary ? <p className={cn("mt-1 line-clamp-2 text-[10px] leading-4", failed ? "text-destructive" : "text-muted-foreground")} title={summary}>{summary}</p> : null}
                    <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[9px] text-muted-foreground">
                      {card.model ? <span className="font-mono">{card.model}</span> : null}
                      {card.toolCalls != null ? <span>{card.toolCalls} tools</span> : null}
                      {card.tokens != null ? <span>{card.tokens.toLocaleString()} tok</span> : null}
                      <span className="flex-1" />
                      {card.threadId ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-5 px-1.5 text-[9px]"
                          onClick={() => navigate.toThread(card.threadId!)}
                          aria-label={`Open ${card.title} in the main panel`}
                        >
                          Open
                        </Button>
                      ) : null}
                      {timelineTarget ? <ExecutionTimelineDialog target={timelineTarget} buttonClassName="h-5 px-1.5 text-[9px]" /> : null}
                      {timelineTarget ? <ExecutionReplayDialog target={timelineTarget} compact /> : null}
                      <GalaxySignalButton executionKey={galaxyKey} card={card} projectId={snapshot.root.projectId} compact />
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
