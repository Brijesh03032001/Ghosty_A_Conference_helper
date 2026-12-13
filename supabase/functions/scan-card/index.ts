// Edge Function `scan-card`: reads a photographed business card into contact
// fields with a CreateAI vision model. The photo is not stored anywhere; the
// app shows the fields for review before anything is saved.

import { requireUser } from '../_shared/auth.ts';
import { readCard } from '../_shared/card.ts';
import { HttpError, json, readJson, serve } from '../_shared/http.ts';

// The app sends a JPEG at most 1280 px wide (usually 100-300 KB), base64-encoded.
const MAX_BODY_BYTES = 3_000_000;

serve(async (request) => {
  const user = await requireUser(request);
  const body = await readJson<{ imageBase64?: unknown; mimeType?: unknown }>(request, MAX_BODY_BYTES);

  const image = typeof body.imageBase64 === 'string' ? body.imageBase64 : '';
  const mimeType = typeof body.mimeType === 'string' && /^image\/(jpeg|png|webp)$/.test(body.mimeType) ? body.mimeType : 'image/jpeg';
  if (image.length < 1000) {
    throw new HttpError(400, 'bad_image', 'No usable photo was received.');
  }

  const started = Date.now();
  const reading = await readCard(image, mimeType);
  console.log(`[scan-card] user=${user.id.slice(0, 8)} isCard=${reading.isCard} ms=${Date.now() - started}`);

  if (!reading.isCard) {
    throw new HttpError(422, 'not_a_card', 'That photo doesn’t look like a business card. Try again, or enter the details by hand.');
  }
  return json(reading);
});
