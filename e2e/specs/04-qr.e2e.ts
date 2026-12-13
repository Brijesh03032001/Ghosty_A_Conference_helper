import {
  byId,
  byLabel,
  cleanUpOnFailure,
  deleteOpenContact,
  hideKeyboard,
  removeTestContacts,
  runId,
  tap,
  typeInto,
  waitForDraft
} from '../helpers';

async function enterCard(fields: Record<string, string>) {
  await tap(byId('open-scan'));
  await tap(byId('enter-manually'));
  for (const [id, value] of Object.entries(fields)) {
    await typeInto(id, value);
    await hideKeyboard();
  }
  await tap(byLabel('Add contact'));
}

describe('Flow 4: add by QR', () => {
  const email = `jordan.${runId.toLowerCase()}@example.com`;
  const company = `Fabrikam ${runId}`;

  // Start clean: remove contacts a crashed earlier run may have left.
  before(() => removeTestContacts('Jordan Ellis'));
  afterEach(cleanUpOnFailure('Jordan Ellis'));

  it('adds a contact from card details, keeping them exactly as given', async () => {
    await enterCard({
      'qr-name': 'Jordan Ellis',
      'qr-role': 'Staff Engineer',
      'qr-company': company,
      'qr-email': email,
      'qr-conversation': 'Talked about Kubernetes upgrades. Follow up next week.'
    });
    expect(await waitForDraft()).toBe(`Jordan Ellis · Staff Engineer · ${company}`);
    await tap(byLabel('Back'));
  });

  it('adds a second scan of the same person to their existing contact', async () => {
    await enterCard({ 'qr-name': 'Jordan E.', 'qr-email': email });
    await byId('added-to-contact').waitForExist({ timeout: 120_000 });
    await deleteOpenContact();
  });
});
