# Architecture

## App flow

1. **Sign in.** Email + password (Supabase Auth, "Confirm email" off, so no email is sent). Creating an account signs you in; a database trigger creates the empty profile row.
2. **Onboarding.** Name, title, school, career goal, target roles, skills. The AI uses these for scoring and drafting.
3. **Events.** Add an event with its page link, exhibitor list link or pasted list → the `ai` function (`plan_event`) reads the pages and returns a ranked company plan → saved to `events.companies`.
4. **Quick capture (2 taps).** On the Capture tab: tap the mic, talk, tap again. The recorder saves each 15-second chunk to app storage and transcribes it while you talk. Tap 2 turns the recording into an item in the offline queue, which runs: transcribe any chunk not yet transcribed → `analyze_capture` → save contact, capture and score → `draft_followups`. Then the app opens the Draft screen, with anything the AI was unsure about flagged. If the person is already a contact (same email, or same name at the same company), the conversation is added to them and their page opens instead.
5. **Booth capture.** From an event's company list, Attend Booth opens a sheet with voice or text and a review step before saving.
   - Voice: `expo-av` records mono AAC → `transcribe` function → Whisper via CreateAI → the local file is deleted.
   - The transcript goes to `ai` (`analyze_capture`) → contact card + summary + key points + next steps.
   - You review and correct it, then save: the contact (with its score) and the capture are written to Postgres, then `draft_followups` writes the drafts.
   - Offline, or if the AI can't be reached, *Save offline · sync later* hands the note or recording to the offline queue.
6. **Follow up.** A queue ranked by score × urgency. Each draft (LinkedIn, email, cover letter) can be edited or rewritten (`rewrite_draft`: shorter, formal, skill highlight), opened in Mail or LinkedIn, and marked as sent.
7. **Ask Ghosty (Wand tab).** The app sends only the question to `ai` (`ask_network`). The function retrieves the best matches from the user's own contacts with hybrid search, and the model answers from those matches only (see below). If the server can't be reached, a keyword match runs on the phone instead.
8. **Add a contact.** A MECARD QR of your profile that phone cameras save as a contact. *Scan* reads someone else's code (MECARD, vCard, mailto, LinkedIn) with `expo-camera`; *Business card* takes or picks a photo (`expo-image-picker`), shrinks it on the phone (1280 px, JPEG 70%, `expo-image-manipulator`) and sends it to the `scan-card` function; or you type the details. Every route ends in the same review form, then the offline queue.
9. **Reminders.** With reminders on, each pending follow-up has a local notification at 9 AM on its due day; overdue ones roll into one daily nudge. Tapping one opens the draft.
10. **Live sync.** Changes made on another device (or anywhere in the database) appear without a refresh.

## Offline queue and recorder

- **Queue** (`useQueueStore`). Each capture is an item persisted per user in AsyncStorage (`ghosty.queue.v1.<userId>`), with its audio in `Documents/ghosty-captures/<captureId>/`. Steps run in order and each result is saved, so a retry continues where it stopped: transcribe → analyze → save → drafts. The contact and capture ids are fixed when the item is created, so saving twice upserts the same rows.
- **When it syncs.** On enqueue, when NetInfo reports a connection, and when the app returns to the foreground. Network and transient AI errors retry with backoff (5 s, 15 s, 45 s, 2 min 15 s, then every 5 min); a memo with no speech or no name waits for you (*Process*, *Edit as text* or *Discard*).
- **Recorder** (`useRecorderStore`). One shared `expo-av` recorder, rotated every 15 seconds. Each finished chunk is moved out of the cache into the capture's folder, written to a recording marker (`ghosty.recording.v1.<userId>`) and transcribed live.
- **Interruptions.** Going to the background pauses the recording (the chunk so far is saved). On return, Ghosty checks that microphone access is still granted. If the app is killed, the next launch turns the marker into a recovered memo; only the unfinished chunk is lost.
- **Cleanup.** Audio is deleted once its capture is saved or discarded. At startup, audio folders that no account's queue or marker refers to are removed; another account's unsynced captures on the same phone are kept. Saved file paths are rebuilt under the current documents folder, since iOS can move it when the app updates.

