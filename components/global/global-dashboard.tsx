import { useMemo, useState } from "react";
import { useBbNavigate } from "@get-bb/plugin-sdk/app";
import type { AttentionItem, BoardCardSource, GlobalExecution } from "@/contract/rpc";
import { useGlobalDashboard } from "@/hooks/useGlobalDashboard";
import { cardElapsedMs, compactNumber, formatElapsed } from "@/lib/board-model";
import { usePrefersReducedMotion } from "@/components/ui/hooks/use-media-query";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { StatusChip } from "@/components/board/status-chip";
import { LiveIndicator, LiveStrip } from "@/components/board/live-execution-cue";
import { cn } from "@/lib/utils";
import { ExecutionTimelineDialog, timelineTargetForCard } from "@/components/timeline/execution-timeline-dialog";
import { ExecutionReplayDialog } from "@/components/history/execution-replay-dialog";
import { HistoryLab } from "@/components/global/history-lab";
import { ModelEfficiencyLab } from "@/components/global/model-efficiency-lab";
import { GalaxySignalButton } from "@/components/bridge/galaxy-signal-button";

type GlobalView = "mission" | "history" | "models";

function relativeAge(at: number, now: number): string {
  return `${formatElapsed(Math.max(0, now - at))} ago`;
}

function displayMetric(value: number | null): string {
  return value === null ? "—" : compactNumber(value);
}

function sourceLabel(source: BoardCardSource): string {
  return source === "bb" ? "BB" : source === "ollama-fleet" ? "Ollama Fleet" : "Redteam";
}

