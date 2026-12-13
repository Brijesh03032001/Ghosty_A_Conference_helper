// Shared steps for the Ghosty E2E tests.

import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

import type { ChainablePromiseElement } from 'webdriverio';

export const EXPO_GO = 'host.exp.Exponent';
export const APP_URL = process.env.E2E_APP_URL ?? 'exp://127.0.0.1:8081';

/**
 * Voice tests speak with macOS `say`; the simulator hears it through the Mac's
 * microphone. Set E2E_VOICE=0 to skip them (e.g. with headphones on).
 */
export const voiceEnabled = process.platform === 'darwin' && process.env.E2E_VOICE !== '0';

/** A short id so each run's contacts are new (an existing match would be attached instead). */
export const runId = Date.now().toString(36).slice(-4).toUpperCase();

const quote = (text: string) => text.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
export const byLabel = (label: string) => $(`-ios predicate string:label == "${quote(label)}"`);
/** Text can repeat in a container's label (React Native groups children), so take the first match. */
export const byText = (text: string) => $(`-ios predicate string:label CONTAINS "${quote(text)}"`, { strict: false });
export const byId = (id: string) => $(`~${id}`);

export async function tap(element: ChainablePromiseElement, timeout = 20_000) {
  await element.waitForExist({ timeout });
  await element.click();
}

/**
 * Scroll until an element is on screen and clear of the floating tab bar,
 * then return it. (XCUITest's own "scroll until visible" can't tell when a
 * React Native view is visible and scrolls until it times out.)
 */
export async function scrollTo(predicate: string) {
  const element = $(`-ios predicate string:${predicate}`, { strict: false });
  await element.waitForExist();
  const screen = await driver.getWindowSize();
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const { y } = await element.getLocation();
    const { height } = await element.getSize();
    const top = screen.height * 0.12;
    const bottom = screen.height * 0.82;
    if (y >= top && y + height <= bottom) break;
    const down = y + height > bottom;
    const x = screen.width / 2;
    await driver.execute('mobile: dragFromToForDuration', {
      duration: 0.3,
      fromX: x,
      fromY: screen.height * (down ? 0.7 : 0.35),
      toX: x,
      toY: screen.height * (down ? 0.35 : 0.7)
    });
  }
  return element;
}

// ---------------------------------------------------------------------------
// App lifecycle
// ---------------------------------------------------------------------------

export async function waitForCapture(timeout = 120_000) {
  await byId('open-scan').waitForExist({ timeout });
}

/** Force-quit and reopen Ghosty in Expo Go: a cold start that keeps the phone's storage. */
export async function restartGhosty() {
  await driver.terminateApp(EXPO_GO);
  await driver.execute('mobile: deepLink', { url: APP_URL, bundleId: EXPO_GO });
  await waitForCapture();
}

/** Each spec starts from a cold start on the Capture tab, whatever the last one left open. */
export const openGhosty = restartGhosty;

export async function goToTab(name: 'Capture' | 'Events' | 'FollowUp' | 'Wand' | 'Profile') {
  await tap(byId(`tab-${name}`));
}

/** Profile → Developer → Simulate offline. Every request then fails like a dropped connection. */
export async function setSimulatedOffline(offline: boolean) {
  await goToTab('Profile');
  const toggle = await scrollTo('name == "simulate-offline"');
  await toggle.waitForExist();
  const isOn = (await toggle.getAttribute('value')) === '1';
  if (isOn !== offline) await toggle.click();
  await goToTab('Capture');
}

/** The simulator the session drives (for simctl, e.g. adding a photo). */
export function simulatorUdid(): string {
  const capabilities = driver.capabilities as Record<string, unknown>;
  const udid = capabilities['appium:udid'] ?? capabilities.udid ?? process.env.E2E_UDID;
  if (typeof udid !== 'string') throw new Error('Could not tell which simulator the test is driving.');
  return udid;
}

/**
 * Run SQL on the hosted database with the Supabase CLI, as a stand-in for a
 * change made on another device. Only ever touch rows the test created.
 */
export function runRemoteSql(sql: string) {
  execFileSync('npx', ['supabase', 'db', 'query', '--remote', '--yes', sql], { stdio: 'ignore', timeout: 60_000 });
}

export function speak(text: string) {
  execFileSync('say', ['-r', '165', text]);
}

/**
 * Type into an empty field and check what arrived. Automated typing is much
 * faster than a person's, and a controlled React Native input can drop a few
 * keystrokes while it re-renders, so retype once if the value is wrong.
 */
export async function typeInto(id: string, text: string) {
  const field = byId(id);
  await field.waitForExist();
  for (let attempt = 0; attempt < 2; attempt += 1) {
    await field.click();
    await field.addValue(text);
    if (((await field.getAttribute('value')) ?? '') === text) return;
    await field.clearValue();
    await driver.pause(500);
  }
  expect(await field.getAttribute('value')).toBe(text);
}

