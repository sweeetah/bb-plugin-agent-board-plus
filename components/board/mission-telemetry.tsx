import type { BoardSnapshot } from "@/contract/rpc";
import { compactNumber } from "@/lib/board-model";

/** Prefer thread session totals; otherwise sum cards that actually reported a value. */
function aggregateKnown(
  cards: BoardSnapshot["cards"],
  field: "tokens" | "toolCalls",
): number | null {
  // Prefer the root thread's session total — summing every observed child thread
  // double-counts nested executions that each report their own usage events.
  const root = cards.find((card) => card.kind === "thread" && card.isRoot && card[field] !== null);
  if (root) return root[field] as number;
  const threads = cards.filter((card) => card.kind === "thread" && card[field] !== null);
  const pool = threads.length > 0 ? threads : cards.filter((card) => card[field] !== null);
  if (pool.length === 0) return null;
  // Deduplicate by threadId when summing non-root thread cards.
  if (threads.length > 0) {
    const seen = new Set<string>();
    let sum = 0;
    for (const card of threads) {
      const id = card.threadId ?? card.key;
      if (seen.has(id)) continue;
      seen.add(id);
      sum += card[field] as number;
    }
    return sum;
  }
  return pool.reduce((sum, card) => sum + (card[field] as number), 0);
}

function display(value: number | null): string {
  return value === null ? "—" : compactNumber(value);
}

export function MissionTelemetry({ snapshot }: { snapshot: BoardSnapshot }) {
  const visibleTokens = aggregateKnown(snapshot.cards, "tokens");
  const visibleTools = aggregateKnown(snapshot.cards, "toolCalls");
  const contextUsed = snapshot.root.contextWindowUsedTokens;
  const models = new Set(snapshot.cards.map((card) => card.model).filter((model): model is string => Boolean(model))).size;
  const stats = [
    {
      label: "Observed tokens",
      value: display(visibleTokens),
      hint: visibleTokens === null ? "no tokenUsage events in this snapshot" : "from BB tokenUsage events",
    },
    {
      label: "Tool calls",
      value: display(visibleTools),
      hint: visibleTools === null ? "no observed tool/work rows yet" : "from BB timeline work items",
    },
    {
      label: "Context used",
      value: display(contextUsed),
      hint: contextUsed === null ? "context window not reported" : "current context window fill",
    },
    {
      label: "Models",
      value: models > 0 ? models.toLocaleString() : "—",
      hint: "currently observed",
    },
  ];

  return (
    <section className="grid grid-cols-2 gap-2 lg:grid-cols-4" aria-label="Mission telemetry">
      {stats.map((stat) => (
        <div key={stat.label} className="ab-telemetry-card rounded-xl border border-border/70 bg-card/55 px-3 py-2.5">
          <p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">{stat.label}</p>
          <p className="mt-0.5 font-mono text-base font-semibold tabular-nums">{stat.value}</p>
          <p className="mt-0.5 truncate text-[9px] text-muted-foreground/80" title={stat.hint}>{stat.hint}</p>
        </div>
      ))}
    </section>
  );
}
