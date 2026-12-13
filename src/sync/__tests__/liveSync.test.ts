import { supabase } from '../../lib/supabase';
import { useNetworkStore } from '../../offline/useNetworkStore';
import { withDerivedFields } from '../../services/db';
import { useGhostyStore } from '../../store/useGhostyStore';
import { contactRecord } from '../../test/fixtures';
import { Capture } from '../../types';
import { getLiveSyncStatus, startLiveSync, toRemoteChange } from '../liveSync';

type Handler = (payload: Record<string, unknown>) => void;

interface FakeChannel {
  name: string;
  handlers: Array<{ filter: { table: string; event?: string; filter?: string }; handler: Handler }>;
  status?: (state: string, error?: Error) => void;
  on: (type: string, filter: { table: string; event?: string; filter?: string }, handler: Handler) => FakeChannel;
  subscribe: (callback: (state: string, error?: Error) => void) => FakeChannel;
}

jest.mock('../../lib/supabase', () => {
  const channels: FakeChannel[] = [];
  const makeChannel = (name: string): FakeChannel => {
    const channel: FakeChannel = {
      name,
      handlers: [],
      on(_type, filter, handler) {
        channel.handlers.push({ filter, handler });
        return channel;
      },
      subscribe(callback) {
        channel.status = callback;
        return channel;
      }
    };
    channels.push(channel);
    return channel;
  };
  return {
    supabase: {
      __channels: channels,
      channel: jest.fn(makeChannel),
      removeChannel: jest.fn(async () => 'ok')
    }
  };
});

const fake = supabase as unknown as {
  __channels: FakeChannel[];
  channel: jest.Mock;
  removeChannel: jest.Mock;
};

const USER = 'user-1';

function contactRow(id: string, name: string) {
  return {
    id,
    event_id: null,
    name,
    company: 'Northwind Robotics',
    role: 'Staff Engineer',
    email: '',
    linkedin: '',
    intent_tag: 'mentor',
    seniority: 'senior',
    company_tier: 'startup',
    context_snippet: '',
    key_details: [],
    uncertain_fields: [],
    follow_up_date: null,
    value_score: '7.5',
    value_breakdown: [],
    estimated_career_value: 120000,
    salary_band: null,
    followed_up_at: null,
    created_at: new Date().toISOString()
  };
}

function capture(id: string, contactId: string): Capture {
  return {
    id,
    eventId: null,
    contactId,
    company: '',
    source: 'text',
    transcript: 'note',
    summary: '',
    keyPoints: [],
    actionItems: [],
    capturedAt: new Date().toISOString()
  };
}

function seedStore() {
  const records = [contactRecord({ id: 'c1', name: 'Maya Chen' })];
  useGhostyStore.setState({
    phase: 'ready',
    userId: USER,
    contactRecords: records,
    contacts: records.map((record) => withDerivedFields(record)),
    captures: [capture('cap1', 'c1')],
    followUps: {
      c1: {
        id: 'f1',
        contactId: 'c1',
        drafts: { linkedin: 'hi', email: '', coverLetter: '' },
        status: 'draft',
        sentChannel: null,
        sentAt: null
      }
    },
    events: [],
    loadedAt: Date.now()
  });
}

function emit(table: string, payload: Record<string, unknown>) {
  const channel = fake.__channels[fake.__channels.length - 1]!;
  channel.handlers.filter((entry) => entry.filter.table === table).forEach((entry) => entry.handler(payload));
}

beforeEach(() => {
  fake.__channels.length = 0;
  jest.clearAllMocks();
  useNetworkStore.setState({ connected: true, simulateOffline: false });
  seedStore();
});

describe('toRemoteChange', () => {
  it('maps inserts/updates to rows and deletes to ids', () => {
    const row = contactRow('c9', 'Leo Park');
    expect(toRemoteChange('contacts', { eventType: 'INSERT', new: row, old: {} } as never)).toEqual({
      table: 'contacts',
      type: 'INSERT',
      row
    });
    expect(toRemoteChange('contacts', { eventType: 'DELETE', new: {}, old: { id: 'c9' } } as never)).toEqual({
      table: 'contacts',
      type: 'DELETE',
      id: 'c9'
    });
    expect(toRemoteChange('contacts', { eventType: 'DELETE', new: {}, old: {} } as never)).toBeNull();
  });
});