export async function hideKeyboard() {
  await driver.execute('mobile: hideKeyboard', {}).catch(() => undefined);
}

// ---------------------------------------------------------------------------
// Ghosty steps
// ---------------------------------------------------------------------------

/** Wait for the Draft screen and return its "name · role · company" line. */
export async function waitForDraft(timeout = 150_000): Promise<string> {
  await byLabel('Contact details and score').waitForExist({ timeout });
  const subtitle = byId('draft-subtitle');
  await subtitle.waitForExist();
  return (await subtitle.getAttribute('label')) ?? '';
}

/** Capture → Type a note instead → analyze → save. Ends on the Draft screen. */
export async function captureTypedNote(note: string) {
  await tap(byLabel('Type a note instead'));
  await typeInto('note-input', note);
  await hideKeyboard();
  await tap(byLabel('Analyze conversation'));
  // Ghosty suggests an existing contact with the same name; tests always add a new one.
  await browser.waitUntil(async () => (await byLabel('Save contact').isExisting()) || (await byLabel('Add to contact').isExisting()), {
    timeout: 90_000,
    timeoutMsg: 'The note was not analyzed.'
  });
  if (await byLabel('Add to contact').isExisting()) await tap(byLabel('New contact'));
  await tap(byLabel('Save contact'));
}

/** From the Draft screen: open the contact and delete it (tests clean up after themselves). */
export async function deleteContactFromDraft() {
  await tap(byLabel('Contact details and score'));
  await deleteOpenContact();
}

export async function deleteOpenContact() {
  const button = await scrollTo('name == "delete-contact"');
  await button.click();
  await driver.execute('mobile: alert', { action: 'accept', buttonLabel: 'Delete' });
  await waitForCapture(30_000).catch(() => undefined);
  await goToTab('Capture');
}

/** Delete a contact from the Capture tab's "Latest connections" list. */
export async function deleteContactNamed(name: string) {
  await goToTab('Capture');
  const row = await scrollTo(`label CONTAINS ", ${quote(name)},"`);
  await row.click();
  await deleteOpenContact();
}

/**
 * After a failed test: remove any contact it created (they're the newest, so
 * they show under "Latest connections"). Never throws.
 */
export type TestContact = string | { where: string };

/**
 * A spoken test contact. Speech recognition can misspell a synthetic voice's
 * names ("Hannah Okoye" came back as "O'Hannon O'Cohen"), so spoken tests
 * check the name or the company, and clean up by role and company.
 */
export function spokenContact(name: string, role: string, company: string) {
  return {
    heard: new RegExp(`${name.split(' ')[0]}|${company}`, 'i'),
    row: { where: `label CONTAINS[c] "${quote(role)}" AND label CONTAINS[c] "${quote(company)}"` } as TestContact
  };
}

/** A contact row's predicate: an exact name, or a predicate for names speech recognition may spell differently. */
const rowPredicate = (contact: TestContact) =>
  typeof contact === 'string' ? `label CONTAINS ", ${quote(contact)},"` : contact.where;

export async function removeTestContacts(...contacts: TestContact[]) {
  try {
    await restartGhosty();
    for (const contact of contacts) {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const predicate = rowPredicate(contact);
        if (!(await $(`-ios predicate string:${predicate}`, { strict: false }).isExisting())) break;
        const row = await scrollTo(predicate);
        await row.click();
        await deleteOpenContact();
      }
    }
  } catch (error) {
    console.warn(`Cleanup after a failed test didn't finish: ${String(error)}`);
  }
}

/**
 * Discard recovered (interrupted) voice memos left by earlier test runs. Only
 * recovered memos are touched; run the tests on a test account.
 */
export async function discardRecoveredMemos() {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const discard = $('~discard-recovered', { strict: false });
    if (!(await discard.isExisting())) return;
    await discard.click();
    await driver.pause(500);
  }
}

/** Mocha hook: clean up only when the test failed (passing tests delete their own contacts). */
export function cleanUpOnFailure(...names: TestContact[]) {
  return async function (this: Mocha.Context) {
    if (this.currentTest?.state === 'failed') await removeTestContacts(...names);
  };
}

// ---------------------------------------------------------------------------
// Measurements: one JSON line per sample in e2e/results/<name>.jsonl
// ---------------------------------------------------------------------------

export function record(name: string, sample: Record<string, unknown>) {
  const dir = path.join(__dirname, 'results');
  mkdirSync(dir, { recursive: true });
  appendFileSync(path.join(dir, `${name}.jsonl`), `${JSON.stringify({ at: new Date().toISOString(), ...sample })}\n`);
}
