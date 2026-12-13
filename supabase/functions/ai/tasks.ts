// Ghosty's AI tasks. Each one builds a prompt from the app's input, asks the
// CreateAI text model, and validates the answer before it reaches the app.
//
// Prompt rules come from .kiro/steering/extraction-prompt.md.

import type { AuthedUser } from '../_shared/auth.ts';
import { completeJson, embed } from '../_shared/createai.ts';
import { HttpError } from '../_shared/http.ts';
import { fetchPageText } from '../_shared/page-text.ts';
import { userRest } from '../_shared/rest.ts';
import {
  buildSearchDocument,
  contentHash,
  keywordQuery,
  type SearchCaptureRow,
  type SearchContactRow
} from '../_shared/search-doc.ts';

/** Who is calling, for tasks that read the user's data. */
export interface TaskContext {
  user: AuthedUser;
  request: Request;
}

// ---------------------------------------------------------------------------
// Shared types (kept in step with src/types.ts in the app)
// ---------------------------------------------------------------------------

const INTENT_TAGS = ['recruiting', 'mentor', 'collaborator', 'amplifier', 'peer'] as const;
const SENIORITY = ['junior', 'mid', 'senior', 'director', 'vp', 'c-suite', 'unknown'] as const;
const COMPANY_TIERS = ['big_tech', 'enterprise', 'growth', 'startup', 'nonprofit_or_academic', 'unknown'] as const;
const PRIORITIES = ['High', 'Medium', 'Low'] as const;
const DRAFT_CHANNELS = ['linkedin', 'email', 'coverLetter'] as const;
const REWRITE_MODES = ['shorter', 'formal', 'skill'] as const;

interface ProfileContext {
  name?: string;
  title?: string;
  school?: string;
  careerGoal?: string;
  targetRoles?: string[];
  skills?: string[];
  resumeSummary?: string;
}

// ---------------------------------------------------------------------------
// Input/output cleaning helpers
// ---------------------------------------------------------------------------

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function textOrNull(value: unknown, max: number): string | null {
  const cleaned = text(value, max);
  return cleaned && !/^(null|unknown|n\/a|none)$/i.test(cleaned) ? cleaned : null;
}

function list(value: unknown, maxItems: number, maxLength: number): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => text(item, maxLength))
    .filter(Boolean)
    .slice(0, maxItems);
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

