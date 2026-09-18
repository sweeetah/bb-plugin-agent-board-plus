import { useMemo } from "react";
import type { GlobalExecution } from "@/contract/rpc";
import { Icon } from "@/components/ui/icon";
import { formatElapsed } from "@/lib/board-model";

interface ModelAggregate {
  key: string;
  label: string;
  runs: number;
  failures: number;
  completed: number;
  durationTotal: number;
  durationKnown: number;
  tokensTotal: number;
  tokensKnown: number;
  toolsTotal: number;
  toolsKnown: number;
}

function durationMs(execution: GlobalExecution): number | null {
  const card = execution.card;
  if (card.durationMs !== null) return card.durationMs;
  if (card.startedAt !== null && card.completedAt !== null) return Math.max(0, card.completedAt - card.startedAt);
  return null;
}

function average(total: number, known: number): string {
  return known > 0 ? Math.round(total / known).toLocaleString() : "—";
}

export function ModelEfficiencyLab({ executions }: { executions: GlobalExecution[] }) {
  const rows = useMemo(() => {
    const byModel = new Map<string, ModelAggregate>();
    for (const execution of executions) {
      const card = execution.card;
      const modelName = card.model ?? "Unknown model";
      const provider = card.providerLabel ?? card.providerId ?? card.source;
      const key = `${provider}:${modelName}`;
      const aggregate = byModel.get(key) ?? { key, label: `${provider} · ${modelName}`, runs: 0, failures: 0, completed: 0, durationTotal: 0, durationKnown: 0, tokensTotal: 0, tokensKnown: 0, toolsTotal: 0, toolsKnown: 0 };
      aggregate.runs += 1;
      if (card.status === "failed") aggregate.failures += 1;
      if (card.status === "completed") aggregate.completed += 1;
      const duration = durationMs(execution);
      if (duration !== null) { aggregate.durationTotal += duration; aggregate.durationKnown += 1; }
      if (card.tokens !== null) { aggregate.tokensTotal += card.tokens; aggregate.tokensKnown += 1; }
      if (card.toolCalls !== null) { aggregate.toolsTotal += card.toolCalls; aggregate.toolsKnown += 1; }
      byModel.set(key, aggregate);
    }
    return [...byModel.values()].sort((a, b) => b.runs - a.runs || a.label.localeCompare(b.label));
  }, [executions]);

  return (
    <section className="rounded-2xl border border-border/70 bg-card/35 p-3 sm:p-4" aria-label="Model telemetry lab">
      <div className="flex flex-wrap items-center gap-2"><span className="grid size-8 place-items-center rounded-xl border border-primary/20 bg-primary/8"><Icon name="Bot" className="size-4 text-primary" aria-hidden="true" /></span><div className="min-w-0 flex-1"><h2 className="text-sm font-semibold">Model Telemetry Lab</h2><p className="text-[10px] text-muted-foreground">Observed runtime telemetry only. No answer-quality score, benchmark claim, or invented cost estimate.</p></div><span className="rounded-full border border-border bg-background/50 px-2 py-1 text-[9px] text-muted-foreground">{rows.length} model{rows.length === 1 ? "" : "s"}</span></div>
      {rows.length === 0 ? <p className="mt-4 rounded-xl border border-dashed border-border px-3 py-5 text-center text-sm text-muted-foreground">No model-labelled recent executions are available in the bounded window.</p> : <div className="mt-3 overflow-x-auto rounded-xl border border-border/60"><table className="w-full min-w-[720px] border-collapse text-left"><thead className="bg-background/65"><tr className="text-[8px] font-semibold uppercase tracking-wider text-muted-foreground"><th className="px-3 py-2">Model</th><th className="px-3 py-2">Runs</th><th className="px-3 py-2">Completed</th><th className="px-3 py-2">Failed</th><th className="px-3 py-2">Avg duration</th><th className="px-3 py-2">Avg tokens</th><th className="px-3 py-2">Avg tools</th></tr></thead><tbody className="divide-y divide-border/60">{rows.map((row) => <tr key={row.key} className="ab-model-row text-[10px]"><td className="max-w-72 px-3 py-2.5 font-mono font-medium"><span className="block truncate" title={row.label}>{row.label}</span></td><td className="px-3 py-2.5 font-mono tabular-nums">{row.runs}</td><td className="px-3 py-2.5 font-mono tabular-nums">{row.completed}</td><td className="px-3 py-2.5 font-mono tabular-nums">{row.failures}</td><td className="px-3 py-2.5 font-mono tabular-nums">{row.durationKnown > 0 ? formatElapsed(Math.round(row.durationTotal / row.durationKnown)) : "—"}</td><td className="px-3 py-2.5 font-mono tabular-nums">{average(row.tokensTotal, row.tokensKnown)}</td><td className="px-3 py-2.5 font-mono tabular-nums">{average(row.toolsTotal, row.toolsKnown)}</td></tr>)}</tbody></table></div>}
    </section>
  );
}
