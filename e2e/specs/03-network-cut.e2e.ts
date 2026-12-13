import {
  byId,
  byLabel,
  cleanUpOnFailure,
  deleteContactFromDraft,
  hideKeyboard,
  record,
  removeTestContacts,
  runId,
  setSimulatedOffline,
  speak,
  spokenContact,
  tap,
  typeInto,
  voiceEnabled,
  waitForDraft
} from '../helpers';

const MARCUS = spokenContact('Marcus Reyes', 'Engineering Manager', 'Datadog');

describe('Flow 3: network loss mid-capture', () => {
  // Start clean: remove contacts a crashed earlier run may have left.
  before(() => removeTestContacts(MARCUS.row, 'Priya Raman'));
  // Never leave the app offline for the next test.
  afterEach(async function () {
    await setSimulatedOffline(false).catch(() => undefined);
    await cleanUpOnFailure(MARCUS.row, 'Priya Raman').call(this);
  });

  (voiceEnabled ? it : it.skip)('keeps a memo recorded across a network drop and syncs it once back online', async () => {
    await tap(byLabel('Start voice capture'));
    await byLabel('Stop recording').waitForExist();
    speak('I met Marcus Reyes, an engineering manager at Datadog.');

    // Cut the network while still recording.
    await setSimulatedOffline(true);
    await byId('offline-badge').waitForExist();
    speak('He said their reliability team is hiring and to email him next Wednesday.');
    await tap(byLabel('Stop recording'));

    // The memo waits on the phone.
    await byId('saved-offline').waitForExist({ timeout: 30_000 });

    const reconnectedAt = Date.now();
    await setSimulatedOffline(false);
    const subtitle = await waitForDraft();
    record('network-cut', { kind: 'voice', synced: true, secondsAfterReconnect: (Date.now() - reconnectedAt) / 1000 });
    expect(subtitle).toMatch(MARCUS.heard);
    await deleteContactFromDraft();
  });

  it('saves a typed note offline and syncs it once back online', async () => {
    await setSimulatedOffline(true);
    await tap(byLabel('Type a note instead'));
    await typeInto('note-input', `Met Priya Raman, a technical recruiter at Contoso ${runId}. Apply by January 31.`);
    await hideKeyboard();
    await tap(byLabel('Analyze conversation'));
    await tap(byLabel('Save offline · sync later'), 30_000);
    await byId('saved-offline').waitForExist();

    const reconnectedAt = Date.now();
    await setSimulatedOffline(false);
    const subtitle = await waitForDraft();
    record('network-cut', { kind: 'typed', synced: true, secondsAfterReconnect: (Date.now() - reconnectedAt) / 1000 });
    expect(subtitle).toMatch(/Priya/);
    await deleteContactFromDraft();
  });
});
