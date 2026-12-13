import AsyncStorage from '@react-native-async-storage/async-storage';

import { reportError } from '../../lib/monitoring';
import { chunkExists, deleteCaptureFiles, listCaptureFolders } from '../../offline/files';
import { useNetworkStore } from '../../offline/useNetworkStore';
import { AIError } from '../../services/aiErrors';
import { transcribeFile } from '../../services/ai';
import { analysisFor } from '../../test/fixtures';
import { backoffMs, QueueItem, startQueueTriggers, useQueueStore } from '../useQueueStore';

jest.mock('../../offline/files', () => ({
  chunkExists: jest.fn(() => true),
  currentChunkUri: jest.fn((uri: string) => uri),
  deleteCaptureFiles: jest.fn(),
  listCaptureFolders: jest.fn(() => [])
}));

jest.mock('../../services/ai', () => ({
  ...jest.requireActual('../../services/aiErrors'),
  transcribeFile: jest.fn()
}));

// The data store, reduced to what the queue uses.
const mockGhosty = {
  userId: 'user-1',
  contacts: [] as Array<{ id: string; name: string; company: string; email: string }>,
  events: [] as Array<{ id: string; title: string }>,
  analyze: jest.fn(),
  saveCapture: jest.fn()
};
jest.mock('../useGhostyStore', () => ({ useGhostyStore: { getState: () => mockGhosty } }));

const queue = () => useQueueStore.getState();
const itemById = (id: string) => queue().items.find((item) => item.id === id) as QueueItem;

/** Let the queue run until it has nothing left to do right now. */
async function settle() {
  for (let tick = 0; tick < 200; tick += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (!queue().processing) return;
  }
  throw new Error('The queue never finished.');
}

async function storedQueue(userId = 'user-1'): Promise<QueueItem[]> {
  return JSON.parse((await AsyncStorage.getItem(`ghosty.queue.v1.${userId}`)) ?? '[]');
}

const savedAs = (input: { attachToContactId: string | null; ids: { contactId: string } }) => ({
  contact: { id: input.attachToContactId ?? input.ids.contactId },
  draftsError: null,
  attached: Boolean(input.attachToContactId)
});

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  useNetworkStore.setState({ connected: true, simulateOffline: false });
  mockGhosty.contacts = [];
  mockGhosty.events = [];
  mockGhosty.analyze.mockResolvedValue(analysisFor('Maya Chen'));
  mockGhosty.saveCapture.mockImplementation(async (input) => savedAs(input));
  queue().reset();
  await queue().hydrate('user-1');
});

afterEach(() => queue().reset());

describe('retry timing', () => {
  it('backs off 5 s, 15 s, 45 s, 2 min 15 s, then every 5 minutes', () => {
    expect([1, 2, 3, 4, 5, 6].map(backoffMs)).toEqual([5000, 15000, 45000, 135000, 300000, 300000]);
  });
});