describe('startLiveSync', () => {
  it('listens to all five tables: inserts and updates filtered to the user, deletes unfiltered', () => {
    const stop = startLiveSync(USER);
    const channel = fake.__channels[0]!;
    const subscriptions = channel.handlers.map(
      (entry) => `${entry.filter.table} ${(entry.filter as { event?: string }).event} ${entry.filter.filter ?? '(all)'}`
    );
    expect(subscriptions).toEqual([
      `profiles INSERT id=eq.${USER}`,
      `profiles UPDATE id=eq.${USER}`,
      ...['events', 'contacts', 'follow_ups', 'captures'].flatMap((table) => [
        `${table} INSERT user_id=eq.${USER}`,
        `${table} UPDATE user_id=eq.${USER}`,
        // Realtime can't filter deletes (see liveSync.ts).
        `${table} DELETE (all)`
      ])
    ]);
    stop();
  });

  it('ignores a delete of a row this user does not have (another user’s deleted id)', () => {
    const stop = startLiveSync(USER);
    const before = useGhostyStore.getState();
    emit('contacts', { eventType: 'DELETE', new: {}, old: { id: 'someone-elses-contact' } });
    const after = useGhostyStore.getState();
    expect(after.contactRecords).toEqual(before.contactRecords);
    expect(after.captures).toEqual(before.captures);
    expect(after.followUps).toEqual(before.followUps);
    stop();
  });

  it('applies a contact added on another device', () => {
    const stop = startLiveSync(USER);
    emit('contacts', { eventType: 'INSERT', new: contactRow('c2', 'Priya Raman'), old: {} });
    const added = useGhostyStore.getState().contacts.find((contact) => contact.id === 'c2');
    expect(added?.name).toBe('Priya Raman');
    expect(added?.initials).toBe('PR');
    expect(added?.valueScore).toBe(7.5);
    stop();
  });

  it('ignores the echo of its own write (applying twice changes nothing)', () => {
    const stop = startLiveSync(USER);
    const update = { eventType: 'UPDATE', new: contactRow('c1', 'Maya Chen-Ross'), old: {} };
    emit('contacts', update);
    const once = useGhostyStore.getState().contactRecords;
    emit('contacts', update);
    expect(useGhostyStore.getState().contactRecords).toEqual(once);
    expect(once).toHaveLength(1);
    expect(once[0]!.name).toBe('Maya Chen-Ross');
    stop();
  });

  it('removes a contact deleted elsewhere, with its notes and drafts', () => {
    const stop = startLiveSync(USER);
    emit('contacts', { eventType: 'DELETE', new: {}, old: { id: 'c1' } });
    const state = useGhostyStore.getState();
    expect(state.contacts).toEqual([]);
    expect(state.captures).toEqual([]);
    expect(state.followUps).toEqual({});
    stop();
  });

  it('reloads after reconnecting to fill the gap, but not right after a fresh load', () => {
    const refresh = jest.fn(async () => undefined);
    useGhostyStore.setState({ refresh, loadedAt: Date.now() });
    const stop = startLiveSync(USER);
    fake.__channels[0]!.status!('SUBSCRIBED');
    expect(refresh).not.toHaveBeenCalled();
    expect(getLiveSyncStatus()).toBe('live');

    useGhostyStore.setState({ loadedAt: Date.now() - 60_000 });
    fake.__channels[0]!.status!('SUBSCRIBED');
    expect(refresh).toHaveBeenCalledTimes(1);
    stop();
  });

  it('closes while offline and reopens when the connection returns', () => {
    const stop = startLiveSync(USER);
    expect(fake.channel).toHaveBeenCalledTimes(1);

    useNetworkStore.setState({ simulateOffline: true });
    expect(fake.removeChannel).toHaveBeenCalledTimes(1);
    expect(getLiveSyncStatus()).toBe('offline');

    useNetworkStore.setState({ simulateOffline: false });
    expect(fake.channel).toHaveBeenCalledTimes(2);
    expect(getLiveSyncStatus()).toBe('connecting');
    stop();
    expect(getLiveSyncStatus()).toBe('off');
  });
});
