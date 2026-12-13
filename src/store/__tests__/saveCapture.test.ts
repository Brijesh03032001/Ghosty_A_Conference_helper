import * as db from '../../services/db';
import { draftFollowUps } from '../../services/ai';
import { analysisFor, contactRecord } from '../../test/fixtures';
import { useGhostyStore } from '../useGhostyStore';

jest.mock('../../services/db', () => ({
  ...jest.requireActual('../../services/db'),
  upsertContact: jest.fn(async (contact) => contact),
  upsertCapture: jest.fn(async (capture) => capture),
  upsertFollowUp: jest.fn(async (followUp) => followUp)
}));

jest.mock('../../services/ai', () => ({
  ...jest.requireActual('../../services/aiErrors'),
  analyzeCapture: jest.fn(),
  planEvent: jest.fn(),
  draftFollowUps: jest.fn()
}));

const save = (overrides: Partial<Parameters<ReturnType<typeof useGhostyStore.getState>['saveCapture']>[0]> = {}) =>
  useGhostyStore.getState().saveCapture({
    source: 'qr',
    transcript: 'Exchanged contact details with Maya Chen.',
    analysis: analysisFor('Maya Chen', { email: 'maya@stripe.com', linkedin: 'https://linkedin.com/in/maya' }),
    eventId: null,
    company: 'Stripe',
    attachToContactId: null,
    ...overrides
  });

beforeEach(() => {
  jest.clearAllMocks();
  useGhostyStore.setState({
    userId: 'user-1',
    profile: null,
    contactRecords: [contactRecord({ id: 'existing-1', email: '', linkedin: 'https://linkedin.com/in/maya-old' })],
    captures: [],
    followUps: {}
  });
  useGhostyStore.getState().refreshAging();
});

describe('saving a capture', () => {
  it('adds a repeat meeting to the existing contact and fills in only what was missing', async () => {
    const result = await save({ attachToContactId: 'existing-1' });

    expect(result.attached).toBe(true);
    expect(result.contact.id).toBe('existing-1');
    expect(db.upsertContact).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'existing-1', email: 'maya@stripe.com', linkedin: 'https://linkedin.com/in/maya-old' })
    );
    expect(db.upsertCapture).toHaveBeenCalledWith(expect.objectContaining({ contactId: 'existing-1' }));
    expect(useGhostyStore.getState().contactRecords).toHaveLength(1);
    expect(draftFollowUps).not.toHaveBeenCalled();
  });

  it('does not touch the contact when nothing is missing', async () => {
    useGhostyStore.setState({
      contactRecords: [contactRecord({ id: 'existing-1', email: 'old@stripe.com', linkedin: 'https://linkedin.com/in/x' })]
    });
    await save({ attachToContactId: 'existing-1' });
    expect(db.upsertContact).not.toHaveBeenCalled();
  });

  it('creates a new contact with the queue’s fixed ids, and keeps it if drafting fails', async () => {
    (draftFollowUps as jest.Mock).mockRejectedValueOnce(new Error('AI unavailable'));
    const result = await save({ ids: { contactId: 'fixed-contact', captureId: 'fixed-capture' } });

    expect(result).toMatchObject({ attached: false, draftsError: 'AI unavailable' });
    expect(result.contact).toMatchObject({ id: 'fixed-contact', name: 'Maya Chen', email: 'maya@stripe.com' });
    expect(db.upsertCapture).toHaveBeenCalledWith(expect.objectContaining({ id: 'fixed-capture', contactId: 'fixed-contact' }));
    expect(useGhostyStore.getState().contactRecords.map((record) => record.id)).toEqual(['fixed-contact', 'existing-1']);
  });
});
