import { agedScore, agedValue, computeAging, describeAging } from '../aging';

const DAY = 86_400_000;
const start = new Date('2026-01-01T12:00:00Z');
const daysLater = (days: number) => new Date(start.getTime() + days * DAY);

describe('relationship aging', () => {
  it('does not age a contact in its first week', () => {
    const aging = computeAging({ createdAt: start.toISOString(), followedUpAt: null, lastCaptureAt: null }, daysLater(6.9));
    expect(aging.weeks).toBe(0);
    expect(aging.multiplier).toBe(1);
  });

  it('drops 10% per full week, compounding', () => {
    const aging = computeAging({ createdAt: start.toISOString(), followedUpAt: null, lastCaptureAt: null }, daysLater(15));
    expect(aging.weeks).toBe(2);
    expect(aging.multiplier).toBeCloseTo(0.81, 10);
    expect(agedScore(9, aging)).toBe(7.3);
    expect(agedValue(150000, aging)).toBe(122000);
  });

  it('counts from the latest action: a follow-up or a new conversation resets it', () => {
    const followedUp = computeAging(
      { createdAt: start.toISOString(), followedUpAt: daysLater(20).toISOString(), lastCaptureAt: null },
      daysLater(22)
    );
    expect(followedUp.weeks).toBe(0);
    expect(followedUp.lastActionAt).toBe(daysLater(20).toISOString());

    const metAgain = computeAging(
      { createdAt: start.toISOString(), followedUpAt: null, lastCaptureAt: daysLater(14).toISOString() },
      daysLater(28)
    );
    expect(metAgain.weeks).toBe(2);
  });

  it('ignores dates it cannot read', () => {
    const aging = computeAging({ createdAt: start.toISOString(), followedUpAt: 'not a date', lastCaptureAt: null }, daysLater(8));
    expect(aging.weeks).toBe(1);
  });

  it('never takes a score below 1', () => {
    const aging = computeAging({ createdAt: start.toISOString(), followedUpAt: null, lastCaptureAt: null }, daysLater(7 * 30));
    expect(agedScore(2, aging)).toBe(1);
  });

  it('explains the drop to the user', () => {
    const fresh = computeAging({ createdAt: start.toISOString(), followedUpAt: null, lastCaptureAt: null }, daysLater(1));
    const twoWeeks = computeAging({ createdAt: start.toISOString(), followedUpAt: null, lastCaptureAt: null }, daysLater(15));
    const oneWeek = computeAging({ createdAt: start.toISOString(), followedUpAt: null, lastCaptureAt: null }, daysLater(8));
    expect(describeAging(fresh)).toMatch(/No aging yet/);
    expect(describeAging(twoWeeks)).toBe('−19% after 2 weeks without action (10% per week).');
    expect(describeAging(oneWeek)).toBe('−10% after 1 week without action (10% per week).');
  });
});
