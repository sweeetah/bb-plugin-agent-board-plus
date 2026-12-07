import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import type { PauseMode, PauseStatus } from "../contract/rpc";

const KEY = "global-pause-v1";
/** How long agents get to reach a safe point and write a resume note before a hard stop. */
export const GRACE_MS = 3 * 60_000;
/** Resume notes live in each thread's own BB storage, one file per pause. */
export const RESUME_DIR = "agent-board-resume";
/** Marker on our own checkpoint/resume sends so the admission gate lets them through. */
const SUBMISSION_MARKER = "agentBoardPause";

const sessionSchema = z.object({
  paused: z.boolean(),
  targets: z.array(z.string()).max(2000),
  // Graceful-pause fields are optional so a v1 record from an older build still parses.
  pauseId: z.string().max(64).nullish(),
  deadline: z.number().nullish(),
  asked: z.array(z.string()).max(2000).optional(),
  checkpoints: z.record(z.string(), z.string()).optional(),
});
type Session = z.infer<typeof sessionSchema>;
const live = (status: string) => ["active", "starting", "stopping"].includes(status);
type ThreadRow = Awaited<ReturnType<BbPluginApi["sdk"]["threads"]["list"]>>[number];

const newPauseId = (now: number) => new Date(now).toISOString().replace(/[:.]/g, "-").slice(0, 19);

export function checkpointPrompt(notePath: string, minutes: number) {
  return [
    "⏸ Agent Board · Pause all (graceful). The user is pausing every BB agent and will resume later.",
    "",
    "1. Do NOT start any new step. Only bring the action already in progress to a safe, consistent state: no half-written files, no build/migration/install left mid-way. Do not commit, push, deploy or message anyone just to wrap up.",
    `2. Write a resume note to \`${notePath}\` (create the folder if needed; it is in your thread storage, $BB_THREAD_STORAGE). Make it self-contained so a fresh session could continue from it alone:`,
    "   - Paused at (timestamp) and original goal / scope, in one or two lines",
    "   - Done so far (verified vs. unverified)",
    "   - Exact stopping point: what was in progress and its current state",
    "   - Next steps, ordered",
    "   - Key files and paths (absolute)",
    "   - Commands to re-run or verify",
    "   - Open questions, decisions pending, risks, gotchas",
    "   - Background processes/servers you started, and whether you stopped them",
    "   If your task was already fully complete, skip the note and just say so.",
    "3. Stop background processes you started when that is safe, then end your turn with a one-line confirmation.",
    "",
    `You have about ${minutes} minute${minutes === 1 ? "" : "s"} before a hard stop. Be brief.`,
  ].join("\n");
}

export function resumePrompt(notePath: string | null) {
  return notePath
    ? `▶ Agent Board · Resume all. You were paused gracefully. First read your resume note at \`${notePath}\`, re-check the current state of the files and processes it mentions (things may have changed), then continue from the listed next steps, preserving the original scope. Resume any paused goal if applicable.`
    : "Resume the work interrupted by Agent Board Pause all. Continue from the existing conversation and saved workspace, preserving the original scope. Resume any paused goal if applicable.";
}

/** Graceful pause: ask every live agent to checkpoint into a resume note, gate
 * new turns, hard-stop only stragglers after the grace period. No AI
 * inference: readiness comes only from fresh SDK state, including hidden work. */