## Ask Ghosty, cards, live sync and reminders

- **Search index** (`contact_search`, migration `20261212200000`). One row per contact: the text from `buildSearchDocument()` (who they are plus their latest conversations), a pgvector `vector(1536)` embedding (CreateAI `te3s`), a generated `tsvector` for full-text search, and a `content_hash`. RLS limits it to the owner, and a row disappears with its contact.
- **Indexing** happens inside `ask_network`, as the signed-in user (PostgREST with the caller's token, so RLS applies): it rebuilds every contact's document, re-embeds only those whose hash changed, and upserts them. The question is embedded in the same request.
- **Ranking** (`search_contacts`, SQL, `security invoker`). A keyword leg (the question minus question words, OR-ed, `ts_rank_cd`) and a meaning leg (cosine distance on an HNSW index) are merged with reciprocal rank fusion, `1/(60 + rank)` per leg. The top 8 go to the model, which picks up to 5 and must name only people it was given. Each result says which leg found it.
- **Business cards** (`scan-card`). The photo is read by a CreateAI vision model (Claude Haiku 5.5 by default) and cleaned (`cleanCardReading`: placeholders dropped, invalid emails moved to the note). Nothing is stored; the fields only prefill the form.
- **Live sync** (`src/sync/liveSync.ts`). One Realtime channel subscribes to row changes on the user's 5 tables. Inserts and updates are filtered to the user and checked against RLS by Realtime. Deletes can't be filtered or RLS-checked (the row is gone), so they are subscribed unfiltered and arrive as a bare id; the app only removes ids it already holds. Changes are applied to the store in place, idempotently, so this device's own writes echo harmlessly. Realtime doesn't replay missed changes, so each (re)subscribe reloads the data in the background; while offline (or simulating offline) the channel is closed. The app records each change's delay from the server's commit time (Profile → Developer).
- **Reminders** (`src/notifications/`). `planReminders()` (pure) decides what should be scheduled; `syncReminders()` changes only notifications whose time or text changed, and never touches other apps' or non-Ghosty ones. iOS keeps at most 64 pending notifications, so the earliest 60 are kept. Settings are per device.

## Monitoring and tests

- **Sentry** (`src/lib/monitoring.ts`) starts only when `EXPO_PUBLIC_SENTRY_DSN` is set. It records crashes and unhandled errors (a crash screen offers a way back), crash-free sessions, React Navigation screen loads, the startup time, captures that fail to sync for good, and unexpected recorder failures. It sends the account id only: no transcripts, contact details or console output.
- **Startup time** runs from the first line of JavaScript (`src/lib/startup.ts`, imported first in `index.ts`) to the first frame of the first usable screen with the user's data loaded. Each sample is logged, kept on the phone (Profile → Developer) and sent to Sentry as a span.
- **Unit tests** (Jest, `npm test`) cover aging, scoring, due dates, QR reading and writing, the offline fetch guard, the queue's sync, retry, crash-recovery and cleanup rules, and how a capture attaches to an existing contact. Native modules and the network are mocked.
- **Database tests** (Deno, `npm run test:deno`) apply the real migrations to a local Postgres (PGlite with pgvector) and check RLS on the search table, the hybrid ranking, cascades, the card source and the Realtime tables. The same command tests the card-reading cleanup and the eval scorers.
- **AI evals** (`npm run eval`) score extraction, card reading and search with the production prompts and SQL: see [evals/README.md](evals/README.md).
- **End-to-end tests** (Appium + WebdriverIO, `npm run e2e`) drive the app on an iOS simulator against the real backend: see [e2e/README.md](e2e/README.md).

## Code map

| Path | Role |
|---|---|
| `App.tsx` | Setup check, then the navigator |
| `src/navigation/` | React Navigation: root stack (auth gate + Event/Contact/Draft/QR/Scan), 5 tabs, custom tab bar |
| `src/lib/supabase.ts` | Supabase client (session stored in AsyncStorage; all requests go through the offline guard) |
| `src/lib/monitoring.ts` | Sentry setup, error reports, breadcrumbs, startup timing |
| `src/store/useGhostyStore.ts` | Zustand store: loads and mutates all user data; derives live aged scores |
| `src/store/useRecorderStore.ts` | Zustand store: the one shared expo-av recorder (15 s chunks, live transcript, pause/resume, recovery marker) |
| `src/store/useQueueStore.ts` | Zustand store: the offline capture queue and its sync steps, retries and triggers |
| `src/offline/` | Durable audio files and the NetInfo connection store (with a dev-only "simulate offline" switch) |
| `src/services/qr.ts` | Parses contact QR codes (MECARD, vCard, mailto, LinkedIn) |
| `src/sync/liveSync.ts` | Supabase Realtime subscription, gap reload, offline pause, latency samples |
| `src/notifications/` | Follow-up reminder planning, scheduling, settings and tap routing |
| `src/components/RecordingBanner.tsx` | App-wide recording / processing indicator |
| `src/services/aging.ts` | Relationship aging (10% per week without action) |
| `src/services/db.ts` | Table access and snake_case ↔ camelCase mapping |
| `src/services/ai.ts` | Calls the Edge Functions; reads recordings as base64 |
| `src/services/scoring.ts` | Transparent Connection Value Score |
| `supabase/migrations/` | Schema, triggers and Row-Level Security policies |
| `supabase/functions/ai` | AI tasks: prompts plus output validation, and Ask Ghosty retrieval |
| `supabase/functions/transcribe` | Whisper transcription |
| `supabase/functions/scan-card` | Business-card reading |
| `supabase/functions/_shared` | CreateAI client (text, vision, embeddings, audio), session check, user-scoped REST, search documents, card reader, HTTP helpers, page reader |
| `supabase/tests/` | Database tests on the real migrations (Deno + PGlite) |
| `evals/` | AI evals and their results |
| `src/**/__tests__/` | Jest unit tests |
| `e2e/` | Appium end-to-end tests and measurement scripts |

## Security model

- **What the app holds.** It bundles only the Supabase URL and **publishable** key, both meant to be public.
- **Database access.** Every table has Row-Level Security: users can only read and write their own rows, and a row can only reference the same user's events and contacts.
- **AI functions.** The functions reject any request that lacks a valid user session; the publishable key alone isn't enough. The CreateAI token lives only in Edge Function secrets. When a function reads or writes data (Ask Ghosty's index), it does so with the caller's own token, so RLS still applies; no function uses the service-role key.
- **Search and sync.** `search_contacts` is `security invoker` and only callable by signed-in users. Realtime sends an inserted or updated row only to subscribers whose RLS policies allow reading it. A delete reaches every subscriber of that table as the deleted row's id (a random UUID) and nothing else; no row contents are sent.
- **Card photos** are sent for reading and never stored.
- **Audio.** It stays in the app's own storage only until its capture is saved (or discarded), is sent for transcription, and is never stored on the server.
- **On the phone.** Unsynced captures (transcripts and audio) are kept per account so signing out doesn't lose them; they sync on that account's next sign-in.

## CreateAI notes

These were confirmed against the live API and differ from parts of the docs:
- The answer is a string at the top-level `response` field.
- `model_params.system_prompt` is ignored, so instructions go at the start of `query`.
- **Whisper:** use `request_source: "override_params"` with `openai` / `whisper-1`. Whisper treats `query` as a context hint, so send a short phrase, not instructions.
- **Unknown models:** an unknown or retired model name can silently fall back to another model. The functions log the model that actually answered.
- **Embeddings:** `POST /embeddings` with `embeddings_provider`/`embeddings_model` and `query` as a list; the answer is `response: number[][]`.
- **Vision:** `endpoint: "vision"` with the image as a `data:` URI in `image_file`; the answer is text like a query.
