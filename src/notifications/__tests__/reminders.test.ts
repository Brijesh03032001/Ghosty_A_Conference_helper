import * as Notifications from 'expo-notifications';

import { withDerivedFields } from '../../services/db';
import { contactRecord } from '../../test/fixtures';
import { FollowUp } from '../../types';
import { DIGEST_ID, ID_PREFIX, planReminders, syncReminders } from '../reminders';

jest.mock('expo-notifications', () => {
  const scheduled = new Map<string, { identifier: string; content: { data: unknown } }>();
  return {
    __scheduled: scheduled,
    SchedulableTriggerInputTypes: { DATE: 'date', TIME_INTERVAL: 'timeInterval' },
    getAllScheduledNotificationsAsync: jest.fn(async () => [...scheduled.values()]),
    scheduleNotificationAsync: jest.fn(async (request: { identifier: string; content: { data: unknown } }) => {
      scheduled.set(request.identifier, { identifier: request.identifier, content: request.content });
      return request.identifier;
    }),
    cancelScheduledNotificationAsync: jest.fn(async (id: string) => {
      scheduled.delete(id);
    })
  };
});

// Local time, mid-morning on a Wednesday.
const NOW = new Date(2026, 11, 9, 10, 30);

function contact(id: string, fields: Parameters<typeof contactRecord>[0] = {}) {
  return withDerivedFields(contactRecord({ id, name: `${id} Person`, createdAt: NOW.toISOString(), ...fields }), null, NOW);
}

function sentFollowUp(contactId: string): FollowUp {
  return {
    id: `f-${contactId}`,
    contactId,
    drafts: { linkedin: 'hi', email: '', coverLetter: '' },
    status: 'sent',
    sentChannel: 'linkedin',
    sentAt: NOW.toISOString()
  };
}

describe('planReminders', () => {
  it('reminds at 9 AM on the due day the app shows', () => {
    const plan = planReminders([contact('Ana', { followUpDate: '2026-12-15' })], {}, NOW);
    expect(plan).toHaveLength(1);
    expect(plan[0]!.id).toBe(`${ID_PREFIX}Ana`);
    expect(plan[0]!.date).toEqual(new Date(2026, 11, 15, 9, 0));
    expect(plan[0]!.title).toBe('Follow up with Ana today');
  });

  it('uses the 48-hour default when no date was given', () => {
    const plan = planReminders([contact('Ben')], {}, NOW);
    expect(plan[0]!.date).toEqual(new Date(2026, 11, 11, 9, 0));
  });

  it('says when a draft is ready', () => {
    const followUp = { ...sentFollowUp('Cy'), status: 'draft' as const };
    const plan = planReminders([contact('Cy', { followUpDate: '2026-12-20' })], { Cy: followUp }, NOW);
    expect(plan[0]!.body).toContain('Your draft is ready');
  });

  it('skips people already followed up with', () => {
    const plan = planReminders(
      [contact('Dee', { followedUpAt: NOW.toISOString() }), contact('Eli', { followUpDate: '2026-12-20' })],
      { Eli: sentFollowUp('Eli') },
      NOW
    );
    expect(plan).toEqual([]);
  });

  it('rolls everything already due into one nudge, best contacts named first', () => {
    const plan = planReminders(
      [
        contact('Low', { followUpDate: '2026-12-01', baseScore: 3 }),
        contact('High', { followUpDate: '2026-12-09', baseScore: 9 }),
        contact('Mid', { followUpDate: '2026-12-05', baseScore: 6 }),
        contact('Later', { followUpDate: '2026-12-30' })
      ],
      {},
      NOW
    );
    expect(plan.map((reminder) => reminder.id)).toEqual([DIGEST_ID, `${ID_PREFIX}Later`]);
    const digest = plan[0]!;
    expect(digest.contactId).toBeNull();
    expect(digest.title).toBe('3 follow-ups are waiting');
    expect(digest.body.startsWith('High, Mid and 1 more are due')).toBe(true);
    // 9 AM has passed today, so the nudge is tomorrow at 9.
    expect(digest.date).toEqual(new Date(2026, 11, 10, 9, 0));
  });

  it('sends the nudge today when 9 AM is still ahead', () => {
    const early = new Date(2026, 11, 9, 7, 0);
    const plan = planReminders([contact('Ana', { followUpDate: '2026-12-08' })], {}, early);
    expect(plan[0]!.date).toEqual(new Date(2026, 11, 9, 9, 0));
    expect(plan[0]!.title).toBe('A follow-up is waiting');
  });

  it('keeps under the iOS limit of 64 pending notifications', () => {
    const many = Array.from({ length: 80 }, (_, i) =>
      contact(`P${i}`, { followUpDate: `2027-01-${String((i % 28) + 1).padStart(2, '0')}` })
    );
    const overdue = contact('Old', { followUpDate: '2026-11-01' });
    const plan = planReminders([...many, overdue], {}, NOW);
    expect(plan).toHaveLength(60);
    expect(plan[0]!.id).toBe(DIGEST_ID);
    // The earliest ones are kept.
    expect(plan[1]!.date <= plan[59]!.date).toBe(true);
  });
});

describe('syncReminders', () => {
  const mocked = Notifications as unknown as {
    __scheduled: Map<string, unknown>;
    scheduleNotificationAsync: jest.Mock;
    cancelScheduledNotificationAsync: jest.Mock;
  };

  beforeEach(() => {
    mocked.__scheduled.clear();
    jest.clearAllMocks();
  });

  it('schedules the plan once, then changes only what changed', async () => {
    const plan = planReminders(
      [contact('Ana', { followUpDate: '2026-12-15' }), contact('Ben', { followUpDate: '2026-12-16' })],
      {},
      NOW
    );
    expect(await syncReminders(plan)).toEqual({ added: 2, cancelled: 0 });
    expect(await syncReminders(plan)).toEqual({ added: 0, cancelled: 0 });

    // Ana's date moves, Ben is followed up with.
    const next = planReminders(
      [contact('Ana', { followUpDate: '2026-12-18' }), contact('Ben', { followUpDate: '2026-12-16', followedUpAt: NOW.toISOString() })],
      {},
      NOW
    );
    expect(await syncReminders(next)).toEqual({ added: 1, cancelled: 2 });
    expect([...mocked.__scheduled.keys()]).toEqual([`${ID_PREFIX}Ana`]);
  });

  it('never touches notifications that are not Ghosty reminders', async () => {
    mocked.__scheduled.set('other-app-thing', { identifier: 'other-app-thing', content: { data: {} } });
    await syncReminders([]);
    expect(mocked.__scheduled.has('other-app-thing')).toBe(true);
  });
});
