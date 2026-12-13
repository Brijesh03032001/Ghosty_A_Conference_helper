# 👻 Ghosty — Never Let a Great Conversation Ghost You

![Ghosty Banner](src/public/banner.png)

> **Most conference conversations are never followed up.** Ghosty turns a short voice memo into a scored contact card and a drafted follow-up, before the context disappears.

## 🏆 Winner — Kiro Spark Challenge 2026

![Winner](src/public/win.png)

Built in a **24-hour AWS-sponsored hackathon** at Arizona State University using Kiro's spec-driven development workflow.
**Frame:** Economics — The Transparency Guardrail.

[![Watch Demo](https://img.shields.io/badge/Watch_Demo-C4302B?style=for-the-badge&logo=youtube&logoColor=white)](https://youtu.be/w4Mj_PnkQ2s)
[![Expo](https://img.shields.io/badge/Expo-000020?style=for-the-badge&logo=expo&logoColor=white)](https://expo.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://typescriptlang.org)
[![Supabase](https://img.shields.io/badge/Supabase-1F7A52?style=for-the-badge&logo=supabase&logoColor=white)](https://supabase.com)
[![Whisper](https://img.shields.io/badge/Whisper_STT-412991?style=for-the-badge)](https://github.com/openai/whisper)
[![ASU CreateAI](https://img.shields.io/badge/ASU_CreateAI-8C1D40?style=for-the-badge)](https://ai.asu.edu/createai-platform)

> **Status:** the hackathon demo has been rebuilt into a real app with a real backend (4 phases), then extended with AI search, business-card scanning, live sync, reminders and an AI eval suite (phase 5). Everything listed under *What works today* runs against live services; nothing is sample data.

---

## What works today

- **Real accounts.** Email + password sign-in (Supabase Auth), then a first-run profile: name, goal, target roles, skills.
- **Backend you own.** Supabase PostgreSQL with **Row-Level Security across 5 data areas** (profiles, events, contacts with scores, follow-ups, conversation captures). Each user can only read and write their own rows; cross-user links are rejected by policy.
- **AI behind a server.** Three Supabase Edge Functions (`ai`, `transcribe`, `scan-card`) hold the **ASU CreateAI** token and verify the caller's session, so no AI key ships in the app.
- **Two taps from conversation to drafted follow-up.** On the Capture screen, tap the mic, talk for ~15 seconds, tap again. Ghosty transcribes, builds and saves the contact card, scores it, writes the drafts and opens them. (The booth flow, which adds a review step, takes 5.) Anything the AI was unsure about is flagged on the draft before you send, and a memo that doesn't say who you met is never saved automatically.
- **Voice capture.** `expo-av` records mono AAC in **15-second chunks** with a live input-level waveform. Each finished chunk is transcribed by **Whisper** while you keep talking, so the transcript appears on screen as you go. Audio is deleted from the phone once the capture is saved and is never stored on the server.
- **Offline-first.** Every capture (voice, typed note or QR) is saved on the phone first: audio in app storage (`expo-file-system`), the queue in AsyncStorage. It syncs when NetInfo reports a connection or the app comes back to the foreground, retrying with backoff (5 s up to every 5 min). Each queued capture carries fixed ids, so a retry never creates a duplicate. The booth sheet offers *Save offline · sync later* when there's no connection.
- **Recorder that survives interruptions.** Leaving the app pauses the recording and keeps what was said; resume or finish when you return. If the app is killed mid-recording, the saved chunks come back as a recovered memo you can process or discard (only the unfinished last chunk, at most ~15 s, is lost). Revoked microphone access is detected when you return.
- **Conversation → contact card.** The AI extracts name, role, company, intent tag and follow-up date (plus key details, a summary and next steps), flags anything it was unsure of, and lets you correct it before saving.
- **Transparent 1–10 Connection Value Score** from role seniority, company tier, career relevance, intent type and recency, with every factor's points shown. A role-based salary range is labelled as an estimate, not market data.
- **Relationship aging.** A contact's score and value drop **10% per week** without action (meeting, a new conversation, or a follow-up), shown as its own line in the breakdown, and the follow-up queue re-ranks on the live score.
- **Event battle plan.** Paste an event page or exhibitor list; the AI reads it and ranks each company for *your* goals, with booth, hiring signal, an opening line and talking points.
- **Follow-up drafts** (LinkedIn note, email, cover letter) written from the actual conversation and your resume highlights, with **3 rewrite modes**: make shorter, more formal, add skill highlight. Open in Mail or LinkedIn, then mark as sent.
- **Ask Ghosty (RAG search).** Ask in plain English ("who could help me break into industrial automation?"). Each contact and their conversations are indexed in Postgres with a **pgvector** embedding and a full-text vector; a SQL function merges meaning and keyword rankings with **reciprocal rank fusion**, and the AI answers from the top 8 matches only, naming which search found each person. The index updates itself: a contact is re-embedded only when its text changes (content hash). Keyword fallback on the phone when offline.
- **Business-card scanning.** Photograph a card (or pick a photo); a **Claude Haiku 5.5** vision model reads name, title, company, email, phone and website into the review form. The photo is shrunk on the phone and never stored.
- **QR in both directions.** Your contact card as a QR any phone camera can save, and a scanner (`expo-camera`) for other people's: Ghosty QR/MECARD, vCard, mailto and LinkedIn codes, or type the details by hand. Someone already in your contacts (same email, or same name at the same company) gets the new conversation added to their page instead of a duplicate.
- **Live sync across devices.** **Supabase Realtime** pushes changes to your contacts, drafts, events and profile from your other devices as they happen, checked against Row-Level Security; a reconnect reloads in the background so nothing missed while offline is lost.
- **Follow-up reminders.** Local notifications (`expo-notifications`) at 9 AM on each follow-up's due day, plus one daily nudge for overdue ones; tapping opens the draft. Rescheduled automatically as contacts change, within iOS's 64-notification limit.
- **React Navigation**: 5 tabs (Capture, Events, Follow Up, Wand, Profile) plus Event, Contact, Draft, QR and Scan screens, with native back gestures.
- **Zustand** for app-wide state, including one shared recorder: the live recording indicator (a banner on every screen and a red dot on the Capture tab) stays in sync, and a quick capture keeps processing while you switch tabs.
- **Edit and re-score** any contact; corrected details can rewrite the drafts. **Delete** a contact together with its notes and drafts.
- **Crash and performance monitoring** with **Sentry** (on when `EXPO_PUBLIC_SENTRY_DSN` is set): crashes and unhandled errors behind a crash screen, crash-free sessions, screen loads, startup time, and captures that fail to sync for good. It sends the account id only, never transcripts or contact details.
- **Tested.** Jest unit tests for scoring, aging, QR, due dates, the offline queue, reminders, live sync and search documents; **database tests** that run the real migrations in a local Postgres (PGlite + pgvector) to check RLS and the search SQL; and **Appium** end-to-end tests that drive the app on an iOS simulator against the real backend, including a network drop mid-recording, the real photo picker, a server-side change syncing in, and tapping a reminder ([e2e/README.md](e2e/README.md)).
- **AI evals.** The production prompts and SQL are scored on labeled sets: contact extraction (3 models compared), card reading (3 vision models, 9 photo conditions) and search ranking (keyword vs meaning vs hybrid). The app's models were chosen from these results ([evals/README.md](evals/README.md)).

## Build phases

| Phase | What | Status |
|---|---|---|
| 1 | Supabase backend, RLS, CreateAI functions, real data everywhere | ✅ Done |
| 2 | React Navigation, 2-tap capture → follow-up path, relationship aging (10%/week), shared recorder with app-wide indicator | ✅ Done |
| 3 | Offline-first queue (FileSystem + AsyncStorage + NetInfo) with retries and duplicate-free sync, recorder lifecycle across background/foreground, crashes and revoked mic access, QR scanning, chunked live transcription | ✅ Done |
| 4 | Sentry and startup timing, unit tests, Appium end-to-end tests including network loss mid-capture | ✅ Done |
| 5 | AI eval suite and model selection, Ask Ghosty hybrid RAG search (pgvector + full-text + RRF), business-card scanning, Supabase Realtime live sync, follow-up reminders, database tests | ✅ Done |

## Measured results

Measured on 12 Dec 2026 in Expo Go on an iPhone 18 Pro simulator (iOS 27.2, MacBook Air), with a **production bundle** (`--no-dev --minify`) and the live Supabase + CreateAI backend. Raw samples are written to `e2e/results/` by the scripts named below.

| What | Result | How |
|---|---|---|
| Startup: JS start → Capture screen with the user's data loaded | **median 1.81 s**, p90 3.02 s (range 1.68–5.67 s) over 20 cold starts | `npm run e2e:startup` reads Ghosty's own startup timer after each force-quit and relaunch |
| Recording recovered after a force-quit mid-memo | **34 of 34** | `npm run e2e:recovery` (30 runs) plus 4 more in suite runs: record past the first 15 s chunk, kill the app, relaunch |
| Taps from "I just met someone" to a drafted follow-up | **2** (draft ready 11.9 s after the second tap) | E2E flow 2, spoken memo |
| Memo recorded across a network drop | kept on the phone, then **synced and drafted 15.8 s after reconnecting** (typed note: 10.0 s) | E2E flow 3 |
| Unit tests | **76 passing** in 10 suites (Jest), plus **18** database and eval-scorer tests (Deno) | `npm test`, `npm run test:deno` |
| End-to-end tests | **16 tests in 10 spec files** (launch + 9 flows). The 12 from phases 1–4 each passed on the production bundle; in the phase 5 run (development bundle) all 11 non-spoken tests passed together, with the 5 spoken ones skipped (Mac volume too low) | `npm run e2e` |

**Phase 5** (same day, development bundle; AI scores from the eval suite, see [evals/README.md](evals/README.md)):

| What | Result | How |
|---|---|---|
| Contact card from a conversation | **100% of 175 fields** right on 25 labeled conversations, 0 made-up fields, $0.0003 and a median 2.8 s per capture (GPT-6 Luna; Claude Sonnet 5.5 scored 99.4%, Claude Haiku 5.5 97.1%) | `npm run eval:extraction` |
| Business card reading | **100% of 96 fields** on 16 generated cards in 9 photo conditions (angled, dim, blurry, tiny, glare…), non-card rejected, median 1.3 s, $0.0002 per card (Claude Haiku 5.5; GPT-4o 97.9%) | `npm run eval:cards` |
| Ask Ghosty search | right person in the **top 3 for 25 of 25** questions with hybrid ranking, vs 19 of 25 keyword-only; MRR 0.920 vs 0.728 | `npm run eval:search` |
| Ask Ghosty in the app | answer in a **median 4.0 s** after tapping Ask (3.7–5.9 s over 7 runs) | E2E flow 7 (each run first indexes the contact it just added) |
| Business card in the app | review form filled **2.5–3.3 s** after picking the photo (2 runs) | E2E flow 8 |
| Live sync | a change written on the server reaches the phone in **289 ms median, 473 ms p90** (20 changes) | [evals/results/live-sync.md](evals/results/live-sync.md) |

What these numbers don't cover:
- **Startup** is the JavaScript side in Expo Go. A standalone release build adds native launch time and skips Expo Go's own loading. The slow outliers include network time to Supabase.
- **Network loss** is simulated inside the app (see [e2e/README.md](e2e/README.md)), because a simulator's network can't be switched off on its own.
- **Spoken tests** depend on the simulator's microphone hearing the Mac's speakers. With the volume too low, Whisper hears near-silence and the memo correctly waits for review.
- **AI evals** use small, made-up sets (25 conversations, 16 generated cards, 25 questions). A 100% means no failures on those cases, not that the model is never wrong; real card photos will be harder. Search's hybrid number came after a fix made from its first run.
- **Live sync latency** is from the server's commit time to the phone applying the change, on a simulator over home Wi-Fi; clock skew can move it by tens of ms.
- **Crash-free sessions** need real users. Sentry tracks them once `EXPO_PUBLIC_SENTRY_DSN` points at a Sentry project; no number is published yet.

---

## Architecture

```mermaid
flowchart LR
    subgraph Phone["Expo / React Native app"]
        NAV["React Navigation<br/>tabs: Capture · Events · Follow Up · Wand · Profile<br/>stack: Event · Contact · Draft · QR · Scan"]
        Z["Zustand stores<br/>data · recorder · queue · network"]
        REC["expo-av recorder<br/>15 s chunks"]
        Q["Offline queue<br/>AsyncStorage + audio files<br/>synced on NetInfo / foreground"]
        N["Local reminders<br/>expo-notifications"]
        NAV --- Z
        REC --> Q
        Z --- Q
        Z --- N
    end

    subgraph Supabase
        AUTH["Auth: email + password"]
        DB[("Postgres + Row-Level Security<br/>profiles · events · contacts · follow_ups · captures")]
        FN_AI["Edge Function: ai<br/>analyze · draft · rewrite · plan event · ask"]
        FN_TX["Edge Function: transcribe"]
        FN_CARD["Edge Function: scan-card"]
        SEARCH[("contact_search<br/>pgvector + tsvector<br/>search_contacts() RRF")]
        RT["Realtime"]
    end

    CAI["ASU CreateAI<br/>text · vision · embeddings · Whisper"]

    Z -- "session" --> AUTH
    Z -- "rows (RLS)" --> DB
    Z -- "session + request" --> FN_AI
    Q -- "m4a chunks, then deleted" --> FN_TX
    Q -- "contact + capture (fixed ids)" --> DB
    FN_AI -- "server-side token" --> CAI
    FN_TX -- "server-side token" --> CAI
    FN_CARD -- "server-side token" --> CAI
    FN_AI -- "user's token (RLS)" --> SEARCH
    Z -- "card photo" --> FN_CARD
    DB -- "row changes (RLS)" --> RT
    RT -- "live sync" --> Z
```

See [ARCHITECTURE.md](ARCHITECTURE.md) for the request flow and data model.

## Connection Value Score

| Signal | Points | Source |
|---|---|---|
| Role seniority | 0–3 | AI reads seniority from the role |
| Company tier | 0–2 | AI classifies the company (big tech → startup) |
| Opportunity type | 0–2 | Intent tag: recruiting > mentor > amplifier > collaborator > peer |
| Career relevance | 0–2 | Match against your goal and target roles |
| Recency | 0–1 | 1 when captured |
| Relationship aging | −10% per week | Applied to the whole score and value for each full week without action |

## Tech stack

**Mobile** React Native · Expo (SDK 54) · TypeScript (strict) · React Navigation · Zustand · expo-av · expo-file-system · AsyncStorage · NetInfo · expo-camera · expo-image-picker · expo-image-manipulator · expo-notifications
**Backend** Supabase Auth · PostgreSQL with Row-Level Security · pgvector (HNSW) + full-text search · Supabase Realtime · Edge Functions (Deno)
**AI** ASU CreateAI: GPT-6 Luna for contact cards, drafts and answers; Claude Haiku 5.5 for card reading; `te3s` embeddings; Whisper for speech-to-text (each model chosen by the evals; switchable with `CREATEAI_*` settings)
**Quality** Sentry · Jest (`jest-expo`) · Deno tests on PGlite · AI eval suite · Appium (XCUITest) + WebdriverIO + Mocha
**Process** Kiro specs, steering docs and agent hooks in `.kiro/`

---

## Run it yourself

You need Node 20+, an ASU CreateAI project token, and a free [Supabase](https://supabase.com) project.

### 1. Configure

```bash
npm install
cp .env.example .env
```

Fill in `.env`: the Supabase **Project URL** and **publishable key** (Dashboard → Project Settings), and your **CreateAI access token**.

### 2. Deploy the backend (once)

```bash
npx supabase login
npx supabase link --project-ref <your-project-ref>
npm run backend:deploy
```

`backend:deploy` applies the database migration, uploads only the `CREATEAI_*` values as Edge Function secrets, and deploys the `ai` and `transcribe` functions.

### 3. Allow sign-up without an email

In the Supabase Dashboard → **Authentication → Sign In / Providers → Email**, turn off **Confirm email**. Supabase's free mailer can't send custom emails, so Ghosty signs people straight in after they create an account. If you add custom SMTP later, you can turn confirmation back on.

### 4. Run the app

```bash
npx expo start
```

Open it in **Expo Go** on your phone. Voice capture needs the phone app; on web you can type notes instead.

### Checks and tests

```bash
npm run typecheck
npm run check:functions
npm test              # Jest unit tests
npm run test:deno     # database tests on the real migrations, card cleanup, eval scorers
npm run eval          # AI evals (calls CreateAI, about $1.20)
```

End-to-end tests need a booted iOS simulator with Ghosty open and signed in in Expo Go. Setup and options are in [e2e/README.md](e2e/README.md).

```bash
npm run e2e:setup
npm run e2e
```

---

**Built by [Brijesh Kumar](https://github.com/Brijesh03032001)** · [Portfolio](https://brijeshbuilds.com) · [LinkedIn](https://linkedin.com/in/brijeshkumar03)
