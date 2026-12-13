import {
  captureTypedNote,
  cleanUpOnFailure,
  deleteContactFromDraft,
  removeTestContacts,
  runId,
  waitForDraft
} from '../helpers';

describe('Flow 1: typed capture', () => {
  // Start clean: remove contacts a crashed earlier run may have left.
  before(() => removeTestContacts('Avery Lindqvist'));
  afterEach(cleanUpOnFailure('Avery Lindqvist'));

  it('turns a typed note into a scored contact with drafted follow-ups', async () => {
    await captureTypedNote(
      `Met Avery Lindqvist, a senior data engineer at Northwind Labs ${runId}. ` +
        'She is hiring summer interns and asked me to email her next Monday.'
    );
    const subtitle = await waitForDraft();
    expect(subtitle).toContain('Avery Lindqvist');

    const draft = await $('-ios predicate string:type == "XCUIElementTypeTextView"');
    expect(((await draft.getAttribute('value')) ?? '').length).toBeGreaterThan(40);

    await deleteContactFromDraft();
  });
});