function GlobalExecutionCard({ execution, now, reducedMotion }: { execution: GlobalExecution; now: number; reducedMotion: boolean }) {
  const navigate = useBbNavigate();
  const card = execution.card;
  const executing = card.status === "running" || card.status === "starting";
  const elapsed = cardElapsedMs(card, now);
  const model = [card.providerLabel ?? card.providerId, card.model].filter(Boolean).join(" · ");
  const timelineTarget = timelineTargetForCard(card, execution.key);
  return (
    <article className={cn("ab-global-execution ab-elevate min-w-0 max-w-full rounded-xl border border-border bg-card/70 p-4", executing ? "ab-elevate-live ab-global-execution-live" : "ab-elevate")} data-global-card="active" data-source={card.source} data-status={card.status} data-live-state={executing ? "executing" : "static"}>
      <div className="flex min-w-0 max-w-full items-start gap-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-border/70 bg-background/60">
          <Icon name={card.source === "redteam" ? "Bug" : "Terminal"} className="size-4 text-muted-foreground" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-start gap-2">
            <h3 className="min-w-0 flex-1 truncate text-sm font-semibold" title={card.title}>{card.title}</h3>
            {executing ? <LiveIndicator reducedMotion={reducedMotion} /> : <StatusChip status={card.status} />}
          </div>
          <p className="mt-0.5 text-[9px] font-semibold uppercase tracking-[0.13em] text-muted-foreground">{sourceLabel(card.source)}</p>
        </div>
      </div>
      {card.phaseTitle !== null || model !== "" ? <p data-part="execution-model" className="mt-2 min-w-0 max-w-full line-clamp-2 text-xs text-muted-foreground [overflow-wrap:anywhere]">{card.phaseTitle !== null ? <span className="text-foreground/90">{card.phaseTitle}</span> : null}{card.phaseTitle !== null && model !== "" ? <span aria-hidden="true"> · </span> : null}{model !== "" ? <span className="font-mono">{model}</span> : null}</p> : null}
      {card.serverName ? <p className="mt-1 min-w-0 max-w-full truncate text-xs text-muted-foreground">{card.serverName}</p> : null}

      {(execution.delegatedWorkers?.length ?? 0) > 0 ? (
        <div data-part="delegated-workers" className="mt-3 min-w-0 max-w-full space-y-1 overflow-hidden rounded-lg border border-border/60 bg-background/45 p-2">
          <p className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">Handoffs · {execution.activeDelegatedWorkerCount ?? 0} active</p>
          {execution.delegatedWorkers!.slice(0, 4).map((worker) => {
            const live = worker.status === "running" || worker.status === "starting";
            return <div key={worker.key} data-fleet-worker={worker.jobId} className="flex min-w-0 max-w-full items-center gap-1.5 text-[10px]"><span className={cn("ab-handoff-arrow", live && "ab-handoff-arrow-live")} aria-hidden="true">→</span><span className="min-w-0 flex-1 line-clamp-1 [overflow-wrap:anywhere]"><span className="font-mono">{worker.model ?? "Selecting model"}</span> · {worker.title}{worker.serverName ? <span className="text-muted-foreground"> · {worker.serverName}</span> : null}</span><StatusChip status={worker.status} /></div>;
          })}
          {(execution.delegatedWorkerCount ?? 0) > 4 ? <p className="text-[9px] text-muted-foreground">+{execution.delegatedWorkerCount! - 4} more</p> : null}
        </div>
      ) : null}

      {card.latestPublicUpdate != null ? <p data-part="public-update" className="mt-2 min-w-0 max-w-full line-clamp-3 text-xs text-foreground/80 [overflow-wrap:anywhere]" title={card.latestPublicUpdate}>{card.latestPublicUpdate}</p> : null}
      {card.activity !== null ? <p key={card.activity.text} data-part="execution-activity" className={cn("mt-2 min-w-0 max-w-full line-clamp-2 text-xs [overflow-wrap:anywhere]", executing && !reducedMotion && "ab-activity-in")} title={card.activity.text}>{card.activity.text}</p> : card.waitingOn !== null ? <p className="mt-2 min-w-0 max-w-full text-xs text-muted-foreground [overflow-wrap:anywhere]">{card.waitingOn}</p> : null}
      {executing ? <div className="mt-3 min-w-0 max-w-full"><LiveStrip identity={execution.key} reducedMotion={reducedMotion} /></div> : null}
      <div data-part="card-actions" className="mt-3 flex min-w-0 max-w-full flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-muted-foreground">
        {elapsed !== null ? <span className="font-mono">{formatElapsed(elapsed)}</span> : null}
        {execution.activeChildCount > 0 ? <span>{execution.activeChildCount} active child{execution.activeChildCount === 1 ? "" : "ren"}</span> : null}
        {execution.childCount > 0 && execution.activeChildCount === 0 ? <span>{execution.childCount} child{execution.childCount === 1 ? "" : "ren"}</span> : null}
        {card.toolCalls !== null ? <span>{card.toolCalls} tools</span> : null}
        {card.tokens !== null ? <span>{card.tokens.toLocaleString()} tok</span> : null}
        <span className="flex-1" />
        {card.threadId !== null ? <Button variant="ghost" size="sm" className="h-7 px-2 text-[11px]" onClick={() => navigate.toThread(card.threadId!)} aria-label={`Open ${card.title}`}>Open</Button> : null}
        {timelineTarget !== null ? <ExecutionTimelineDialog target={timelineTarget} /> : null}
        {timelineTarget !== null ? <ExecutionReplayDialog target={timelineTarget} /> : null}
        <GalaxySignalButton executionKey={execution.key} card={card} projectId={execution.projectId} />
      </div>
    </article>
  );
}

const ATTENTION_LABEL: Record<AttentionItem["type"], string> = {
  "action-required": "Action required",
  failed: "Failed",
  waiting: "Waiting",
  interrupted: "Interrupted",
  warning: "Warning",
};

function attentionPriority(item: AttentionItem): number {
  switch (item.type) {
    case "action-required": return 0;
    case "failed": return 1;
    case "waiting": return 2;
    case "interrupted": return 3;
    default: return 4;
  }
}

