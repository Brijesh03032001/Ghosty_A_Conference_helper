import {
  byLabel,
  byText,
  captureTypedNote,
  cleanUpOnFailure,
  deleteContactNamed,
  goToTab,
  removeTestContacts,
  runId,
  runRemoteSql,
  scrollTo,
  tap,
  waitForCapture,
  waitForDraft
} from '../helpers';

describe('Flow 9: live sync and reminders', () => {
  const name = 'Omar Haddad';
  const company = `Contoso Design ${runId}`;

  before(() => removeTestContacts(name));
  afterEach(cleanUpOnFailure(name));

  it('shows a change made on another device without a refresh', async () => {
    await captureTypedNote(`Met ${name}, a product designer at ${company}. Talked about design systems. Follow up next week.`);
    await waitForDraft();
    await tap(byLabel('Back'));
    await goToTab('FollowUp');
    await byText(name).waitForExist();

    // "Another device" renames the role. Only this run's contact matches (the company has the run id).
    const newRole = `Design Director ${runId}`;
    runRemoteSql(`update public.contacts set role = '${newRole}' where company = '${company}'`);
    await byText(newRole).waitForExist({ timeout: 15_000, timeoutMsg: 'The change from the server never appeared.' });

    await deleteContactNamed(name);
  });

  it('opens the follow-up draft when a reminder is tapped', async () => {
    await waitForCapture();
    await goToTab('Profile');
    const toggle = await scrollTo('name == "reminders-switch"');
    if ((await toggle.getAttribute('value')) !== '1') await toggle.click();
    // Notification permission must already be allowed on this simulator (see e2e/README.md).
    expect(await toggle.getAttribute('value')).toBe('1');

    const send = await scrollTo('name == "send-test-reminder"');
    await send.click();

    // The banner belongs to SpringBoard, not the app.
    await driver.updateSettings({ defaultActiveApplication: 'com.apple.springboard' });
    try {
      const banner = $('-ios predicate string:label CONTAINS "Follow up with" OR label CONTAINS "Ghosty reminder"', { strict: false });
      await banner.waitForExist({ timeout: 20_000 });
      await banner.click();
    } finally {
      await driver.updateSettings({ defaultActiveApplication: 'auto' });
    }
    await byLabel('Contact details and score').waitForExist({ timeout: 20_000 });
  });
});
