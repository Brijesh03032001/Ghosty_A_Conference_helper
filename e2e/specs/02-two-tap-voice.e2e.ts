import {
  byLabel,
  cleanUpOnFailure,
  deleteContactFromDraft,
  record,
  removeTestContacts,
  speak,
  spokenContact,
  tap,
  voiceEnabled,
  waitForDraft
} from '../helpers';

const OLIVIA = spokenContact('Olivia Bennett', 'Product Designer', 'Airbnb');

(voiceEnabled ? describe : describe.skip)('Flow 2: two-tap voice capture', () => {
  // Start clean: remove contacts a crashed earlier run may have left.
  before(() => removeTestContacts(OLIVIA.row));
  afterEach(cleanUpOnFailure(OLIVIA.row));

  it('goes from the first tap to a drafted follow-up with one more tap', async () => {
    let taps = 0;
    await tap(byLabel('Start voice capture'));
    taps += 1;
    await byLabel('Stop recording').waitForExist();
    speak(
      'I just met Olivia Bennett, a product designer at Airbnb. We talked about design systems. ' +
        'She said to message her on LinkedIn this Friday.'
    );

    const stoppedAt = Date.now();
    await tap(byLabel('Stop recording'));
    taps += 1;
    const subtitle = await waitForDraft();
    record('two-tap', { taps, secondsToDraft: (Date.now() - stoppedAt) / 1000, subtitle });

    expect(taps).toBe(2);
    expect(subtitle).toMatch(OLIVIA.heard);
    await deleteContactFromDraft();
  });
});