function AttentionCard({ item, now, onDismiss }: { item: AttentionItem; now: number; onDismiss: (item: AttentionItem) => void }) {
  const navigate = useBbNavigate();
  const destructive = item.type === "failed";
  const actionable = item.type === "action-required" || item.type === "waiting";
  return (
    <article className={cn("ab-needs-you-card ab-elevate-attention min-w-0 max-w-full rounded-xl border bg-card/75 p-3.5", destructive ? "border-destructive/40 ab-wash-fail" : actionable ? "border-amber-500/45" : "border-border/70")} data-global-card="attention" data-attention-type={item.type}>
      <div className="flex min-w-0 max-w-full items-start gap-2.5">
        <span className={cn("grid size-8 shrink-0 place-items-center rounded-lg", destructive ? "bg-destructive/10" : "bg-amber-500/10")}><Icon name={destructive ? "AlertCircle" : "AlertTriangle"} className={cn("size-4", destructive ? "text-destructive" : "text-amber-600 dark:text-amber-400")} aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1"><h3 data-part="attention-title" className="min-w-0 max-w-full flex-[1_1_12rem] text-sm font-semibold [overflow-wrap:anywhere]">{item.title}</h3><span className={cn("shrink-0 rounded-full px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wider", destructive ? "bg-destructive/10 text-destructive" : "bg-amber-500/10 text-amber-700 dark:text-amber-300")}>{ATTENTION_LABEL[item.type]}</span></div>
          <p data-part="attention-message" className="mt-1 min-w-0 max-w-full line-clamp-3 text-xs leading-5 text-muted-foreground [overflow-wrap:anywhere]">{item.message}</p>
          <p className="mt-1.5 min-w-0 max-w-full text-[10px] text-muted-foreground [overflow-wrap:anywhere]">{item.type === "action-required" || item.type === "waiting" ? `Waiting ${formatElapsed(now - item.firstObservedAt)}` : relativeAge(item.updatedAt, now)}<span aria-hidden="true"> · </span>{sourceLabel(item.source)}</p>
        </div>
        <div data-part="card-actions" className="flex max-w-full shrink-0 flex-col gap-1">
          {item.threadId !== null ? <Button variant={actionable ? "outline" : "ghost"} size="sm" className="h-7 px-2 text-[10px]" onClick={() => navigate.toThread(item.threadId!)} aria-label={`Open ${item.title}`}>{actionable ? "Respond" : "Open"}</Button> : null}
          <span title="Hide from Needs You (presentation only; reappears when the condition changes)">
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-[10px] text-muted-foreground"
              onClick={() => onDismiss(item)}
              aria-label={`Dismiss ${item.title}`}
            >
              Dismiss
            </Button>
          </span>
        </div>
      </div>
    </article>
  );
}

function RecentRow({ execution, now }: { execution: GlobalExecution; now: number }) {
  const navigate = useBbNavigate();
  const card = execution.card;
  const elapsed = cardElapsedMs(card, now);
  const finishedAt = card.completedAt ?? execution.updatedAt;
  const timelineTarget = timelineTargetForCard(card, execution.key);
  return (
    <article className="ab-global-output ab-elevate flex min-w-0 max-w-full items-start gap-3 rounded-xl border border-border/70 bg-card/55 px-3 py-3" data-global-card="recent" data-source={card.source} data-status={card.status}>
      <Icon name={card.status === "failed" ? "AlertCircle" : card.status === "interrupted" ? "AlertTriangle" : "CircleCheck"} className={cn("mt-0.5 size-4 shrink-0", card.status === "failed" ? "text-destructive" : card.status === "interrupted" ? "text-orange-600 dark:text-orange-400" : "text-emerald-600 dark:text-emerald-400")} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2"><h3 data-part="recent-title" className="min-w-0 flex-1 truncate text-sm font-medium">{card.title}</h3><span className="shrink-0 text-[9px] uppercase tracking-wider text-muted-foreground">{sourceLabel(card.source)}</span></div>
        <p data-part="recent-metadata" className="mt-0.5 min-w-0 max-w-full line-clamp-2 text-[10px] text-muted-foreground [overflow-wrap:anywhere]">{elapsed !== null ? formatElapsed(elapsed) : card.status}{card.model !== null ? <> · <span className="font-mono">{card.model}</span></> : null}<> · {relativeAge(finishedAt, now)}</></p>
        {card.errorPreview !== null || card.outputPreview !== null ? <p data-part="recent-summary" className={cn("mt-1 min-w-0 max-w-full line-clamp-2 text-xs leading-5 [overflow-wrap:anywhere]", card.errorPreview !== null ? "text-destructive" : "text-muted-foreground")}>{card.errorPreview ?? card.outputPreview}</p> : null}
      </div>
      <div data-part="card-actions" className="flex max-w-full shrink-0 flex-col gap-1 sm:flex-row">{card.threadId !== null ? <Button variant="ghost" size="sm" className="h-7 px-2 text-[11px]" onClick={() => navigate.toThread(card.threadId!)} aria-label={`Open ${card.title}`}>Open</Button> : null}{timelineTarget !== null ? <ExecutionTimelineDialog target={timelineTarget} /> : null}{timelineTarget !== null ? <ExecutionReplayDialog target={timelineTarget} /> : null}<GalaxySignalButton executionKey={execution.key} card={card} projectId={execution.projectId} /></div>
    </article>
  );
}

