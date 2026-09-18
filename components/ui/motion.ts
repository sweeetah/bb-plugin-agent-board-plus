/**
 * The pointer language, as three class names. The timings, curves and
 * transforms all live in app.css (sections 15-16) -- these constants only
 * choose which role a control plays, so a component never spells out a
 * duration and the reduced-motion kill-switch has one place to reach.
 *
 * Each class owns its element's ENTIRE `transition` declaration, because
 * `transition` is a single shorthand: stacking two of these (or leaving a
 * Tailwind `transition-colors` / `transition-all` utility alongside one)
 * means the loser silently never animates. One role per element.
 *
 *   CONTROL_HOVER_TRANSITION     buttons, inputs, the checkbox root
 *   CLICKABLE_SURFACE_TRANSITION a whole card that is itself a button
 *   ROW_PRESS_TRANSITION         a dense list row that is itself a button
 */

/**
 * Small controls: tone answers in 90ms and releases over 210ms, the
 * focus-visible ring draws over 150ms, and a press compresses to 97% in
 * 90ms then springs back over 210ms. Text inputs get everything except the
 * compression -- a field that shrinks under the caret reads as rejection.
 */
export const CONTROL_HOVER_TRANSITION = "ab-control";

/**
 * Large clickable surfaces (`role="button"` cards, attention items). Lifts
 * 2px on hover with the depth following late, lands flat with ~1px of give
 * on press, and springs back over 210ms. Pair with `cursor-pointer` and a
 * focus ring, and remove any `transition-colors` utility from the element:
 * this class owns the whole declaration. Composes with `.ab-elevate`.
 */
export const CLICKABLE_SURFACE_TRANSITION = "ab-press-surface";

/**
 * Dense clickable rows. Deliberately still on hover -- a row that lifts while
 * the pointer sweeps a list is nausea, not polish -- but it answers a press
 * by sinking 1px, so only the row actually being clicked ever moves.
 */
export const ROW_PRESS_TRANSITION = "ab-press-row";

/**
 * The few motion values that cannot live in CSS alone, because React decides
 * them: how long an outgoing thing stays mounted, and per-item delays the
 * stylesheet cannot compute. Every number here mirrors a token in app.css --
 * change them together or a departing element outlives (or outruns) its
 * animation.
 *
 *   VIEW_EXIT_MS  --ab-fast    .ab-view-exit
 *   CARD_EXIT_MS  --ab-fast    .ab-card-exit
 *   STAGGER_TIGHT --ab-stagger-tight (row offset inside a column)
 *   STAGGER_BAND  --ab-stagger-band  (offset between Kanban columns)
 */
export const MOTION_MS = {
  viewExit: 150,
  cardExit: 150,
  staggerTight: 35,
  staggerBand: 60,
} as const;

/**
 * The arrival cascade across the Kanban grid: columns step left to right by a
 * flat band, rows compress along an exponential so the first few cards read
 * as separate arrivals and the rest converge (motion skill 9.2 -- compress
 * the later delays instead of letting a busy column grow a long tail).
 *
 *   row 0  0ms    row 2  80ms    row 4  107ms
 *   row 1  50ms   row 3  97ms    row n  -> 120ms
 *
 * `CASCADE_DECAY` sets how quickly the tail converges; `CASCADE_SPAN_MS` is
 * the asymptote it converges on. The total is then clamped, so no card in the
 * grid starts later than one short band after the board itself has arrived.
 */
const CASCADE_SPAN_MS = 120;
const CASCADE_DECAY = 0.55;
export const MAX_CARD_ENTER_DELAY_MS = 180;

/**
 * The same cascade on a compact viewport, and the differences are the
 * layout's rather than taste's (app.css section 18).
 *
 * The column term goes to ZERO. Left-to-right is the only thing the column
 * offset ever expressed, and below 768px the three Kanban columns are three
 * sections stacked down one scroll: you can see at most one of them at a
 * time, so stepping them 60ms apart sequences things that are never on screen
 * together while delaying the section you are actually looking at. Each
 * stacked section instead runs its own small cascade from the same t0.
 *
 * The row tail converges harder and sooner (90ms asymptote at decay 0.7,
 * versus 120ms at 0.55), because a single column is a long vertical run whose
 * fourth card is usually already past the fold. A tail you scroll into has
 * finished before you arrive; all it can do is cost frames on the weaker GPU
 * that narrow viewports usually come with.
 *
 *   compact  row 0  0ms   row 1  45ms  row 2  68ms  row 3  79ms  -> 90ms
 *   wide     row 0  0ms   row 1  50ms  row 2  80ms  row 3  97ms  -> 120ms
 */
const COMPACT_CASCADE_SPAN_MS = 90;
const COMPACT_CASCADE_DECAY = 0.7;
export const MAX_COMPACT_CARD_ENTER_DELAY_MS = 110;

/** Delay for the card at `row` of `column`, clamped to the cascade budget. */
export function cardEnterDelayMs(column: number, row: number, compact = false): number {
  const span = compact ? COMPACT_CASCADE_SPAN_MS : CASCADE_SPAN_MS;
  const decay = compact ? COMPACT_CASCADE_DECAY : CASCADE_DECAY;
  const columnDelay = compact ? 0 : column * MOTION_MS.staggerBand;
  const rowDelay = span * (1 - Math.exp(-decay * row));
  return Math.min(
    compact ? MAX_COMPACT_CARD_ENTER_DELAY_MS : MAX_CARD_ENTER_DELAY_MS,
    Math.round(columnDelay + rowDelay),
  );
}

/**
 * Delay for item `index` of a flat single-column list (the global dashboard's
 * attention, active, and recent sections). One grain, `--ab-stagger-tight`;
 * only the length of the cascade changes with the viewport.
 *
 * The cap is a fold estimate, not a style choice. On a wide screen roughly
 * six of these are above the fold, so six of them are worth sequencing; on a
 * phone it is three or four, and items five through twelve arriving on their
 * own schedule is motion nobody will ever see. Past the cap everything shares
 * the last delay and lands together, which is also the truthful reading: they
 * were all already there when the snapshot arrived.
 */
export function listEnterDelayMs(index: number, compact = false): number {
  return Math.min(index, compact ? 3 : 5) * MOTION_MS.staggerTight;
}
