/**
 * Relationship aging: a contact's value drops 10% for every full week that
 * passes without action. Actions are meeting them, logging another
 * conversation with them, or sending a follow-up. The drop compounds
 * (0.9 per week), so the score never reaches zero, and it is shown to the
 * user as its own line in the score breakdown.
 */

export const WEEKLY_DECAY = 0.1;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const MIN_SCORE = 1;

export interface AgingInput {
  createdAt: string;
  followedUpAt: string | null;
  /** Most recent conversation logged with this contact, if any. */
  lastCaptureAt: string | null;
}

export interface Aging {
  lastActionAt: string;
  /** Full weeks since the last action. */
  weeks: number;
  /** Share of the base value that remains, e.g. 0.81 after two weeks. */
  multiplier: number;
}

export function computeAging(input: AgingInput, now: Date = new Date()): Aging {
  const lastActionMs = Math.max(
    ...[input.createdAt, input.followedUpAt, input.lastCaptureAt]
      .filter((value): value is string => Boolean(value))
      .map((value) => new Date(value).getTime())
      .filter((value) => Number.isFinite(value))
  );
  const weeks = Math.max(0, Math.floor((now.getTime() - lastActionMs) / WEEK_MS));
  return {
    lastActionAt: new Date(lastActionMs).toISOString(),
    weeks,
    multiplier: Math.pow(1 - WEEKLY_DECAY, weeks)
  };
}

/** Apply aging to a base score (1-10), keeping one decimal and a floor of 1. */
export function agedScore(baseScore: number, aging: Aging): number {
  return Math.max(MIN_SCORE, Number((baseScore * aging.multiplier).toFixed(1)));
}

/** Apply aging to a dollar estimate, rounded to the nearest $1K. */
export function agedValue(baseValue: number, aging: Aging): number {
  return Math.round((baseValue * aging.multiplier) / 1000) * 1000;
}

export function describeAging(aging: Aging): string {
  if (aging.weeks === 0) return 'No aging yet: you acted on this in the last week.';
  const percent = Math.round((1 - aging.multiplier) * 100);
  return `−${percent}% after ${aging.weeks} week${aging.weeks === 1 ? '' : 's'} without action (10% per week).`;
}
