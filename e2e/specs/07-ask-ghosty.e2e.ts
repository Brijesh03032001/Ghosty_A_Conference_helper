import {
  byId,
  byLabel,
  captureTypedNote,
  cleanUpOnFailure,
  deleteOpenContact,
  goToTab,
  hideKeyboard,
  record,
  removeTestContacts,
  runId,
  scrollTo,
  tap,
  typeInto,
  waitForDraft
} from '../helpers';

describe('Flow 7: Ask Ghosty', () => {
  const name = 'Priya Raman';
  const company = `Northwind Robotics ${runId}`;

  before(() => removeTestContacts(name));
  afterEach(cleanUpOnFailure(name));

  it('finds someone by what was said, not by a keyword in their title', async () => {
    await captureTypedNote(
      `Met ${name}, a staff engineer at ${company}. She builds robot arms that pick orders in warehouses and offered to introduce me to her team. Follow up on Friday.`
    );
    await waitForDraft();
    await tap(byLabel('Back'));

    // "industrial automation" appears nowhere in what was captured.
    await goToTab('Wand');
    await typeInto('ask-input', 'Who could help me break into industrial automation?');
    await hideKeyboard();
    const started = Date.now();
    await tap(byId('ask-submit'));
    await byId('ask-answer').waitForExist({ timeout: 60_000 });
    const ms = Date.now() - started;

    // Includes indexing the contact just added (its first search).
    record('ask', { ms });

    // She is among the matches; open her from there and clean up.
    const result = await scrollTo(`name == "ask-result" AND label CONTAINS "${name}"`);
    await result.click();
    await byLabel('Edit contact details').waitForExist();
    await deleteOpenContact();
  });
});
