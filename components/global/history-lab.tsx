import { useEffect, useMemo, useRef, useState } from "react";
import { useBbNavigate } from "@get-bb/plugin-sdk/app";
import type { BoardCard, GlobalExecution } from "@/contract/rpc";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { StatusChip } from "@/components/board/status-chip";
import { ExecutionReplayDialog } from "@/components/history/execution-replay-dialog";
import { timelineTargetForCard } from "@/components/timeline/execution-timeline-dialog";
import { GalaxySignalButton } from "@/components/bridge/galaxy-signal-button";
import { formatElapsed } from "@/lib/board-model";
import { cn } from "@/lib/utils";

function durationMs(execution: GlobalExecution): number | null {
  const card = execution.card;
  if (card.durationMs !== null) return card.durationMs;
  if (card.startedAt !== null && card.completedAt !== null) return Math.max(0, card.completedAt - card.startedAt);
  return null;
}

function rate(value: number | null, duration: number | null, suffix: string): string {
  if (value === null || duration === null || duration <= 0) return "—";
  const perMinute = value / (duration / 60_000);
  return `${perMinute >= 100 ? Math.round(perMinute) : perMinute.toFixed(1)} ${suffix}/min`;
}

function sourceLabel(card: BoardCard): string {
  return card.source === "bb" ? "BB" : card.source === "ollama-fleet" ? "Ollama Fleet" : "Redteam";
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div className="rounded-lg border border-border/60 bg-background/45 px-2.5 py-2"><p className="text-[8px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</p><p className="mt-0.5 min-w-0 truncate font-mono text-[11px] font-semibold" title={value}>{value}</p></div>;
}

export function HistoryLab({ executions }: { executions: GlobalExecution[] }) {
  const navigate = useBbNavigate();
  const [selected, setSelected] = useState<string[]>([]);
  const candidates = useMemo(() => executions.slice(0, 8), [executions]);

  // Seed the default comparison pair exactly once. After that, an empty
  // selection means the user cleared it to pick a different pair — re-seeding
  // there would snap their choice back on the next poll.
  const seeded = useRef(false);

  useEffect(() => {
    if (candidates.length === 0) {
      setSelected((current) => (current.length === 0 ? current : []));
      return;
    }
    const available = new Set(candidates.map((execution) => execution.key));
    if (!seeded.current) {
      seeded.current = true;
      setSelected((current) => {
        const kept = current.filter((key) => available.has(key)).slice(0, 2);
        return kept.length > 0 ? kept : candidates.slice(0, 2).map((execution) => execution.key);
      });
      return;
    }
    // Steady state: only drop selections whose execution left the bounded window.
    setSelected((current) => {
      const kept = current.filter((key) => available.has(key)).slice(0, 2);
      return kept.length === current.length ? current : kept;
    });
  }, [candidates]);

  const selectedExecutions = selected.map((key) => candidates.find((execution) => execution.key === key)).filter((execution): execution is GlobalExecution => Boolean(execution));
  const toggle = (key: string) => setSelected((current) => current.includes(key) ? current.filter((value) => value !== key) : [...current.slice(-1), key]);

  if (candidates.length === 0) {
    return <section className="rounded-2xl border border-border/70 bg-card/35 p-5 text-sm text-muted-foreground">No bounded executions are available for history comparison.</section>;
  }

  return (
    <section className="space-y-4" aria-label="Execution history lab">
      <div className="rounded-2xl border border-border/70 bg-card/35 p-3 sm:p-4">
        <div className="flex flex-wrap items-center gap-2"><span className="grid size-8 place-items-center rounded-xl border border-primary/20 bg-primary/8"><Icon name="Workflow" className="size-4 text-primary" aria-hidden="true" /></span><div className="min-w-0 flex-1"><h2 className="text-sm font-semibold">History Lab</h2><p className="text-[10px] text-muted-foreground">Compare two observed executions (active + recent) and replay the public operational trail. History remains bounded by Agent Board's source limits.</p></div><span className="rounded-full border border-border bg-background/50 px-2 py-1 text-[9px] text-muted-foreground">{candidates.length} observed runs</span></div>
        <div className="mt-3 grid gap-2 md:grid-cols-2 xl:grid-cols-4">
          {candidates.map((execution) => {
            const card = execution.card;
            const active = selected.includes(execution.key);
            const timeline = timelineTargetForCard(card, execution.key);
            return (
              <article key={execution.key} className={cn("ab-history-run rounded-xl border bg-background/50 p-2.5", active ? "border-primary/45 ab-history-run-selected" : "border-border/60")}>
                <button type="button" className="block w-full border-0 bg-transparent p-0 text-left text-foreground" onClick={() => toggle(execution.key)} aria-pressed={active}>
                  <div className="flex min-w-0 items-start gap-2">
                    <span className={cn("mt-0.5 grid size-4 shrink-0 place-items-center rounded border", active ? "border-primary bg-primary text-primary-foreground" : "border-border")}>{active ? <Icon name="Check" className="size-2.5" aria-hidden="true" /> : null}</span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold" title={card.title}>{card.title}</p>
                      <p className="mt-0.5 truncate font-mono text-[9px] text-muted-foreground">{card.model ?? "model unavailable"}</p>
                    </div>
                    <StatusChip status={card.status} />
                  </div>
                </button>
                <div className="mt-2 flex items-center gap-1">
                  <span className="text-[8px] font-semibold uppercase tracking-wider text-muted-foreground">{sourceLabel(card)}</span>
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
                  {timeline ? <ExecutionReplayDialog target={timeline} compact /> : null}
                  <GalaxySignalButton executionKey={execution.key} card={card} projectId={execution.projectId} compact />
                </div>
              </article>
            );
          })}
        </div>
      </div>

      {selectedExecutions.length === 2 ? (
        <div className="grid gap-3 lg:grid-cols-2">
          {selectedExecutions.map((execution, index) => {
            const card = execution.card;
            const duration = durationMs(execution);
            return <article key={execution.key} className="ab-compare-card rounded-2xl border border-border/70 bg-card/55 p-4"><div className="flex min-w-0 items-start gap-2"><span className="grid size-7 shrink-0 place-items-center rounded-lg border border-border/70 bg-background/55 font-mono text-[10px] font-bold">{index === 0 ? "A" : "B"}</span><div className="min-w-0 flex-1"><h3 className="truncate text-sm font-semibold" title={card.title}>{card.title}</h3><p className="mt-0.5 truncate font-mono text-[10px] text-muted-foreground">{card.model ?? "Model unavailable"} · {sourceLabel(card)}</p></div><StatusChip status={card.status} /></div><div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3"><Metric label="Duration" value={duration === null ? "—" : formatElapsed(duration)} /><Metric label="Tokens" value={card.tokens === null ? "—" : card.tokens.toLocaleString()} /><Metric label="Tools" value={card.toolCalls === null ? "—" : card.toolCalls.toLocaleString()} /><Metric label="Tokens / min" value={rate(card.tokens, duration, "tok")} /><Metric label="Tools / min" value={rate(card.toolCalls, duration, "tools")} /><Metric label="Children" value={execution.childCount.toLocaleString()} /></div>{card.outputPreview || card.errorPreview ? <p className={cn("mt-3 line-clamp-3 text-[10px] leading-4", card.errorPreview ? "text-destructive" : "text-muted-foreground")}>{card.errorPreview ?? card.outputPreview}</p> : null}</article>;
          })}
        </div>
      ) : <p className="rounded-xl border border-dashed border-border px-3 py-5 text-center text-xs text-muted-foreground">Select two runs to compare their observable telemetry side by side.</p>}
    </section>
  );
}
