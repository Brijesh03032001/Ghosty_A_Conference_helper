# End-to-end tests (Appium)

WebdriverIO + Mocha drive Ghosty through Appium's XCUITest driver, in Expo Go on an iOS simulator, against the real backend (Supabase + CreateAI). Each test makes its own contacts and deletes them at the end. If a test fails, its contacts are removed in `afterEach`, and again before the next run.

## Flows

| Spec | What it proves |
|---|---|
| `00-launch` | Ghosty opens signed in, and opens again after a force-quit |
| `01-typed-capture` | Typed note → AI contact card → saved contact with drafted follow-ups |
| `02-two-tap-voice` | Tap the mic, speak, tap again → drafted follow-up (records the seconds from tap 2 to the draft) |
| `03-network-cut` | The network drops **mid-recording**; the memo stays on the phone and syncs once the network is back. Same for a typed note saved offline |
| `04-qr` | Add a contact from card details (kept exactly as given); a second scan of the same person is added to the existing contact |
| `05-recorder-lifecycle` | Leaving the app pauses and resumes without losing speech; a recording cut off by a force-quit is recovered (repeatable N times) and can be turned into a contact |
| `06-follow-up` | Rewrite a draft shorter, then mark the follow-up as sent |
| `07-ask-ghosty` | Ask Ghosty finds a contact from a question that shares no key word with what was captured, and opens them (records the seconds to the answer) |
| `08-card-scan` | Pick a business-card photo in the real iOS photo picker; Claude reads it into the review form (ignoring the card's tagline), and the contact is saved |
| `09-live-sync-reminders` | A change written on the server (standing in for another device) appears without a refresh; tapping a follow-up reminder notification opens the draft |

**How the network is cut.** A simulator's network can't be switched off on its own, so the tests use Profile → Developer → *Simulate offline*. While it's on, every request the app makes (database, sign-in, AI) fails with the same `TypeError: Network request failed` a dropped connection gives, and NetInfo-based logic sees the app as offline.

**How voice is tested.** Voice tests speak with macOS `say`; the simulator hears it through the Mac's microphone. Keep the Mac's speakers on (volume around 50% or more) and headphones off, or run with `E2E_VOICE=0` to skip those tests. At low volume Whisper hears near-silence, and the memo waits for review instead of becoming a contact.

**How "another device" is simulated.** Flow 9 changes its own test contact on the hosted database with `supabase db query --remote` (the Supabase CLI must be logged in and linked to the project). It only touches the row it created, matched by a company name containing the run id.

**Card photos** come from the generated eval set in `evals/cards/images/`; flow 8 adds one to the simulator's Photos with `xcrun simctl addmedia`. The iOS photo picker is visible to XCUITest; each photo's label is "Photo, <date>", newest first.

## Setup (once)

1. Xcode with an iOS simulator, booted, with Expo Go installed (`npx expo start` then press `i`, or install Expo Go by hand).
2. Start Metro: `npx expo start`. Open Ghosty in Expo Go and **sign in by hand** with a test account. The tests keep that session (`noReset`) and never type a password.
3. Install the Appium driver into the project's `.appium/` folder: `npm run e2e:setup`. The first test run also builds WebDriverAgent (about 2 minutes).
4. For flow 9, turn on Profile → *Follow-up reminders* once and **allow notifications by hand** when iOS asks; the tests never accept system permission prompts.

## Run

```bash
npm run e2e                                         # all flows
npm run e2e -- --spec e2e/specs/03-network-cut.e2e.ts   # one flow
E2E_VOICE=0 npm run e2e                             # skip the spoken flows
npm run e2e:recovery                                # force-quit recovery, 30 times (E2E_RECOVERY_RUNS to change)
npm run e2e:startup                                 # startup time over 20 cold starts (E2E_STARTUP_RUNS to change)
```

Options: `E2E_UDID` picks a simulator (default: the booted one); `E2E_APP_URL` is the Expo URL (default `exp://127.0.0.1:8081`).

**Startup numbers** should come from a production bundle with the Developer section switched on:

```bash
EXPO_PUBLIC_DIAGNOSTICS=1 npx expo start --no-dev --minify
```

Measurements are appended to `e2e/results/*.jsonl` (one JSON line per sample); Appium's log is in `e2e/logs/`. Both folders are gitignored.
