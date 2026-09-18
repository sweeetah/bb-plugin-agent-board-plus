import type { CSSProperties } from "react";
import type { BoardSnapshot } from "@/contract/rpc";
import { compactNumber } from "@/lib/board-model";
import { cn } from "@/lib/utils";

function healthFor(pct: number): { label: string; detail: string; tone: string } {
  if (pct >= 90) return { label: "Critical", detail: "Handoff strongly recommended", tone: "text-destructive" };
  if (pct >= 75) return { label: "Heavy", detail: "Consider a fresh handoff soon", tone: "text-orange-600 dark:text-orange-400" };
  if (pct >= 55) return { label: "Loaded", detail: "Context is getting dense", tone: "text-amber-600 dark:text-amber-400" };
  return { label: "Healthy", detail: "Plenty of working context", tone: "text-emerald-600 dark:text-emerald-400" };
}

export function ContextHealthHud({ snapshot }: { snapshot: BoardSnapshot }) {
  const used = snapshot.root.contextWindowUsedTokens;
  const total = snapshot.root.contextWindowTotalTokens;
  if (used == null || total == null || total <= 0) return null;

  const pct = Math.min(100, Math.max(0, Math.round((used / total) * 100)));
  const health = healthFor(pct);
  const goal = snapshot.root.goal;
  const budgetPct =
    goal?.tokenBudget != null && Number.isFinite(goal.tokenBudget) && goal.tokenBudget > 0
      ? Math.min(100, Math.round((goal.tokensUsed / goal.tokenBudget) * 100))
      : null;

  return (
    <section className="ab-context-hud mt-3 grid gap-2 rounded-xl border border-border/70 bg-card/70 p-2.5 sm:grid-cols-[auto_1fr_auto] sm:items-center" aria-label="Context health">
      <div
        className="ab-context-ring grid size-12 shrink-0 place-items-center rounded-full"
        style={{ "--ab-context-pct": `${pct}%` } as CSSProperties}
        aria-label={`Context window ${pct}% used`}
      >
        <div className="grid size-9 place-items-center rounded-full bg-card text-[10px] font-semibold tabular-nums">{pct}%</div>
      </div>

      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <p className={cn("text-xs font-semibold", health.tone)}>{health.label}</p>
          <p className="text-[10px] text-muted-foreground">Context health</p>
        </div>
        <p className="mt-0.5 text-[11px] text-muted-foreground">{health.detail}</p>
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-border/70">
          <div className="ab-context-fill h-full rounded-full" style={{ width: `${pct}%` }} />
        </div>
      </div>

      <div className="flex min-w-0 flex-wrap gap-x-3 gap-y-1 text-[10px] sm:block sm:text-right">
        <p className="font-mono text-foreground/90">{compactNumber(used)} / {compactNumber(total)}</p>
        <p className="text-muted-foreground">context tokens</p>
        {budgetPct !== null ? <p className="mt-1 font-mono text-foreground/80">goal budget {budgetPct}%</p> : null}
      </div>
    </section>
  );
}
