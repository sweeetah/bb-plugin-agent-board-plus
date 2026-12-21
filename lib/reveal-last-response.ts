// After the sidebar hover list opens a thread, land on the start of the latest
// answer (the row right after your last message), the same easy-to-read spot
// the board's own card click ends up on, instead of the very bottom.
//
// BB DOM hooks (minified bundle, BB 0.52): top-level timeline rows carry
// `data-timeline-row-id`; a user message renders `data-message-column=""`, an
// assistant one `data-message-column="assistant"`. If BB already shows its own
// "New" divider it positions the thread itself, so we stay out of the way.

const ROW = "[data-timeline-row-id]";
const TOP_LEVEL_LIST = '[data-timeline-row-list="top-level"]';
const USER_MESSAGE = '[data-message-column=""]';
const UNREAD_DIVIDER = '[data-testid="thread-unread-divider"]';
const TIMEOUT_MS = 10_000;
const POLL_MS = 100;
const STABLE_POLLS = 2;

function topLevelRows(doc: Document): HTMLElement[] {
  const list = doc.querySelector(TOP_LEVEL_LIST);
  if (list === null) return Array.from(doc.querySelectorAll<HTMLElement>(ROW)).filter((r) => r.parentElement?.closest(ROW) == null);
  return Array.from(list.querySelectorAll<HTMLElement>(`:scope > ${ROW}, :scope > [data-timeline-items] > ${ROW}`));
}

function scrollerOf(el: HTMLElement): HTMLElement | null {
  for (let node = el.parentElement; node !== null; node = node.parentElement) {
    const overflow = getComputedStyle(node).overflowY;
    if ((overflow === "auto" || overflow === "scroll") && node.scrollHeight > node.clientHeight) return node;
  }
  return null;
}

/** The first row of the latest answer, or null when there is none yet. */
export function findLastResponseStart(doc: Document = document): HTMLElement | null {
  const rows = topLevelRows(doc);
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    if (rows[i].querySelector(USER_MESSAGE) === null) continue;
    // The reply is usually the next row; if BB keeps prompt and reply in one
    // row, the answer column inside it is the start.
    return rows[i + 1] ?? rows[i].querySelector<HTMLElement>(`${USER_MESSAGE} ~ *, [data-message-column="assistant"]`) ?? null;
  }
  return null;
}

/**
 * Wait for `threadId`'s timeline to settle, then scroll the latest answer's
 * first row to the top. Gives up on timeout, route change, or any user scroll
 * input. Returns a cancel function.
 */
export function revealLastResponse(threadId: string, win: Window = window, opts: { timeoutMs?: number; ignoreUnreadDivider?: boolean } = {}): () => void {
  const doc = win.document;
  let done = false;
  let lastKey = "";
  let stable = 0;
  const started = Date.now();
  const stop = () => {
    if (done) return;
    done = true;
    win.clearInterval(timer);
    for (const type of ["wheel", "touchstart", "keydown", "pointerdown"]) win.removeEventListener(type, stop, true);
  };
  const tick = () => {
    if (done) return;
    if (Date.now() - started > (opts.timeoutMs ?? TIMEOUT_MS)) return stop();
    if (!win.location.pathname.includes(threadId)) return;
    // BB's own "New"-line positioning isn't reliable (it skips threads it had
    // cached), so by default we position anyway: answer start wins.
    if (opts.ignoreUnreadDivider === false && doc.querySelector(UNREAD_DIVIDER) !== null) return stop();
    const target = findLastResponseStart(doc);
    if (target === null) return;
    // Only the answer's first row: a running thread keeps adding rows below it,
    // so counting rows (or heights) would never settle and we'd time out.
    const key = target.getAttribute("data-timeline-row-id") ?? "";
    stable = key === lastKey ? stable + 1 : 0;
    lastKey = key;
    if (stable < STABLE_POLLS) return;
    stop();
    // BB's scroll keeper snaps scrolls that don't follow user input back to the
    // bottom. A wheel event on its scroller opens a short "user input" window,
    // so our jump is kept and BB re-anchors on it, like a hand scroll.
    const jump = () => {
      scrollerOf(target)?.dispatchEvent(new WheelEvent("wheel", { deltaY: 0 }));
      target.scrollIntoView({ block: "start", inline: "nearest" });
    };
    jump();
    // BB may still snap to the bottom (late layout, its own "New"-line pass).
    // Re-check twice; any input from you cancels.
    let userMoved = false;
    const mark = () => { userMoved = true; };
    for (const type of ["wheel", "touchstart", "keydown", "pointerdown"]) win.addEventListener(type, mark, { capture: true, passive: true, once: true });
    const recheck = () => {
      if (userMoved || !target.isConnected) return;
      const scroller = scrollerOf(target);
      if (scroller === null) return;
      const offset = target.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
      const canScrollFurther = scroller.scrollTop < scroller.scrollHeight - scroller.clientHeight - 2;
      if (Math.abs(offset) > 48 && (offset < 0 || canScrollFurther)) jump();
    };
    win.setTimeout(recheck, 400);
    win.setTimeout(recheck, 1200);
    win.setTimeout(() => { for (const type of ["wheel", "touchstart", "keydown", "pointerdown"]) win.removeEventListener(type, mark, { capture: true }); }, 1500);
  };
  const timer = win.setInterval(tick, POLL_MS);
  for (const type of ["wheel", "touchstart", "keydown", "pointerdown"]) win.addEventListener(type, stop, true);
  return stop;
}

