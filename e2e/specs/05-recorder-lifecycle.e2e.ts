import {
  byId,
  byLabel,
  byText,
  cleanUpOnFailure,
  deleteContactFromDraft,
  deleteOpenContact,
  discardRecoveredMemos,
  record,
  removeTestContacts,
  restartGhosty,
  scrollTo,
  speak,
  spokenContact,
  tap,
  voiceEnabled,
  waitForDraft
} from '../helpers';

/** Record past the first 15-second chunk, then force-quit Ghosty. */
async function recordThenForceQuit(words: string) {
  await tap(byLabel('Start voice capture'));
  await byLabel('Stop recording').waitForExist();
  const startedAt = Date.now();
  speak(words);
  await driver.pause(Math.max(0, 17_000 - (Date.now() - startedAt)));
  await restartGhosty();
}

const RECOVERED = 'Recovered from a recording that was interrupted';
const HANNAH = spokenContact('Hannah Okoye', 'Security Engineer', 'Cloudflare');
const LEO = spokenContact('Leo Park', 'Engineer', 'Notion');

(voiceEnabled ? describe : describe.skip)('Flow 5: recorder lifecycle', () => {
  // Start clean: remove contacts a crashed earlier run may have left.
  before(async () => {
    await removeTestContacts(HANNAH.row, LEO.row);
    await discardRecoveredMemos();
  });
  afterEach(cleanUpOnFailure(HANNAH.row, LEO.row));

  it('pauses when Ghosty leaves the screen and resumes without losing what was said', async () => {
    await tap(byLabel('Start voice capture'));
    await byLabel('Stop recording').waitForExist();
    speak('I met Hannah Okoye, a security engineer at Cloudflare.');

    await driver.execute('mobile: backgroundApp', { seconds: 3 });
    await byId('paused-card').waitForExist({ timeout: 20_000 });
    await tap(byLabel('Resume recording'));
    await byLabel('Stop recording').waitForExist();
    speak('She asked me to email her my resume tomorrow.');
    await tap(byLabel('Stop recording'));

    expect(await waitForDraft()).toMatch(HANNAH.heard);
    await deleteContactFromDraft();
  });

  it('recovers a recording cut off by a force-quit, every time', async function () {
    const runs = Number(process.env.E2E_RECOVERY_RUNS ?? 1);
    this.timeout(runs * 120_000);
    let recovered = 0;
    for (let run = 1; run <= runs; run += 1) {
      await recordThenForceQuit('Recovery check. I met Leo Park, a backend engineer at Notion, who offered a referral.');
      const ok = await byText(RECOVERED)
        .waitForExist({ timeout: 30_000 })
        .then(
          () => true,
          () => false
        );
      record('crash-recovery', { run, recovered: ok });
      if (ok) {
        recovered += 1;
        await tap(byId('discard-recovered'));
        await byText(RECOVERED).waitForExist({ reverse: true });
      }
    }
    expect(recovered).toBe(runs);
  });

  it('turns a recovered recording into a contact', async () => {
    await recordThenForceQuit('I met Leo Park, a backend engineer at Notion. He offered me a referral and said to follow up Monday.');
    await byText(RECOVERED).waitForExist({ timeout: 30_000 });
    await tap(byId('process-recovered'));
    // Done when the memo has left "Saved on this phone" and is a contact.
    await byId('sync-queue').waitForExist({ reverse: true, timeout: 150_000 });
    const row = await scrollTo((LEO.row as { where: string }).where);
    await row.click();
    await deleteOpenContact();
  });
});
