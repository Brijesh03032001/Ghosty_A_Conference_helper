import {
  byLabel,
  byText,
  captureTypedNote,
  cleanUpOnFailure,
  deleteContactFromDraft,
  removeTestContacts,
  runId,
  tap,
  waitForDraft
} from '../helpers';

describe('Flow 6: follow-up', () => {
  // Start clean: remove contacts a crashed earlier run may have left.
  before(() => removeTestContacts('Sofia Marin'));
  afterEach(cleanUpOnFailure('Sofia Marin'));

  it('rewrites a draft shorter and marks the follow-up as sent', async () => {
    await captureTypedNote(
      `Met Sofia Marin, a product manager at Tailspin ${runId}. She offered to refer me to her team ` +
        'and asked me to send a short note on Thursday with my portfolio.'
    );
    await waitForDraft();

    await tap(byLabel('Cover Letter'));
    const draft = await $('-ios predicate string:type == "XCUIElementTypeTextView"');
    const original = (await draft.getAttribute('value')) ?? '';
    await tap(byLabel('Make shorter'));
    await browser.waitUntil(async () => ((await draft.getAttribute('value')) ?? '') !== original, {
      timeout: 90_000,
      timeoutMsg: 'The draft was not rewritten.'
    });
    expect(((await draft.getAttribute('value')) ?? '').length).toBeLessThan(original.length);

    await tap(byLabel('Copy cover letter'));
    await driver.execute('mobile: alert', { action: 'accept', buttonLabel: 'Yes, mark sent' });
    await byText('Sent on').waitForExist({ timeout: 30_000 });

    await deleteContactFromDraft();
  });
});
