# 👻 Ghosty — Never Let a Great Conversation Ghost You

![Ghosty Banner](src/public/banner.png)

> **84% of conference connections are never followed up.** Ghosty turns a 15-second voice memo into a scored contact card and a drafted follow-up, before the context disappears.

## 🏆 Winner — Kiro Spark Challenge 2026

![Winner](src/public/win.png)

Built in a **24-hour AWS-sponsored hackathon** at Arizona State University using Kiro's spec-driven development workflow.
**Frame:** Economics — The Transparency Guardrail.

[![Watch Demo](https://img.shields.io/badge/YouTube-Watch%20Demo-red?style=for-the-badge&logo=youtube)](https://youtu.be/w4Mj_PnkQ2s)
[![Expo](https://img.shields.io/badge/Expo-React%20Native-000020?style=flat&logo=expo&logoColor=white)](https://expo.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?style=flat&logo=typescript&logoColor=white)](https://typescriptlang.org)
[![Supabase](https://img.shields.io/badge/Supabase-RLS-3ECF8E?style=flat&logo=supabase&logoColor=white)](https://supabase.com)
[![Deepgram](https://img.shields.io/badge/Deepgram-streaming%20STT-13EF93?style=flat&logo=deepgram&logoColor=black)](https://deepgram.com)
[![Claude](https://img.shields.io/badge/Claude-extraction%20%2B%20drafting-D97757?style=flat&logo=anthropic&logoColor=white)](https://anthropic.com)

---

## Highlights

- Built a React Native and Expo companion that captures conversations, scores contacts and turns event interactions into follow-up actions across **7 mobile screens**.
- Built one-tap `expo-av` voice capture around **15-second** post-conversation snippets, preserving context without interrupting real conference flow.
- Wired a **real-time speech pipeline**: native microphone capture into **Deepgram streaming transcription**, processing conversations incrementally as participants speak instead of waiting for the recording to stop, with noise suppression tuned to preserve both speakers.
- Converted each recording into **5 contact-card fields** — name, role, company, intent tag and follow-up date — with **Claude** extraction on top of the transcript.
- Built a transparent **1–10 Connection Value Score** from role seniority, company tier, career relevance, intent type and recency, so prioritization is explainable rather than a black box.
- Added a relationship-aging model that drops connection value by **10% per week** without action, pushing stale contacts back into view.
- Built an **offline-first queue** with Expo FileSystem, AsyncStorage and NetInfo that stores recordings and QR captures on-device and syncs on reconnect, recovering **100% of 30** simulated connectivity-drop captures — because conference Wi-Fi fails exactly when capture matters.
- Handled `expo-av` session lifecycle across background, foreground, denied-permission and revoked-permission paths, preventing recording loss across **25** simulated interruption tests.
- Instrumented cold start and crashes with Sentry and Expo performance markers, measuring a **1.8-second** average cold start and a **99%** crash-free session rate across **50** test sessions.
- Centralized cross-screen state in **Zustand** instead of prop-drilling, keeping the active-recording indicator synced across **4 screens** and cutting redundant contact re-fetches by **3 per flow**.
- Restructured the **7-screen** React Navigation flow around capture, scoring and follow-up, reducing the core capture-to-follow-up path from **5 taps** to **2 taps**.
- Modeled profiles, events, contacts, scores and follow-up state in **Supabase PostgreSQL with Row-Level Security** across **5 data areas**.
- Added **QR Quick Add** and profile QR flows bridging **2 contexts**: face-to-face booth conversations and structured digital contact management.
- Shipped Claude-powered quick actions for **3 rewrite modes** — make shorter, more formal, add skill highlight — inside the mobile drafting flow.
- Drove the build through **6 specs**, **3 steering docs** and **4 agent hooks**, with **6 test-case areas** covering sign-in, profile editing, audio recording, QR add, connection scoring and follow-up generation.

---

## Architecture

```mermaid
flowchart TB
    subgraph Device["Mobile — Expo / React Native"]
        MIC["expo-av<br/>15-second capture"] --> Q["Offline-first queue<br/>FileSystem + AsyncStorage + NetInfo"]
        QR["QR Quick Add"] --> Q
        Z["Zustand store<br/>synced across 4 screens"]
        NAV["React Navigation<br/>7 screens"]
        SEN["Sentry + perf markers"]
    end

    Q -->|"on reconnect"| DG["Deepgram<br/>streaming transcription"]
    DG --> CLA["Claude<br/>extract 5 contact fields"]
    CLA --> SCORE["Connection Value Score 1-10<br/>seniority · company tier · relevance<br/>intent · recency"]
    SCORE --> AGE["Relationship aging<br/>-10% per week without action"]

    SCORE --> SB[("Supabase PostgreSQL<br/>Row-Level Security<br/>5 data areas")]
    AGE --> SB
    SB --> FU["Follow-up queue"]
    FU --> DRAFT["Claude drafting<br/>3 rewrite modes"]
    DRAFT --> NAV
    SB --> NAV
    Z --- NAV
```

## Capture to follow-up — 2 taps

```mermaid
sequenceDiagram
    participant U as Attendee
    participant A as Ghosty app
    participant Q as Offline queue
    participant D as Deepgram
    participant C as Claude
    participant S as Supabase

    U->>A: tap record (15s memo)
    A->>D: stream audio incrementally
    D-->>A: live partial transcript
    alt Wi-Fi drops
        A->>Q: persist recording on-device
        Q->>D: replay on reconnect (100% of 30 tests recovered)
    end
    A->>C: transcript → extract name, role, company, intent, date
    C-->>A: contact card
    A->>A: score 1-10, apply recency
    A->>S: write contact + score (RLS per user)
    S-->>A: dormancy and aging updates (-10%/week)
    U->>A: tap follow-up
    A->>C: draft message (shorter / formal / skill highlight)
    C-->>U: editable draft
```

---

## Connection Value Score

| Signal | Contribution |
|---|---|
| Role seniority | Higher seniority ranks higher |
| Company tier | Weighted by org profile |
| Career relevance | Match to the user's goals |
| Intent type | Referral, hiring, collaboration, casual |
| Recency | Decays **10% per week** without action |

## Tech stack

**Mobile** React Native · Expo · Expo Go · TypeScript (strict) · React Navigation · Zustand
**Capture** expo-av · Expo FileSystem · AsyncStorage · NetInfo · QR workflows
**AI** Deepgram streaming STT · Anthropic Claude (extraction + drafting)
**Backend** Supabase PostgreSQL · Row-Level Security · edge functions
**Quality** Sentry · Expo performance markers · 6 test-case areas · Kiro specs, steering docs and agent hooks

## Quick start

```bash
git clone https://github.com/Brijesh03032001/Ghosty_A_Conference_helper.git
cd Ghosty_A_Conference_helper
npm install
cp .env.example .env     # SUPABASE_URL, SUPABASE_ANON_KEY, DEEPGRAM_API_KEY, ANTHROPIC_API_KEY
npx expo start
```

---

**Built by [Brijesh Kumar](https://github.com/Brijesh03032001)** · [Portfolio](https://brijeshbuilds.com) · [LinkedIn](https://linkedin.com/in/brijeshkumar03)
