import { useCallback, useEffect, useRef, useState } from "react";
import { useRpc } from "@get-bb/plugin-sdk/app";
import type { PauseStatus, rpcContract } from "@/contract/rpc";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";

/** Global by design, even when displayed above one thread's board. */
export function PauseAllControl() {
  const rpc = useRpc<typeof rpcContract>();
  const [status, setStatus] = useState<PauseStatus | null>(null);
  const [busy, setBusy] = useState<"pause_all" | "stop_now" | "resume_all" | null>(null);
  const [available, setAvailable] = useState(true);
  /** Why the last button press failed; a silent no-op looks like a dead button. */
  const [failure, setFailure] = useState<string | null>(null);
  const generation = useRef(0);
  const acting = useRef(false);
  const refresh = useCallback(async () => {
    if (acting.current) return;
    const id = ++generation.current;
    try {
      const next = await rpc.call("pause_status", {});
      if (id !== generation.current) return;
      setStatus(next);
      setAvailable(true);
    } catch {
      if (id !== generation.current) return;
      setAvailable(false);
      setStatus(null); // A stale green light must never survive a failed read.
    }
  }, [rpc]);
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), status?.paused ? 1500 : 5000);
    return () => { clearInterval(timer); generation.current += 1; };
  }, [refresh, status?.paused]);

  const wrapping = status?.phase === "wrapping";
  async function act(action: "pause_all" | "stop_now" | "resume_all") {
    if (acting.current) return;
    acting.current = true;
    generation.current += 1;
    setBusy(action);
    setFailure(null);
    try {
      setStatus(action === "resume_all" ? await rpc.call("resume_all", {})
        : await rpc.call("pause_all", action === "stop_now" ? { mode: "now" } : {}));
      setAvailable(true);
    } catch (error) {
      setStatus(null);
      setFailure(error instanceof Error ? error.message : String(error));
    } finally {
      acting.current = false;
      setBusy(null);
      void refresh();
    }
  }
  const paused = status?.paused === true;
  const canResume = paused || (status?.saved ?? 0) > 0;
  const pending = busy !== null || (paused && (status?.remaining ?? 0) > 0);
  const label = busy === "resume_all" ? "Resuming…" : wrapping && busy === null ? "Wrapping up…" : busy !== null || (pending && paused) ? "Pausing…" : canResume ? "Resume all" : "Pause all";
  // Shown only when something went wrong, so the happy path stays buttons-only.
  const problems = [...new Set([...(failure ? [failure] : []), ...(status?.issues ?? [])])];
  return (
    <div className="flex flex-wrap items-center gap-2" data-pause-control="">
      <Button
        variant={paused ? "default" : "outline"}
        size="sm"
        disabled={!available || status === null || pending}
        onClick={() => void act(canResume ? "resume_all" : "pause_all")}
      >
        {pending ? <Icon name="Loading" className="size-3.5 motion-safe:animate-spin" aria-hidden="true" /> : (
          <svg viewBox="0 0 24 24" fill="currentColor" className="size-3.5" aria-hidden="true">
            {canResume ? <path d="M7 4v16l13-8z" /> : <path d="M6 4h4v16H6zm8 0h4v16h-4z" />}
          </svg>
        )}
        {label}
      </Button>
      {wrapping && busy === null ? <Button variant="ghost" size="sm" onClick={() => void act("stop_now")}>Stop now</Button> : null}
      {paused && status?.phase === "blocked" && busy === null ? <Button variant="ghost" size="sm" onClick={() => void act("pause_all")}>Retry pause</Button> : null}
      {problems.length ? (
        <ul role="alert" className="w-full text-xs text-destructive" data-pause-issues="">
          {problems.map((problem) => <li key={problem}>{problem}</li>)}
        </ul>
      ) : null}
    </div>
  );
}
