import { withDerivedFields } from '../db';
import { contactRecord } from '../../test/fixtures';

// Local times, because due dates are calendar days on the phone.
const now = new Date(2026, 11, 12, 10, 0);
const daysFromNow = (days: number) => new Date(2026, 11, 12 + days, 10, 0).toISOString();
const isoDay = (days: number) => {
  const date = new Date(2026, 11, 12 + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

describe('contact due dates and live score', () => {
  it('makes initials from the first two names', () => {
    expect(withDerivedFields(contactRecord({ name: 'Maya Chen' }), null, now).initials).toBe('MC');
    expect(withDerivedFields(contactRecord({ name: 'cher' }), null, now).initials).toBe('C');
  });

  it('defaults to following up within 48 hours of meeting', () => {
    const contact = withDerivedFields(contactRecord({ createdAt: now.toISOString() }), null, now);
    expect(contact.dueLabel).toBe('Due in 2 days');
    expect(contact.urgency).toBe('soon');
  });

  it('uses the follow-up date from the conversation', () => {
    const at = (days: number) =>
      withDerivedFields(contactRecord({ createdAt: daysFromNow(-1), followUpDate: isoDay(days) }), null, now);
    expect(at(0)).toMatchObject({ dueLabel: 'Due today', urgency: 'today' });
    expect(at(1)).toMatchObject({ dueLabel: 'Due tomorrow', urgency: 'soon' });
    expect(at(5)).toMatchObject({ dueLabel: 'Due in 5 days', urgency: 'later' });
    expect(at(-1)).toMatchObject({ dueLabel: 'Overdue by 1 day', urgency: 'overdue' });
    expect(at(-3)).toMatchObject({ dueLabel: 'Overdue by 3 days', urgency: 'overdue' });
  });

  it('stops nagging once you have followed up', () => {
    const contact = withDerivedFields(
      contactRecord({ followUpDate: isoDay(-3), followedUpAt: daysFromNow(-1) }),
      null,
      now
    );
    expect(contact).toMatchObject({ dueLabel: 'Followed up', urgency: 'later' });
  });

  it('ages the score from the last action, including a later conversation', () => {
    const stale = withDerivedFields(contactRecord({ createdAt: daysFromNow(-22), baseScore: 8 }), null, now);
    expect(stale.agingWeeks).toBe(3);
    expect(stale.valueScore).toBe(5.8);

    const metAgain = withDerivedFields(contactRecord({ createdAt: daysFromNow(-22), baseScore: 8 }), daysFromNow(-2), now);
    expect(metAgain.agingWeeks).toBe(0);
    expect(metAgain.valueScore).toBe(8);
  });
});