export class PauseControl {
  private session: Session = { paused: false, targets: [] };
  private stopping = new Set<string>();
  private asking = new Set<string>();
  private errors = new Map<string, string>();
  private resuming = false;
  private tail: Promise<unknown> = Promise.resolve();
  private disposed = false;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private bb: BbPluginApi,
    private backgroundBlockers: () => Promise<string[]>,
    private graceMs = GRACE_MS,
    private now: () => number = Date.now,
  ) {}

  async init() {
    const stored = await this.bb.storage.kv.get<unknown>(KEY);
    if (stored !== undefined) this.session = sessionSchema.parse(stored);
    this.bb.experimental_hooks.on("message.dispatch", (ctx) => {
      if (!this.session.paused) return { action: "proceed" };
      const data = ctx.experimental_submission?.data;
      // Our own checkpoint request must reach the agent while the gate is shut.
      if (data && typeof data === "object" && !Array.isArray(data) && SUBMISSION_MARKER in data) return { action: "proceed" };
      return { action: "wait", reason: "Agent Board: all agents paused. Use Resume all on the Agent Board." };
    });
    this.armTimer();
  }

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const result = this.tail.then(fn);
    this.tail = result.catch(() => undefined);
    return result;
  }

  private async save(next: Session) {
    // Gate synchronously before awaiting durable storage; roll back on failure.
    const previous = this.session;
    this.session = next;
    try { await this.bb.storage.kv.set(KEY, next); }
    catch (error) { this.session = previous; throw error; }
  }

  private wrapping() {
    return this.session.paused && typeof this.session.deadline === "number" && this.now() < this.session.deadline;
  }

  /** Server-side deadline so stragglers get stopped even if no board is open. */
  private armTimer() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.disposed || !this.wrapping()) return;
    const wait = Math.max(0, (this.session.deadline ?? 0) - this.now()) + 250;
    this.timer = setTimeout(() => { this.timer = null; void this.status().catch(() => undefined); }, wait);
  }

  private async threads() {
    const rows: ThreadRow[] = [];
    for (let offset = 0; offset < 10000; offset += 100) {
      const page = await this.bb.sdk.threads.list({ includeHidden: true, archived: false, limit: 100, offset });
      rows.push(...page);
      if (page.length < 100) return rows;
    }
    throw new Error("Too many threads to verify shutdown readiness.");
  }

  private stop(threadId: string) {
    if (this.stopping.has(threadId) || this.disposed) return;
    this.stopping.add(threadId);
    this.errors.delete(threadId);
    // RPC returns promptly; a slow interrupt must remain visible as Pausing.
    void this.bb.sdk.threads.stop({ threadId }).catch((error: unknown) => {
      this.errors.set(threadId, `Could not pause ${threadId}: ${String(error)}`);
    }).finally(() => this.stopping.delete(threadId));
  }

  private async notePath(threadId: string) {
    const file = `${RESUME_DIR}/${this.session.pauseId}.md`;
    try {
      const { storageRootPath } = await this.bb.sdk.threads.storageLocation({ threadId });
      return `${storageRootPath.replace(/\/+$/, "")}/${file}`;
    } catch { return `$BB_THREAD_STORAGE/${file}`; }
  }

  /** Steer the running turn: finish safely, write the note, end the turn. */
  private async ask(threadId: string) {
    if (this.asking.has(threadId) || this.disposed) return;
    this.asking.add(threadId);
    try {
      const minutes = Math.max(1, Math.round(((this.session.deadline ?? this.now()) - this.now()) / 60_000));
      const text = checkpointPrompt(await this.notePath(threadId), minutes);
      await this.bb.sdk.threads.send({ threadId, mode: "steer-if-active",
        pluginSubmission: { pluginId: "agent-board", data: { [SUBMISSION_MARKER]: this.session.pauseId ?? "" } },
        input: [{ type: "text", mentions: [], text }] });
      await this.save({ ...this.session, asked: [...new Set([...(this.session.asked ?? []), threadId])] });
    } catch (error) {
      // Could not ask politely: fall back to a native stop so the pause still completes.
      this.errors.set(threadId, `Could not ask ${threadId} to checkpoint (${String(error)}); stopping it instead.`);
      this.stop(threadId);
    } finally { this.asking.delete(threadId); }
  }

  /** Record resume notes written by agents that have gone quiet. */
  private async collectCheckpoints(quiet: string[]) {
    const known = this.session.checkpoints ?? {};
    const found: Record<string, string> = {};
    for (const threadId of quiet) {
      if (known[threadId]) continue;
      try {
        const { files } = await this.bb.sdk.threads.storageFiles({ threadId, query: this.session.pauseId ?? RESUME_DIR, limit: "20" });
        const hit = files.find((file) => file.path.includes(RESUME_DIR) && file.name === `${this.session.pauseId}.md`);
        if (hit) {
          const { storageRootPath } = await this.bb.sdk.threads.storageLocation({ threadId }).catch(() => ({ storageRootPath: "" }));
          found[threadId] = hit.path.startsWith("/") || !storageRootPath ? hit.path : `${storageRootPath.replace(/\/+$/, "")}/${hit.path}`;
        }
      } catch { /* note detection is best effort; resume falls back to the generic prompt */ }
    }
    if (Object.keys(found).length) await this.save({ ...this.session, checkpoints: { ...known, ...found } });
  }

  pause(mode: PauseMode = "graceful") {
    return this.serial(async () => {
      const now = this.now();
      const fresh = !this.session.paused;
      // Persist the gate first, so queued turns cannot replace interrupted work.
      await this.save({
        ...this.session,
        paused: true,
        pauseId: fresh || !this.session.pauseId ? newPauseId(now) : this.session.pauseId,
        // "now" (or Retry / Stop now) collapses the grace window into a hard stop.
        deadline: mode === "now" ? now : fresh ? now + this.graceMs : this.session.deadline ?? now,
        asked: fresh ? [] : this.session.asked ?? [],
        checkpoints: fresh ? {} : this.session.checkpoints ?? {},
      });
      this.errors.clear();
      this.armTimer();
      return this.inspect(true);
    });
  }

  status() { return this.serial(() => this.inspect(false)); }

  private async inspect(retry: boolean): Promise<PauseStatus> {
    const rows = await this.threads();
    const active = rows.filter((row) => live(row.status) || live(row.runtime.displayStatus) || Object.values(row.activity ?? {}).some((count) => count > 0));
    const checkpointed = Object.keys(this.session.checkpoints ?? {}).length;
    const base = { checkpointed, deadline: null as number | null, pauseId: this.session.pauseId ?? null };
    if (!this.session.paused) return {
      ...base, paused: false, phase: this.resuming ? "resuming" : "running",
      remaining: active.length, saved: this.session.targets.length, readyToClose: false, issues: [...this.errors.values()],
    };
    // Catch already-admitted turns, late child starts and an explicit Send-now
    // override. Never rely on the bounded dashboard to enumerate BB agents.
    const targets = [...new Set([...this.session.targets, ...active.map((row) => row.id)])];
    if (targets.length !== this.session.targets.length) await this.save({ ...this.session, targets });
    const wrapping = this.wrapping();
    const asked = new Set(this.session.asked ?? []);
    for (const row of active) {
      if (wrapping) { if (!asked.has(row.id)) await this.ask(row.id); }
      else if (retry || !this.errors.has(row.id)) this.stop(row.id);
    }
    await this.collectCheckpoints([...asked].filter((id) => !active.some((work) => work.id === id)));
    const issues: string[] = [];
    for (const row of rows.filter((row) => targets.includes(row.id))) {
      if (!active.some((work) => work.id === row.id) && !this.stopping.has(row.id)) this.errors.delete(row.id);
    }
    issues.push(...this.errors.values());
    // Optional adapters and detached background work have no native thread stop
    // contract. Show blockers instead of promising the whole app is quiescent.
    // While agents are still wrapping up they may be stopping these themselves.
    if (!wrapping) try {
      issues.push(...await this.backgroundBlockers());
      for (const threadId of targets) {
        const timeline = await this.bb.sdk.threads.timeline({ threadId });
        if (timeline.activeBackgroundCommands.length || timeline.activeWorkflows.length) {
          issues.push(`${threadId}: background work is still active.`);
        }
      }
    } catch (error) { issues.push(`Cannot verify background work: ${String(error)}`); }
    // Recheck canonical counts after the paginated scan: a late admission or
    // changing pagination order must not produce a false zero.
    const [runningNow, stoppingNow] = await Promise.all([
      this.bb.sdk.threads.listRunning(),
      this.bb.sdk.threads.count({ status: "stopping" }),
    ]);
    const remaining = Math.max(active.length, this.stopping.size, runningNow.length, stoppingNow.total);
    const done = { ...base, checkpointed: Object.keys(this.session.checkpoints ?? {}).length };
    if (wrapping && remaining > 0) return { ...done, paused: true, phase: "wrapping",
      deadline: this.session.deadline ?? null, remaining, saved: targets.length, readyToClose: false, issues };
    const readyToClose = remaining === 0 && issues.length === 0;
    return { ...done, paused: true, phase: issues.length ? "blocked" : readyToClose ? "paused" : "pausing",
      remaining, saved: targets.length, readyToClose, issues };
  }

  resume() {
    return this.serial(async () => {
      this.resuming = true;
      try {
        // A still-running stop could otherwise interrupt the resumed turn.
        const before = await this.inspect(false);
        if ((this.session.paused && before.remaining > 0) || this.stopping.size > 0) throw new Error("Wait for agents to finish pausing before resuming.");
        const targets = [...this.session.targets];
        const notes = { ...(this.session.checkpoints ?? {}) };
        const failures: string[] = [];
        await this.save({ ...this.session, paused: false, deadline: null, targets });
        this.armTimer();
        for (const threadId of targets) {
          try {
            const thread = await this.bb.sdk.threads.get({ threadId });
            if (!thread.archivedAt && !live(thread.status)) {
              const note = notes[threadId] ?? null;
              let send = note !== null;
              if (!send) {
                const timeline = await this.bb.sdk.threads.timeline({ threadId });
                const last = timeline.rows.filter((row) => row.kind === "turn").at(-1);
                // Only a turn that finished on its own is done: work that completed while
                // the stop was travelling, or an asked agent that ended its turn saying the
                // task was complete. Being asked is not enough: an agent busy in a long
                // command can be hard-stopped before it ever reads the checkpoint request.
                send = !last || last.status !== "completed";
              }
              if (send) {
                await this.bb.sdk.threads.send({ threadId, mode: "auto",
                  pluginSubmission: { pluginId: "agent-board", data: { [SUBMISSION_MARKER]: "resume" } },
                  input: [{ type: "text", mentions: [], text: resumePrompt(note) }] });
              }
            }
            await this.save({ ...this.session, paused: false, targets: this.session.targets.filter((id) => id !== threadId) });
            this.errors.delete(threadId);
          } catch (error) {
            const message = `Could not resume ${threadId}: ${String(error)}`;
            failures.push(message);
            this.errors.set(threadId, message);
          }
        }
        if (!this.session.targets.length) await this.save({ ...this.session, asked: [], checkpoints: {} });
        await this.bb.experimental_hooks.recheck("message.dispatch");
        const result = await this.inspect(false);
        return { ...result, phase: "running" as const, issues: failures };
      } finally { this.resuming = false; }
    });
  }

  dispose() {
    this.disposed = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