describe('syncing a capture', () => {
  it('saves a typed note with the ids fixed when it was queued, then forgets it', async () => {
    const item = await queue().enqueue({ source: 'text', eventId: null, transcript: 'Met Maya Chen from Stripe.' });
    await settle();

    expect(mockGhosty.saveCapture).toHaveBeenCalledWith(
      expect.objectContaining({ ids: { contactId: item.contactId, captureId: item.id }, attachToContactId: null })
    );
    expect(itemById(item.id)).toMatchObject({ stage: 'done', resultContactId: item.contactId, attached: false });
    expect(deleteCaptureFiles).toHaveBeenCalledWith(item.id);
    expect(await storedQueue()).toEqual([]);
  });

  it('keeps a capture on the phone while offline and sends it when the connection returns', async () => {
    startQueueTriggers();
    useNetworkStore.setState({ simulateOffline: true });
    const item = await queue().enqueue({ source: 'text', eventId: null, transcript: 'Met Maya Chen.' });
    await settle();

    expect(itemById(item.id).stage).toBe('waiting');
    expect(mockGhosty.analyze).not.toHaveBeenCalled();
    expect((await storedQueue()).map((stored) => stored.id)).toEqual([item.id]);

    useNetworkStore.setState({ simulateOffline: false });
    await settle();
    expect(itemById(item.id).stage).toBe('done');
  });

  it('retries after the connection drops mid-save without redoing finished steps or duplicating rows', async () => {
    mockGhosty.saveCapture.mockRejectedValueOnce(new TypeError('Network request failed'));
    const item = await queue().enqueue({ source: 'text', eventId: null, transcript: 'Met Maya Chen.' });
    await settle();

    const waiting = itemById(item.id);
    expect(waiting).toMatchObject({ stage: 'waiting', attempts: 1, error: 'Network request failed' });
    expect(waiting.analysis?.contact.name).toBe('Maya Chen');
    expect(waiting.nextAttemptAt).toBeGreaterThan(Date.now() + 4000);

    queue().kick(true); // e.g. the connection came back
    await settle();

    expect(itemById(item.id).stage).toBe('done');
    expect(mockGhosty.analyze).toHaveBeenCalledTimes(1);
    expect(mockGhosty.saveCapture).toHaveBeenCalledTimes(2);
    const [first, second] = mockGhosty.saveCapture.mock.calls.map(([input]) => input.ids);
    expect(second).toEqual(first);
  });

  it('waits and retries when the AI service is busy, but stops on a real error and reports it', async () => {
    mockGhosty.analyze.mockRejectedValueOnce(new AIError('rate_limit', 'Busy'));
    const busy = await queue().enqueue({ source: 'text', eventId: null, transcript: 'Met Maya.' });
    await settle();
    expect(itemById(busy.id)).toMatchObject({ stage: 'waiting', attempts: 1 });
    expect(reportError).not.toHaveBeenCalled();

    await queue().discard(busy.id);
    mockGhosty.analyze.mockRejectedValueOnce(new AIError('bad_request', 'The note was empty.'));
    const broken = await queue().enqueue({ source: 'text', eventId: null, transcript: '?' });
    await settle();
    expect(itemById(broken.id)).toMatchObject({ stage: 'failed', error: 'The note was empty.' });
    expect(reportError).toHaveBeenCalledWith(expect.any(AIError), { area: 'sync', step: 'analyzing', source: 'text' });
  });

  it('never saves a contact without a name', async () => {
    mockGhosty.analyze.mockResolvedValueOnce(analysisFor(''));
    const item = await queue().enqueue({ source: 'text', eventId: null, transcript: 'Nice chat about Rust.' });
    await settle();
    expect(itemById(item.id).stage).toBe('needs_review');
    expect(mockGhosty.saveCapture).not.toHaveBeenCalled();
  });

  it('keeps the details from a scanned QR over what the AI guessed', async () => {
    mockGhosty.analyze.mockResolvedValueOnce(
      analysisFor('Maya', { role: 'Engineer', uncertainFields: ['name', 'role', 'company'] })
    );
    await queue().enqueue({
      source: 'qr',
      eventId: null,
      transcript: 'Exchanged contact details with Maya Chen.',
      prefill: { name: 'Maya Chen', email: 'maya@stripe.com', role: 'Product Manager', company: '' }
    });
    await settle();
    const saved = mockGhosty.saveCapture.mock.calls[0][0].analysis.contact;
    expect(saved).toMatchObject({ name: 'Maya Chen', email: 'maya@stripe.com', role: 'Product Manager', company: 'Stripe' });
    expect(saved.uncertainFields).toEqual(['company']);
  });
});

describe('someone you already have', () => {
  const existing = { id: 'existing-1', name: 'Maya Chen', company: 'Stripe', email: 'maya@stripe.com' };

  it('adds the conversation to the contact with the same email', async () => {
    mockGhosty.contacts = [existing];
    mockGhosty.analyze.mockResolvedValueOnce(analysisFor('Maya C.', { company: 'Stripe Inc', email: 'MAYA@stripe.com' }));
    const item = await queue().enqueue({ source: 'qr', eventId: null, transcript: '…' });
    await settle();
    expect(mockGhosty.saveCapture.mock.calls[0][0].attachToContactId).toBe('existing-1');
    expect(itemById(item.id)).toMatchObject({ stage: 'done', resultContactId: 'existing-1', attached: true });
  });

  it('matches the same name at the same company, ignoring case', async () => {
    mockGhosty.contacts = [{ ...existing, email: '' }];
    mockGhosty.analyze.mockResolvedValueOnce(analysisFor('maya chen', { company: 'stripe' }));
    await queue().enqueue({ source: 'text', eventId: null, transcript: '…' });
    await settle();
    expect(mockGhosty.saveCapture.mock.calls[0][0].attachToContactId).toBe('existing-1');
  });

  it('keeps people with the same name at different companies apart', async () => {
    mockGhosty.contacts = [{ ...existing, email: '' }];
    mockGhosty.analyze.mockResolvedValueOnce(analysisFor('Maya Chen', { company: 'Figma' }));
    await queue().enqueue({ source: 'text', eventId: null, transcript: '…' });
    await settle();
    expect(mockGhosty.saveCapture.mock.calls[0][0].attachToContactId).toBeNull();
  });
});