export function GlobalDashboard() {
  const { snapshot, loading, refreshing, error, tick, refetch, dismissAttention, clearDismissedAttentions } = useGlobalDashboard();
  const reducedMotion = usePrefersReducedMotion();
  const [view, setView] = useState<GlobalView>("mission");
  const [query, setQuery] = useState("");
  const now = useMemo(() => Date.now(), [tick]); // eslint-disable-line react-hooks/exhaustive-deps

  const normalizedQuery = query.trim().toLowerCase();
  // Memoized together on the data + lens, not on `tick`: the 1s clock re-renders
  // this component, and fresh array identities here would re-fire the Lab
  // effects downstream (resetting the user's compare selection every second).
  const { filteredActive, filteredRecent, labExecutions } = useMemo(() => {
    const matchesExecution = (execution: GlobalExecution) => {
      if (normalizedQuery === "") return true;
      const haystack = [execution.card.title, execution.card.model, execution.card.phaseTitle, execution.card.providerLabel, execution.card.providerId, execution.card.serverName, sourceLabel(execution.card.source)]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    };
    const active = snapshot?.active.filter(matchesExecution) ?? [];
    const recent = snapshot?.recent.filter(matchesExecution) ?? [];
    const seen = new Set<string>();
    const combined: GlobalExecution[] = [];
    for (const execution of [...active, ...recent]) {
      if (seen.has(execution.key)) continue;
      seen.add(execution.key);
      combined.push(execution);
    }
    return { filteredActive: active, filteredRecent: recent, labExecutions: combined };
  }, [snapshot, normalizedQuery]);
  const sortedAttention = useMemo(() => [...(snapshot?.attention ?? [])].sort((a, b) => attentionPriority(a) - attentionPriority(b) || a.firstObservedAt - b.firstObservedAt), [snapshot]);

  const telemetry = useMemo(() => {
    const executions = [...(snapshot?.active ?? []), ...(snapshot?.recent ?? [])];
    // Prefer root/isRoot cards and dedupe by threadId so parent+child pairs don't inflate totals.
    const seenThreads = new Set<string>();
    const preferred: typeof executions = [];
    for (const execution of executions) {
      const card = execution.card;
      const threadKey = card.threadId ?? execution.key;
      if (seenThreads.has(threadKey)) continue;
      // Skip non-root BB cards when a root for the same thread already exists in the pool.
      if (card.source === "bb" && card.kind === "thread" && card.isRoot === false) {
        const hasRoot = executions.some(
          (candidate) =>
            candidate.card.source === "bb"
            && candidate.card.kind === "thread"
            && candidate.card.isRoot
            && (candidate.card.threadId === card.parentThreadId || candidate.key === `bb:${card.parentThreadId}`),
        );
        if (hasRoot) continue;
      }
      seenThreads.add(threadKey);
      preferred.push(execution);
    }
    const knownTokens = preferred.map((execution) => execution.card.tokens).filter((value): value is number => value !== null);
    const knownTools = preferred.map((execution) => execution.card.toolCalls).filter((value): value is number => value !== null);
    return {
      tokens: knownTokens.length > 0 ? knownTokens.reduce((sum, value) => sum + value, 0) : null,
      tools: knownTools.length > 0 ? knownTools.reduce((sum, value) => sum + value, 0) : null,
      models: new Set(executions.map((execution) => execution.card.model).filter(Boolean)).size,
      delegated: (snapshot?.active ?? []).reduce((sum, execution) => sum + (execution.activeDelegatedWorkerCount ?? execution.activeChildCount), 0),
    };
  }, [snapshot]);

  const viewMeta: Record<GlobalView, { title: string; description: string }> = {
    mission: { title: "Mission Control", description: "Global BB operations, handoffs, outputs and intervention queue." },
    history: { title: "History Lab", description: "Replay and compare the bounded executions Agent Board can actually observe." },
    models: { title: "Model Lab", description: "Runtime telemetry by model — measurable behavior without pretending to score answer quality." },
  };

  return (
    <main className="ab-global-dashboard ab-global-mission h-full min-h-0 w-full min-w-0 max-w-full overflow-y-auto bg-background" data-global-dashboard="" data-motion={reducedMotion ? "reduced" : "full"} data-global-view={view}>
      <div className="mx-auto w-full min-w-0 max-w-6xl p-3 sm:p-5 lg:p-6">
        <header className="flex min-w-0 max-w-full flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="ab-mission-mark grid size-8 place-items-center rounded-xl border border-primary/20 bg-primary/8"><Icon name={view === "models" ? "Bot" : "ListTodo"} className="size-4 text-primary" aria-hidden="true" /></span>
              <div>
                <div className="flex items-center gap-2"><h1 className="text-lg font-semibold">{viewMeta[view].title}</h1>{snapshot !== null && snapshot.counts.active > 0 ? <span className="inline-flex items-center gap-1 text-[9px] font-semibold uppercase tracking-wider text-primary"><span className={cn("size-1.5 rounded-full bg-primary", !reducedMotion && "ab-live-dot")} aria-hidden="true" />{snapshot.counts.active} live</span> : null}</div>
                <p className="text-[11px] text-muted-foreground">{viewMeta[view].description}</p>
              </div>
            </div>
          </div>
        </header>

        <nav className="ab-global-tabs mt-4 flex flex-wrap items-center gap-1 rounded-xl border border-border/60 bg-card/35 p-1" role="tablist" aria-label="Mission Control views">
          {(["mission", "history", "models"] as GlobalView[]).map((candidate) => (
            <button
              type="button"
              key={candidate}
              role="tab"
              aria-selected={view === candidate}
              className={cn("ab-global-tab", view === candidate && "ab-global-tab-active")}
              onClick={() => setView(candidate)}
            >
              {candidate === "mission" ? "Mission" : candidate === "history" ? "History" : "Models"}
            </button>
          ))}
          <span className="flex-1" />
          <label className="ab-execution-search flex min-w-[12rem] max-w-full flex-[0_1_19rem] items-center gap-1.5 rounded-lg border border-border/60 bg-background/55 px-2"><Icon name="Search" className="size-2.5 text-muted-foreground" aria-hidden="true" /><span className="sr-only">Search executions</span><input value={query} onChange={(event) => setQuery(event.currentTarget.value)} className="h-7 min-w-0 flex-1 border-0 bg-transparent text-[10px] text-foreground outline-none placeholder:text-muted-foreground" placeholder="Search title, model, source…" /></label>
        </nav>

        {snapshot !== null ? <>
          <section aria-label="Operational summary" className="mt-3 grid min-w-0 max-w-full grid-cols-2 gap-2 sm:grid-cols-4">{[["Active", snapshot.counts.active], ["Waiting", snapshot.counts.waiting], ["Needs you", snapshot.counts.attention], ["Outputs", snapshot.counts.recent]].map(([label, value]) => <div key={label} className="ab-summary-card min-w-0 rounded-xl border border-border/70 bg-card/55 px-3 py-2.5"><p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">{label}</p><p className="mt-0.5 text-xl font-semibold tabular-nums">{value}</p></div>)}</section>
          <section aria-label="Global telemetry" className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">{[["Observed tokens", displayMetric(telemetry.tokens)], ["Tool calls", displayMetric(telemetry.tools)], ["Models", telemetry.models > 0 ? telemetry.models : "—"], ["Active handoffs", telemetry.delegated]].map(([label, value]) => <div key={label} className="ab-mini-telemetry rounded-lg border border-border/60 bg-background/45 px-3 py-2"><p className="text-[8px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</p><p className="mt-0.5 font-mono text-sm font-semibold tabular-nums">{value}</p></div>)}</section>
        </> : null}

        {error !== null ? <div role="alert" className="mt-4 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">Could not refresh the global dashboard: {error}<Button variant="outline" size="sm" className="ml-3" disabled={refreshing} onClick={() => refetch({ fresh: true })}><Icon name="RotateCcw" className={cn("mr-1.5 size-3.5", refreshing && "animate-spin")} aria-hidden="true" />Retry</Button></div> : null}
        {loading && snapshot === null ? <div className="grid min-h-64 place-items-center text-sm text-muted-foreground"><span className="flex items-center gap-2"><Icon name="Loading" className="size-4 animate-spin" aria-hidden="true" />Loading operations…</span></div> : null}

        {snapshot !== null && view === "mission" ? <div className="mt-5 min-w-0 max-w-full space-y-6 ab-view-enter">
          <section aria-labelledby="attention-heading" className="ab-needs-you min-w-0 max-w-full rounded-2xl border border-amber-500/20 bg-amber-500/[0.025] p-3 sm:p-4">
            <div className="mb-3 flex min-w-0 max-w-full flex-wrap items-center gap-2"><span className="grid size-7 place-items-center rounded-lg bg-amber-500/10"><Icon name="AlertTriangle" className="size-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" /></span><div className="min-w-0 flex-1"><div className="flex items-center gap-2"><h2 id="attention-heading" className="text-sm font-semibold">Needs You</h2>{snapshot.counts.attention > 0 ? <span className="rounded-full bg-amber-500/15 px-1.5 text-[9px] font-semibold text-amber-700 dark:text-amber-300">{snapshot.counts.attention}</span> : null}</div><p className="text-[10px] text-muted-foreground">Approvals, questions, waits and failures that need human intervention.</p></div>{snapshot.dismissedCount > 0 ? <Button variant="ghost" size="sm" className="h-6 px-2 text-[10px]" onClick={() => void clearDismissedAttentions()}>Clear dismissed ({snapshot.dismissedCount})</Button> : null}</div>
            {sortedAttention.length > 0 ? <div data-global-grid="attention" className="grid min-w-0 max-w-full grid-cols-[minmax(0,1fr)] gap-2 lg:grid-cols-2">{sortedAttention.map((item) => <AttentionCard key={item.id} item={item} now={now} onDismiss={(dismissed) => void dismissAttention(dismissed)} />)}</div> : <p className="min-w-0 max-w-full rounded-xl border border-dashed border-border bg-background/35 px-3 py-5 text-center text-sm text-muted-foreground">{snapshot.dismissedCount > 0 ? "No open items — dismissed conditions stay hidden until they change." : "Nothing currently requires you. The swarm is behaving. ✨"}</p>}
          </section>

          <section aria-labelledby="active-heading" className="min-w-0 max-w-full"><div className="mb-2 flex items-center gap-2"><h2 id="active-heading" className="text-xs font-semibold uppercase tracking-wider">Active missions</h2><span className="text-[10px] text-muted-foreground">{filteredActive.length}</span></div>{filteredActive.length > 0 ? <div data-global-grid="active" className="grid min-w-0 max-w-full grid-cols-[minmax(0,1fr)] gap-3 md:grid-cols-[repeat(2,minmax(0,1fr))]">{filteredActive.map((execution) => <GlobalExecutionCard key={execution.key} execution={execution} now={now} reducedMotion={reducedMotion} />)}</div> : <p className="min-w-0 max-w-full rounded-xl border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground">No active executions match this lens.</p>}</section>

          <section aria-labelledby="recent-heading" className="ab-global-output-dock min-w-0 max-w-full rounded-2xl border border-border/70 bg-card/25 p-3 sm:p-4"><div className="mb-2 flex items-center gap-2"><Icon name="CircleCheck" className="size-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" /><h2 id="recent-heading" className="text-xs font-semibold uppercase tracking-wider">Output dock</h2><span className="text-[10px] text-muted-foreground">{filteredRecent.length}</span></div>{filteredRecent.length > 0 ? <div data-global-grid="recent" className="grid min-w-0 max-w-full grid-cols-[minmax(0,1fr)] gap-2">{filteredRecent.map((execution) => <RecentRow key={execution.key} execution={execution} now={now} />)}</div> : <p className="text-sm text-muted-foreground">No recent outputs match this lens in the bounded window.</p>}</section>

          {snapshot.unavailableSources.length > 0 ? <p className="text-[11px] text-muted-foreground">Temporarily unavailable: {snapshot.unavailableSources.map(sourceLabel).join(", ")}. Available sources remain live.</p> : null}
          {snapshot.partial ? <p className="text-[11px] italic text-muted-foreground">The global view is bounded; older or excess executions are not shown.</p> : null}
        </div> : null}

        {snapshot !== null && view === "history" ? <div className="mt-5 ab-view-enter"><HistoryLab executions={labExecutions} /></div> : null}
        {snapshot !== null && view === "models" ? <div className="mt-5 ab-view-enter"><ModelEfficiencyLab executions={labExecutions} /></div> : null}
      </div>
    </main>
  );
}
