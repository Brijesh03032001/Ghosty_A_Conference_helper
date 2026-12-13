// Edge Function `transcribe`: speech-to-text with Whisper through ASU CreateAI.
// The app sends a base64 .m4a recording; the audio is not stored anywhere.

import { requireUser } from '../_shared/auth.ts';
import { transcribe } from '../_shared/createai.ts';
import { HttpError, json, readJson, serve } from '../_shared/http.ts';

// About 3.5 minutes of the app's 64 kbps mono AAC, once base64-encoded.
const MAX_BODY_BYTES = 2_500_000;

serve(async (request) => {
  const user = await requireUser(request);
  const body = await readJson<{ audioBase64?: unknown }>(request, MAX_BODY_BYTES);

  const audio = typeof body.audioBase64 === 'string' ? body.audioBase64.replace(/^data:[^,]*,/, '') : '';
  if (audio.length < 100 || !/^[A-Za-z0-9+/=\s]+$/.test(audio.slice(0, 2000))) {
    throw new HttpError(400, 'bad_audio', 'No usable audio was received.');
  }

  const started = Date.now();
  const text = await transcribe(audio);
  console.log(`[transcribe] user=${user.id.slice(0, 8)} chars=${text.length} ms=${Date.now() - started}`);

  if (!text) {
    throw new HttpError(422, 'no_speech', 'No speech was detected in the recording.');
  }
  return json({ text });
});
