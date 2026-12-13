/**
 * Contact QR codes. Ghosty's own QR is a MECARD of the user's profile; the
 * reader also accepts vCard and plain mailto: / LinkedIn links, and returns
 * null for anything else.
 */

import { UserProfile } from '../types';

export interface ScannedContact {
  name: string;
  email: string;
  phone: string;
  url: string;
  title: string;
  company: string;
  note: string;
}

const EMPTY: ScannedContact = { name: '', email: '', phone: '', url: '', title: '', company: '', note: '' };

// ---------------------------------------------------------------------------
// Writing (Ghosty's own QR and share text)
// ---------------------------------------------------------------------------

function escapeMecard(value: string) {
  return value.replace(/([\\;,:"])/g, '\\$1').replace(/\s+/g, ' ').trim();
}

/** The user's card as a MECARD, which iPhone and Android cameras offer to save as a contact. */
export function buildMecard(profile: UserProfile): string {
  const parts = [`N:${escapeMecard(profile.name)}`];
  if (profile.email) parts.push(`EMAIL:${escapeMecard(profile.email)}`);
  const url = profile.linkedin || profile.links[0]?.value;
  if (url) parts.push(`URL:${escapeMecard(url)}`);
  const note = [profile.title, profile.school].filter(Boolean).join(' · ');
  if (note) parts.push(`NOTE:${escapeMecard(note)}`);
  return `MECARD:${parts.join(';')};;`;
}

/** Plain-text version of the same card, for the share sheet. */
export function buildShareText(profile: UserProfile): string {
  return [
    profile.name,
    [profile.title, profile.school].filter(Boolean).join(' · '),
    profile.email,
    profile.linkedin,
    ...profile.links.map((link) => `${link.label}: ${link.value}`)
  ]
    .filter(Boolean)
    .join('\n');
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

/** Split on separators not escaped with a backslash. Escapes are kept, so a part can be split again. */
function splitUnescaped(value: string, separator: string): string[] {
  const parts: string[] = [];
  let current = '';
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index];
    if (char === '\\' && index + 1 < value.length) {
      current += char + value[index + 1];
      index += 1;
    } else if (char === separator) {
      parts.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  parts.push(current);
  return parts;
}

const unescapeMecard = (value: string) => value.replace(/\\(.)/g, '$1');

/** MECARD N: "Last,First" → "First Last"; an escaped comma ("King\, Jr.") stays part of the name. */
function displayName(raw: string) {
  const [last, first] = splitUnescaped(raw, ',').map((part) => unescapeMecard(part).trim());
  return first ? `${first} ${last}`.trim() : (last ?? '').trim();
}

/** Ghosty's own QR writes NOTE as "title · school/company". */
function splitNote(note: string): Pick<ScannedContact, 'title' | 'company' | 'note'> {
  const parts = note.split(' · ').map((part) => part.trim());
  if (parts.length === 2 && parts[0] && parts[1]) return { title: parts[0], company: parts[1], note: '' };
  return { title: '', company: '', note: note.trim() };
}

function parseMecard(raw: string): ScannedContact | null {
  const body = raw.replace(/^MECARD:/i, '');
  const contact: ScannedContact = { ...EMPTY };
  for (const field of splitUnescaped(body, ';')) {
    const colon = field.indexOf(':');
    if (colon < 0) continue;
    const key = field.slice(0, colon).toUpperCase();
    const raw = field.slice(colon + 1);
    const value = unescapeMecard(raw).trim();
    if (!value) continue;
    if (key === 'N') contact.name = displayName(raw);
    else if (key === 'EMAIL' && !contact.email) contact.email = value;
    else if (key === 'TEL' && !contact.phone) contact.phone = value;
    else if (key === 'URL' && !contact.url) contact.url = value;
    else if (key === 'ORG') contact.company = value;
    else if (key === 'NOTE') Object.assign(contact, splitNote(value));
  }
  return contact.name || contact.email ? contact : null;
}

function parseVcard(raw: string): ScannedContact | null {
  const contact: ScannedContact = { ...EMPTY };
  // Unfold continuation lines (RFC 6350 §3.2).
  const lines = raw.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  for (const line of lines) {
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const key = line.slice(0, colon).split(';')[0]?.toUpperCase() ?? '';
    const value = line
      .slice(colon + 1)
      .replace(/\\n/gi, ' ')
      .replace(/\\([,;\\])/g, '$1')
      .trim();
    if (!value) continue;
    if (key === 'FN') contact.name = value;
    else if (key === 'N' && !contact.name) {
      const [last = '', first = ''] = value.split(';').map((part) => part.trim());
      contact.name = `${first} ${last}`.trim();
    }
    else if (key === 'EMAIL' && !contact.email) contact.email = value;
    else if (key === 'TEL' && !contact.phone) contact.phone = value;
    else if (key === 'URL' && !contact.url) contact.url = value;
    else if (key === 'ORG') contact.company = value.split(';')[0] ?? value;
    else if (key === 'TITLE') contact.title = value;
    else if (key === 'NOTE') contact.note = value;
  }
  return contact.name || contact.email ? contact : null;
}

export function parseContactQr(raw: string): ScannedContact | null {
  const text = raw.trim();
  if (!text) return null;
  if (/^MECARD:/i.test(text)) return parseMecard(text);
  if (/^BEGIN:VCARD/i.test(text)) return parseVcard(text);
  if (/^mailto:/i.test(text)) {
    const email = decodeURIComponent(text.replace(/^mailto:/i, '').split('?')[0] ?? '');
    return email ? { ...EMPTY, email } : null;
  }
  if (/linkedin\.com\/in\//i.test(text)) return { ...EMPTY, url: text };
  return null;
}

/** A short note for the AI, so a QR contact is scored like any other capture. */
export function describeQrContact(contact: ScannedContact, conversation: string, via: 'qr' | 'card' = 'qr') {
  const who = [contact.name, contact.title, contact.company ? `at ${contact.company}` : ''].filter(Boolean).join(', ');
  const how = via === 'card' ? 'from their business card' : 'by scanning their QR code';
  return [`Exchanged contact details with ${who || 'someone'} ${how}.`, conversation.trim()]
    .filter(Boolean)
    .join(' ');
}
