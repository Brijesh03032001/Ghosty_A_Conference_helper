// Reads a photographed business card into contact fields with a CreateAI
// vision model. Shared by the `scan-card` function and the eval suite, so the
// eval measures exactly what the app runs.

import { visionJson } from './createai.ts';
import { HttpError } from './http.ts';

/** Same field names as the app's ScannedContact (src/services/qr.ts). */
export interface CardContact {
  name: string;
  title: string;
  company: string;
  email: string;
  phone: string;
  url: string;
  note: string;
}

export interface CardReading {
  isCard: boolean;
  contact: CardContact;
  /** Fields the model could not read with confidence. */
  uncertainFields: Array<keyof CardContact>;
}

const FIELDS: Array<keyof CardContact> = ['name', 'title', 'company', 'email', 'phone', 'url', 'note'];

const INSTRUCTIONS = `You read business cards for Ghosty, a conference networking app.
The image is a photo of one business card (it may be angled, dim or partly blurred).

Rules:
1. Copy only text printed on the card. Never guess, complete or invent a value. If a field is not on the card, use "".
2. name: the person's full name as printed, with accents kept.
3. title: their job title only. company: the organisation's name only (from the logo text if that's the only place it appears), without taglines or slogans.
4. email: exactly as printed. phone: the main phone number as printed. url: their LinkedIn URL if printed, otherwise their personal or company website.
5. note: anything else useful that is printed (e.g. a second phone, an address, a booth number), in one short line, otherwise "".
6. uncertainFields: list any field whose characters you could not read clearly.
7. If the image is not a business card, set "isCard" to false and leave every field "".

Return JSON with exactly this shape:
{"isCard": true, "name": "", "title": "", "company": "", "email": "", "phone": "", "url": "", "note": "", "uncertainFields": []}`;

function text(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  const cleaned = value.replace(/\s+/g, ' ').trim();
  return /^(null|none|n\/a|unknown)$/i.test(cleaned) ? '' : cleaned.slice(0, max);
}

/** Validate a model answer into a CardReading. Exported for tests. */
export function cleanCardReading(raw: Record<string, unknown>): CardReading {
  const contact: CardContact = {
    name: text(raw.name, 120),
    title: text(raw.title, 120),
    company: text(raw.company, 120),
    email: text(raw.email, 200).replace(/\s+/g, '').toLowerCase(),
    phone: text(raw.phone, 40),
    url: text(raw.url, 200).replace(/\s+/g, ''),
    note: text(raw.note, 200)
  };
  if (contact.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contact.email)) {
    contact.note = [contact.note, `Email as read: ${contact.email}`].filter(Boolean).join(' · ');
    contact.email = '';
  }
  const uncertain = Array.isArray(raw.uncertainFields)
    ? raw.uncertainFields.filter((field): field is keyof CardContact => FIELDS.includes(field as keyof CardContact))
    : [];
  const isCard = raw.isCard !== false && Boolean(contact.name || contact.company || contact.email);
  return { isCard, contact, uncertainFields: [...new Set(uncertain)] };
}

/** `imageBase64` is raw base64 or a data URI; JPEG, PNG or WebP. */
export async function readCard(imageBase64: string, mimeType = 'image/jpeg'): Promise<CardReading> {
  const dataUri = imageBase64.startsWith('data:') ? imageBase64 : `data:${mimeType};base64,${imageBase64}`;
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=\s]+$/.test(dataUri.slice(0, 4000))) {
    throw new HttpError(400, 'bad_image', 'Send a JPEG, PNG or WebP photo of the card.');
  }
  const raw = await visionJson<Record<string, unknown>>(INSTRUCTIONS, dataUri);
  return cleanCardReading(raw && typeof raw === 'object' ? raw : {});
}