function isoDate(value: unknown): string | null {
  const candidate = text(value, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(candidate) && !Number.isNaN(Date.parse(candidate)) ? candidate : null;
}

function requireText(value: unknown, field: string, max: number): string {
  const cleaned = text(value, max);
  if (!cleaned) throw new HttpError(400, 'bad_input', `${field} is required.`);
  return cleaned;
}

function profileBlock(profile: ProfileContext | undefined): string {
  const p = profile ?? {};
  return [
    `Name: ${text(p.name, 120) || 'unknown'}`,
    `Current title: ${text(p.title, 160) || 'unknown'}`,
    `School: ${text(p.school, 160) || 'unknown'}`,
    `Career goal: ${text(p.careerGoal, 400) || 'not set'}`,
    `Target roles: ${list(p.targetRoles, 10, 80).join(', ') || 'not set'}`,
    `Skills: ${list(p.skills, 25, 60).join(', ') || 'not set'}`,
    `Resume highlights: ${text(p.resumeSummary, 1200) || 'not set'}`
  ].join('\n');
}

// ---------------------------------------------------------------------------
// analyze_capture: a conversation transcript -> contact card + review
// ---------------------------------------------------------------------------

export async function analyzeCapture(input: {
  transcript?: unknown;
  today?: unknown;
  profile?: ProfileContext;
  companyHint?: unknown;
  eventTitle?: unknown;
}) {
  const transcript = requireText(input.transcript, 'transcript', 8000);
  const today = isoDate(input.today) ?? new Date().toISOString().slice(0, 10);
  const companyHint = text(input.companyHint, 120);
  const eventTitle = text(input.eventTitle, 160);

  const system = `You are the extraction engine for Ghosty, a conference networking app.
Convert an informal note or voice-memo transcript, captured right after a conversation at an event, into a structured contact card and a short review.

The transcript comes from a noisy conference floor. The speaker narrates from memory. Names may be partial or spelled by sound. Dates may be relative ("after the 15th", "next week").

Rules:
1. Extract only what is stated. Never invent names, companies, roles, emails or dates.
2. Today is ${today}. Convert relative dates to YYYY-MM-DD. followUpDate is only when the person said when to reach out (e.g. "ping me next week", "email after the 15th"). Deadlines such as "apply by January 31" are key details, not the follow-up date; if no reach-out time was stated, use null.
3. If a name is spelled by sound or partial, keep it as heard and list "name" in uncertainFields. Do the same for any other field you are unsure of.
4. If no person is named, use "" for name and list "name" in uncertainFields.
5. intentTag: hiring, role or opportunity language -> "recruiting"; advice, guidance, "pick your brain" -> "mentor"; build or work together, partner -> "collaborator"; introductions, press, investors, audience -> "amplifier"; otherwise "peer".
6. estimatedSeniority from the role wording: junior | mid | senior | director | vp | c-suite | unknown.
7. companyTier from general knowledge of the company: big_tech (e.g. Amazon, Google, Microsoft, Apple, Meta), enterprise (large established firms), growth (well-funded scale-ups), startup, nonprofit_or_academic, unknown.
8. role is the job title only, as on a business card (e.g. "Senior Product Manager", "Engineering Manager, Payments"). Put hiring news and other context in keyDetails, not in role. company is the organisation name only.
8b. contextSnippet: at most 2 sentences, past tense, about the contact. Refer to the user as "you" (e.g. "Met you at the Stripe booth and offered to review your resume"), never "the user". Do the same in keyDetails.
9. keyDetails: 2-5 specific, memorable facts from the conversation.
10. summary: one sentence. keyPoints: up to 4 takeaways. actionItems: up to 3 concrete next steps. In all three, address the user as "you" (e.g. "offered to review your resume"), never "the user".
${companyHint ? `11. The user was at the ${companyHint} booth; use that as the company only if the transcript does not name another.` : ''}

Return JSON with exactly this shape:
{
  "contact": {
    "name": "string",
    "company": "string or null",
    "role": "string or null",
    "email": "string or null",
    "linkedin": "string or null",
    "followUpDate": "YYYY-MM-DD or null",
    "intentTag": "recruiting | mentor | collaborator | amplifier | peer",
    "estimatedSeniority": "junior | mid | senior | director | vp | c-suite | unknown",
    "companyTier": "big_tech | enterprise | growth | startup | nonprofit_or_academic | unknown",
    "contextSnippet": "string",
    "keyDetails": ["string"],
    "uncertainFields": ["string"]
  },
  "summary": "string",
  "keyPoints": ["string"],
  "actionItems": ["string"]
}`;

  const prompt = `The user:
${profileBlock(input.profile)}
${eventTitle ? `Event: ${eventTitle}\n` : ''}
Transcript:
"""
${transcript}
"""`;

  const raw = await completeJson<Record<string, unknown>>(system, prompt);
  const contact = (raw.contact ?? {}) as Record<string, unknown>;
  const uncertainFields = list(contact.uncertainFields, 8, 40);
  const name = text(contact.name, 120);
  if (!name && !uncertainFields.includes('name')) uncertainFields.push('name');

  return {
    contact: {
      name,
      company: textOrNull(contact.company, 120) ?? (companyHint || null),
      role: textOrNull(contact.role, 120),
      email: textOrNull(contact.email, 200),
      linkedin: textOrNull(contact.linkedin, 200),
      followUpDate: isoDate(contact.followUpDate),
      intentTag: oneOf(contact.intentTag, INTENT_TAGS, 'peer'),
      estimatedSeniority: oneOf(contact.estimatedSeniority, SENIORITY, 'unknown'),
      companyTier: oneOf(contact.companyTier, COMPANY_TIERS, 'unknown'),
      contextSnippet: text(contact.contextSnippet, 400),
      keyDetails: list(contact.keyDetails, 5, 160),
      uncertainFields
    },
    summary: text(raw.summary, 300),
    keyPoints: list(raw.keyPoints, 4, 200),
    actionItems: list(raw.actionItems, 3, 200)
  };
}

// ---------------------------------------------------------------------------
// draft_followups: LinkedIn note, email and cover letter for one contact
// ---------------------------------------------------------------------------

export async function draftFollowUps(input: {
  contact?: Record<string, unknown>;
  sender?: ProfileContext;
  conversationNotes?: unknown;
}) {
  const contact = input.contact ?? {};
  const name = requireText(contact.name, 'contact.name', 120);

  const system = `You draft follow-up messages for Ghosty, a conference networking app, written as the user to someone they just met.
Write warm, specific messages that reference the actual conversation. Never use filler like "It was great meeting you" or "Hope this finds you well". Never invent facts about either person; use only the details given.

Lengths:
- linkedin: 3-4 sentences, under 300 characters if possible (LinkedIn connection notes are short).
- email: 120-180 words, with a greeting and the user's name as sign-off.
- coverLetter: 200-250 words, professional but personal, addressed to the hiring team at the contact's company.

Return JSON: {"linkedin": "string", "email": "string", "coverLetter": "string"}`;

  const prompt = `Sender (the user):
${profileBlock(input.sender)}

Recipient:
Name: ${name}
Role: ${text(contact.role, 120) || 'unknown'}
Company: ${text(contact.company, 120) || 'unknown'}
Relationship type: ${oneOf(contact.intentTag, INTENT_TAGS, 'peer')}
What happened: ${text(contact.contextSnippet, 400) || 'not recorded'}
Key details: ${list(contact.keyDetails, 6, 160).join('; ') || 'none'}
Conversation notes: ${text(input.conversationNotes, 1500) || 'none'}`;

  const raw = await completeJson<Record<string, unknown>>(system, prompt);
  const drafts = {
    linkedin: text(raw.linkedin, 1200),
    email: text(raw.email, 3000),
    coverLetter: text(raw.coverLetter, 4000)
  };
  if (!drafts.linkedin && !drafts.email && !drafts.coverLetter) {
    throw new HttpError(502, 'bad_model_output', 'The AI did not return any drafts. Try again.');
  }
  return drafts;
}

// ---------------------------------------------------------------------------
// rewrite_draft: the three quick actions
// ---------------------------------------------------------------------------

const REWRITE_INSTRUCTIONS: Record<(typeof REWRITE_MODES)[number], string> = {
  shorter:
    'Make it significantly shorter and more concise. Keep the tone and the specific conversation references. Cut filler. Aim for 2-3 sentences for LinkedIn, 3-4 for email, or about half the length for a cover letter.',
  formal:
    'Rewrite it in a more formal, polished professional tone. Keep the specific conversation references. Do not add filler like "Hope this finds you well".',
  skill:
    'Weave in one brief, natural mention of the sender skill or experience that is most relevant to this conversation, taken only from the sender profile below. Keep the conversation references and do not make it read like a resume.'
};

export async function rewriteDraft(input: {
  draft?: unknown;
  mode?: unknown;
  channel?: unknown;
  contactName?: unknown;
  company?: unknown;
  sender?: ProfileContext;
}) {
  const draft = requireText(input.draft, 'draft', 4000);
  const mode = oneOf(input.mode, REWRITE_MODES, 'shorter');
  const channel = oneOf(input.channel, DRAFT_CHANNELS, 'linkedin');

  const system = `You rewrite follow-up messages for Ghosty, a conference networking app. The message is a ${channel === 'coverLetter' ? 'cover letter' : channel === 'email' ? 'email' : 'LinkedIn note'} to ${text(input.contactName, 120) || 'a contact'} at ${text(input.company, 120) || 'their company'}.
${REWRITE_INSTRUCTIONS[mode]}
Never invent facts. Return JSON: {"text": "the rewritten message"}`;

  const prompt = `Sender profile:
${profileBlock(input.sender)}

Current message:
"""
${draft}
"""`;

  const raw = await completeJson<Record<string, unknown>>(system, prompt);
  const rewritten = text(raw.text, 4000);
  if (!rewritten) throw new HttpError(502, 'bad_model_output', 'The AI did not return a rewrite. Try again.');
  return { text: rewritten };
}

// ---------------------------------------------------------------------------
// plan_event: read the event pages and build a company battle plan
// ---------------------------------------------------------------------------

export async function planEvent(input: {
  title?: unknown;
  location?: unknown;
  date?: unknown;
  homepageUrl?: unknown;
  exhibitorUrl?: unknown;
  notes?: unknown;
  profile?: ProfileContext;
}) {
  const title = requireText(input.title, 'title', 200);
  const urls = [text(input.homepageUrl, 500), text(input.exhibitorUrl, 500)].filter(Boolean);
  const notes = text(input.notes, 12000);

  const pages = await Promise.all(urls.map((url) => fetchPageText(url, 14000)));
  const readable = pages.filter((page): page is { url: string; text: string } => 'text' in page);
  const warnings = pages
    .filter((page): page is { url: string; error: string } => 'error' in page)
    .map((page) => `Couldn't read ${page.url}: ${page.error}.`);

  if (!readable.length && !notes) {
    throw new HttpError(
      422,
      'no_event_source',
      warnings.length
        ? `${warnings.join(' ')} Paste the exhibitor or sponsor list into the notes box instead.`
        : 'Add an event link or paste the exhibitor or sponsor list so Ghosty has something to read.'
    );
  }

  const system = `You build a pre-event battle plan for Ghosty, a conference networking app.
From the event material below, list the companies that are exhibiting, sponsoring, recruiting or speaking, then tailor advice to the user.

Rules:
- Only include companies that appear in the material. Never invent companies.
- booth: the booth or table number if the material states one, otherwise "".
- recruiters: names of people from that company named in the material, otherwise [].
- hiringSignal: what the material says about hiring or roles, otherwise "No hiring info listed".
- about: one sentence on what the company does.
- priority: "High", "Medium" or "Low" for this user's goal and target roles.
- whyTarget: one sentence on why this company matters for this user.
- pitchHint: one sentence the user could open with at the booth.
- talkingPoints: 2-3 short topics to raise.
- At most 25 companies, highest priority first.

Return JSON: {"companies": [{"name": "string", "booth": "string", "hiringSignal": "string", "priority": "High|Medium|Low", "about": "string", "recruiters": ["string"], "whyTarget": "string", "pitchHint": "string", "talkingPoints": ["string"]}]}`;

  const material = [
    ...readable.map((page) => `Source: ${page.url}\n${page.text}`),
    notes ? `Notes pasted by the user:\n${notes}` : ''
  ]
    .filter(Boolean)
    .join('\n\n---\n\n');

  const prompt = `The user:
${profileBlock(input.profile)}

Event: ${title}
Location: ${text(input.location, 200) || 'not given'}
Date: ${text(input.date, 40) || 'not given'}

Event material:
"""
${material.slice(0, 30000)}
"""`;

  const raw = await completeJson<{ companies?: unknown }>(system, prompt);
  const companies = (Array.isArray(raw.companies) ? raw.companies : [])
    .slice(0, 25)
    .map((item) => {
      const company = (item ?? {}) as Record<string, unknown>;
      return {
        name: text(company.name, 120),
        booth: text(company.booth, 40),
        hiringSignal: text(company.hiringSignal, 240) || 'No hiring info listed',
        priority: oneOf(company.priority, PRIORITIES, 'Medium'),
        about: text(company.about, 300),
        recruiters: list(company.recruiters, 8, 80),
        whyTarget: text(company.whyTarget, 300),
        pitchHint: text(company.pitchHint, 300),
        talkingPoints: list(company.talkingPoints, 3, 120)
      };
    })
    .filter((company) => company.name);

  if (!companies.length) {
    warnings.push('No companies were found in the event material. Try pasting the exhibitor or sponsor list.');
  }

  return { companies, sourcesRead: readable.map((page) => page.url), warnings };
}

// ---------------------------------------------------------------------------
// ask_network: "who in my network can help with X?" (Ask Ghosty)
// ---------------------------------------------------------------------------
//
// Retrieval-augmented: instead of sending every contact to the model, the
// question is matched against an index of the user's contacts with hybrid
// search (embeddings + Postgres full-text, merged with reciprocal rank
// fusion in the search_contacts SQL function), and the model only reads the
// best few matches. Everything runs with the user's own session, so RLS
// limits it to their rows.
//
// The index updates itself: each search first re-embeds the contacts whose
// document changed since they were last indexed (tracked by a content hash).

const ASK_CANDIDATES = 8;

interface IndexedRow {
  contact_id: string;
  content_hash: string;
}

interface SearchMatch {
  contact_id: string;
  keyword_rank: number | null;
  semantic_rank: number | null;
  score: number;
}

export async function askNetwork(input: { query?: unknown }, context: TaskContext) {
  const query = requireText(input.query, 'query', 300);
  const started = Date.now();
  const db = userRest(context.request);

  const [contacts, captures, indexed] = await Promise.all([
    db.select<SearchContactRow>('contacts?select=id,name,role,company,intent_tag,context_snippet,key_details'),
    db.select<SearchCaptureRow>(
      'captures?select=contact_id,summary,key_points,action_items,transcript,captured_at&contact_id=not.is.null&order=captured_at.desc&limit=2000'
    ),
    db.select<IndexedRow>('contact_search?select=contact_id,content_hash')
  ]);
  if (!contacts.length) {
    return { answer: '', results: [], stats: { contacts: 0, reindexed: 0, candidates: 0, retrievalMs: 0, totalMs: 0 } };
  }

  // 1. Bring the index up to date.
  const byContact = new Map<string, SearchCaptureRow[]>();
  for (const capture of captures) {
    if (!capture.contact_id) continue;
    const list = byContact.get(capture.contact_id) ?? [];
    list.push(capture);
    byContact.set(capture.contact_id, list);
  }
  const stored = new Map(indexed.map((row) => [row.contact_id, row.content_hash]));
  const documents = new Map(
    contacts.map((contact) => {
      const content = buildSearchDocument(contact, byContact.get(contact.id) ?? []);
      return [contact.id, { contact, content, hash: contentHash(content) }] as const;
    })
  );
  const stale = [...documents.values()].filter((doc) => stored.get(doc.contact.id) !== doc.hash);

  // The question's embedding is computed alongside the stale documents.
  const vectors = await embed([...stale.map((doc) => doc.content), query]);
  const queryVector = vectors[vectors.length - 1]!;
  await db.upsert(
    'contact_search',
    stale.map((doc, index) => ({
      contact_id: doc.contact.id,
      user_id: context.user.id,
      content: doc.content,
      content_hash: doc.hash,
      embedding: JSON.stringify(vectors[index])
    })),
    'contact_id'
  );

  // 2. Hybrid search.
  const retrievalStarted = Date.now();
  const matches = await db.rpc<SearchMatch[]>('search_contacts', {
    query_text: keywordQuery(query),
    query_embedding: JSON.stringify(queryVector),
    match_count: ASK_CANDIDATES
  });
  const retrievalMs = Date.now() - retrievalStarted;
  const candidates = matches.flatMap((match) => {
    const doc = documents.get(match.contact_id);
    return doc ? [{ match, doc }] : [];
  });
  if (!candidates.length) {
    return {
      answer: '',
      results: [],
      stats: { contacts: contacts.length, reindexed: stale.length, candidates: 0, retrievalMs, totalMs: Date.now() - started }
    };
  }

  // 3. The model answers from the matches only.
  const system = `You are "Ask Ghosty", the network search in Ghosty, a conference networking app.
The user asked a question about the people they've met. Below are the contacts that search found most relevant, best first, each with what the user recorded about them.

Rules:
- Pick up to 5 contacts who genuinely answer the question, best first. If none do, return an empty list.
- Use only the information given. Never invent facts about anyone.
- answer: one or two sentences answering the question directly, naming the people (e.g. "Priya Raman at Northwind Robotics builds robot arms and offered to introduce you to her team.").
- For each pick: reason is one sentence grounded in what was recorded; suggestedAsk is one sentence the user could send them.
- Address the user as "you".

Return JSON: {"answer": "string", "results": [{"contactId": "string", "reason": "string", "suggestedAsk": "string"}]}`;

  const prompt = `Question: ${query}

Contacts:
${candidates.map(({ doc }, index) => `[${index + 1}] contactId=${doc.contact.id}\n${doc.content.slice(0, 2500)}`).join('\n\n')}`;

  const raw = await completeJson<{ answer?: unknown; results?: unknown }>(system, prompt);
  const known = new Map(candidates.map(({ match }) => [match.contact_id, match]));
  const seen = new Set<string>();
  const results = (Array.isArray(raw.results) ? raw.results : [])
    .map((item) => {
      const result = (item ?? {}) as Record<string, unknown>;
      const contactId = text(result.contactId, 64);
      const match = known.get(contactId);
      return {
        contactId,
        reason: text(result.reason, 300),
        suggestedAsk: text(result.suggestedAsk, 300),
        matchedBy: match
          ? match.keyword_rank && match.semantic_rank
            ? 'both'
            : match.keyword_rank
              ? 'keywords'
              : 'meaning'
          : 'meaning'
      };
    })
    .filter((result) => known.has(result.contactId) && !seen.has(result.contactId) && seen.add(result.contactId))
    .slice(0, 5);

  return {
    answer: results.length ? text(raw.answer, 500) : '',
    results,
    stats: {
      contacts: contacts.length,
      reindexed: stale.length,
      candidates: candidates.length,
      retrievalMs,
      totalMs: Date.now() - started
    }
  };
}
