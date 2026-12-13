import { execFileSync } from 'node:child_process';
import path from 'node:path';

import {
  byId,
  byLabel,
  cleanUpOnFailure,
  deleteContactFromDraft,
  record,
  removeTestContacts,
  simulatorUdid,
  tap,
  waitForDraft
} from '../helpers';

// One of the generated eval cards (fictional person): angled on a desk, with a tagline to ignore.
const CARD = path.join(__dirname, '..', '..', 'evals', 'cards', 'images', '06-tagline-angled.jpg');

describe('Flow 8: business card scan', () => {
  before(async () => {
    await removeTestContacts('Ethan Brooks');
    // The newest photo is first in the picker.
    execFileSync('xcrun', ['simctl', 'addmedia', simulatorUdid(), CARD]);
  });
  afterEach(cleanUpOnFailure('Ethan Brooks'));

  it('reads a photographed card into the review form, then saves the contact', async () => {
    await tap(byId('open-scan'));
    await tap(byId('card-choose-photo'));

    // The iOS photo picker. Each photo's label is "Photo, <date>"; the newest comes first.
    const photo = $('-ios predicate string:type == "XCUIElementTypeImage" AND label BEGINSWITH "Photo,"', { strict: false });
    await photo.waitForExist({ timeout: 30_000 });
    await photo.click();
    const started = Date.now();
    await byId('card-read-notice').waitForExist({ timeout: 60_000 });
    record('card-scan', { ms: Date.now() - started });

    expect(await byId('qr-name').getAttribute('value')).toBe('Ethan Brooks');
    expect(await byId('qr-role').getAttribute('value')).toBe('Talent Acquisition Partner');
    // Not the tagline ("Caring for every community since 1952").
    expect(await byId('qr-company').getAttribute('value')).toBe('Harborview Health');
    expect(await byId('qr-email').getAttribute('value')).toBe('ethan.brooks@harborviewhealth.org');

    await tap(byLabel('Add contact'));
    expect(await waitForDraft()).toBe('Ethan Brooks · Talent Acquisition Partner · Harborview Health');
    await deleteContactFromDraft();
  });
});