describe('voice memos', () => {
  it('reuses chunks already transcribed live and transcribes only the rest', async () => {
    (transcribeFile as jest.Mock).mockResolvedValueOnce('She leads payments at Stripe.');
    await queue().enqueue({
      source: 'voice',
      eventId: null,
      chunks: [
        { uri: 'file:///chunk-000.m4a', transcript: 'I met Maya Chen.' },
        { uri: 'file:///chunk-001.m4a', transcript: null }
      ]
    });
    await settle();
    expect(transcribeFile).toHaveBeenCalledTimes(1);
    expect(transcribeFile).toHaveBeenCalledWith('file:///chunk-001.m4a');
    expect(mockGhosty.analyze.mock.calls[0][0]).toBe('I met Maya Chen. She leads payments at Stripe.');
  });

  it('asks you about a memo with no speech instead of saving it', async () => {
    (transcribeFile as jest.Mock).mockResolvedValue('');
    const item = await queue().enqueue({
      source: 'voice',
      eventId: null,
      chunks: [{ uri: 'file:///chunk-000.m4a', transcript: null }]
    });
    await settle();
    expect(itemById(item.id)).toMatchObject({ stage: 'needs_review', error: 'No speech was detected in this recording.' });
    expect(mockGhosty.analyze).not.toHaveBeenCalled();
  });
});

describe('after a restart', () => {
  const stored = (fields: Partial<QueueItem>): QueueItem => ({
    id: 'item-1',
    contactId: 'contact-1',
    createdAt: new Date().toISOString(),
    source: 'text',
    eventId: null,
    company: '',
    chunks: [],
    transcript: 'Met Maya Chen.',
    prefill: null,
    analysis: null,
    stage: 'waiting',
    attempts: 0,
    nextAttemptAt: null,
    error: null,
    resultContactId: null,
    attached: false,
    draftsError: null,
    recovered: false,
    ...fields
  });

  it('runs again a step that was interrupted, and only this account’s queue', async () => {
    useNetworkStore.setState({ simulateOffline: true });
    await AsyncStorage.setItem('ghosty.queue.v1.user-1', JSON.stringify([stored({ stage: 'analyzing' })]));
    await AsyncStorage.setItem('ghosty.queue.v1.user-2', JSON.stringify([stored({ id: 'someone-else' })]));
    await queue().hydrate('user-1');
    expect(queue().items.map((item) => [item.id, item.stage])).toEqual([['item-1', 'waiting']]);
  });

  it('turns a recording cut off by a crash into a memo you can process or discard', async () => {
    useNetworkStore.setState({ simulateOffline: true });
    const marker = {
      id: 'rec-1',
      eventId: null,
      company: '',
      chunks: [{ uri: 'file:///rec-1/chunk-000.m4a', transcript: null }],
      startedAt: new Date().toISOString()
    };
    await AsyncStorage.setItem('ghosty.recording.v1.user-1', JSON.stringify(marker));
    await queue().hydrate('user-1');
    expect(itemById('rec-1')).toMatchObject({ source: 'voice', stage: 'needs_review', recovered: true });
    expect(await AsyncStorage.getItem('ghosty.recording.v1.user-1')).toBeNull();
  });

  it('drops a cut-off recording whose audio is gone', async () => {
    (chunkExists as jest.Mock).mockReturnValueOnce(false);
    const marker = { id: 'rec-2', eventId: null, company: '', chunks: [{ uri: 'file:///gone.m4a', transcript: null }], startedAt: '' };
    await AsyncStorage.setItem('ghosty.recording.v1.user-1', JSON.stringify(marker));
    await queue().hydrate('user-1');
    expect(queue().items).toEqual([]);
    expect(deleteCaptureFiles).toHaveBeenCalledWith('rec-2');
  });

  it('deletes stray audio but keeps another account’s unsynced captures', async () => {
    await AsyncStorage.setItem('ghosty.queue.v1.user-2', JSON.stringify([stored({ id: 'other-account' })]));
    (listCaptureFolders as jest.Mock).mockReturnValueOnce(['other-account', 'stray']);
    await queue().hydrate('user-1');
    expect(deleteCaptureFiles).toHaveBeenCalledWith('stray');
    expect(deleteCaptureFiles).not.toHaveBeenCalledWith('other-account');
  });

  it('discarding removes the capture and its audio for good', async () => {
    useNetworkStore.setState({ simulateOffline: true });
    const item = await queue().enqueue({ source: 'text', eventId: null, transcript: 'Met Maya.' });
    await queue().discard(item.id);
    expect(deleteCaptureFiles).toHaveBeenCalledWith(item.id);
    expect(await storedQueue()).toEqual([]);
  });
});