const THREAD_PATH = /\/threads\/(thr_[A-Za-z0-9]+)/;
const COMPACT = "(max-width: 767px)";
/** How long after launch / coming back we watch for the notification's thread. */
const ARRIVAL_WATCH_MS = 10_000;
const PHONE_REVEAL = { timeoutMs: 15_000, ignoreUnreadDivider: true };

function threadInPath(pathname: string): string | null {
  return THREAD_PATH.exec(pathname)?.[1] ?? null;
}

/** Which answer is latest right now (row id), so we can tell if a new one came in. */
function latestAnswerKey(doc: Document): string | null {
  return findLastResponseStart(doc)?.getAttribute("data-timeline-row-id") ?? null;
}

/**
 * Phone only: tapping a BB push notification opens the app on that thread.
 * Land on the latest answer's start when, shortly after launch or coming back
 * from the background:
 *  - the app arrives on a different thread than before (cold start included), or
 *  - it's the same thread but a new answer showed up since you left
 *    (the usual case: you asked, switched apps, got the notification).
 * Reopening a thread where nothing changed leaves it alone. Returns a cleanup.
 */
export function watchNotificationOpens(win: Window = window): () => void {
  if (!win.matchMedia?.(COMPACT).matches) return () => {};
  const doc = win.document;
  let cancel: (() => void) | null = null;
  let watch: number | null = null;
  let leftThread: string | null = null;
  let leftAnswer: string | null = null;
  const reveal = (threadId: string) => {
    cancel?.();
    cancel = revealLastResponse(threadId, win, PHONE_REVEAL);
  };
  const stopWatch = () => {
    if (watch !== null) win.clearInterval(watch);
    watch = null;
  };
  /** Watch for a while; reveal once the right thread + a new answer are there. */
  const watchArrival = (fromThread: string | null, fromAnswer: string | null) => {
    stopWatch();
    const started = Date.now();
    const check = () => {
      if (Date.now() - started > ARRIVAL_WATCH_MS) return stopWatch();
      const now = threadInPath(win.location.pathname);
      if (now === null) return;
      const answer = latestAnswerKey(doc);
      if (answer === null) return; // timeline not rendered yet
      if (now !== fromThread || answer !== fromAnswer) {
        stopWatch();
        reveal(now);
      }
    };
    watch = win.setInterval(check, 150);
    check();
  };
  // Fresh launch (cold start from a notification): any thread we land on.
  watchArrival(null, null);
  const onVisibility = () => {
    if (doc.hidden) {
      stopWatch();
      leftThread = threadInPath(win.location.pathname);
      leftAnswer = latestAnswerKey(doc);
      return;
    }
    watchArrival(leftThread, leftAnswer);
  };
  doc.addEventListener("visibilitychange", onVisibility);
  // Any real touch/scroll by you ends the watch: you've taken over.
  const userTookOver = () => stopWatch();
  for (const type of ["touchstart", "wheel", "keydown"]) win.addEventListener(type, userTookOver, { capture: true, passive: true });
  return () => {
    stopWatch();
    cancel?.();
    doc.removeEventListener("visibilitychange", onVisibility);
    for (const type of ["touchstart", "wheel", "keydown"]) win.removeEventListener(type, userTookOver, { capture: true });
  };
}

/** A phone: BB's compact breakpoint AND a touch screen (a narrow desktop window has a fine pointer). */
const PHONE = "(max-width: 767px) and (pointer: coarse)";
let cancelPhoneOpen: (() => void) | null = null;

/**
 * Phone only: after a board card / Open button switches to a thread, land on
 * the start of the latest answer, exactly like tapping a push notification.
 * Opening from the board marks the thread read first, so BB shows no "New"
 * divider and would otherwise drop you at the very bottom. Desktop: no-op.
 */
export function revealLastResponseOnPhone(threadId: string, win: Window = window): void {
  if (!win.matchMedia?.(PHONE).matches) return;
  cancelPhoneOpen?.();
  cancelPhoneOpen = revealLastResponse(threadId, win, PHONE_REVEAL);
}
