// Builds the text that Ask Ghosty indexes for one contact: who they are plus
// what was said in each conversation. The same text feeds both the embedding
// (meaning) and Postgres full-text search (keywords).
//
// Pure TypeScript with no imports, so the Edge Function, the eval suite and
// the app's unit tests all use this exact code.

export interface SearchContactRow {
  id: string;
  name: string;
  role: string;
  company: string;
  intent_tag: string;
  context_snippet: string;
  key_details: string[] | null;
}

export interface SearchCaptureRow {
  contact_id: string | null;
  summary: string;
  key_points: string[] | null;
  action_items: string[] | null;
  transcript: string;
  captured_at: string;
}

/** Most recent conversations included per contact. */
const MAX_CONVERSATIONS = 5;
/** Transcript characters kept per conversation. */
const TRANSCRIPT_CHARS = 1500;
/** Upper bound on one document (te3s accepts about 8k tokens). */
const MAX_DOCUMENT_CHARS = 9000;

const RELATIONSHIP: Record<string, string> = {
  recruiting: 'recruiting (hiring or job opportunity)',
  mentor: 'mentor (advice and guidance)',
  collaborator: 'collaborator (build or work together)',
  amplifier: 'amplifier (introductions, audience, investors)',
  peer: 'peer'
};

function clean(value: string | null | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim();
}

export function buildSearchDocument(contact: SearchContactRow, captures: SearchCaptureRow[]): string {
  const roleLine = [clean(contact.role), clean(contact.company)].filter(Boolean).join(' at ');
  const lines = [
    `Name: ${clean(contact.name)}`,
    roleLine ? `Role: ${roleLine}` : '',
    `Relationship: ${RELATIONSHIP[contact.intent_tag] ?? clean(contact.intent_tag)}`,
    clean(contact.context_snippet) ? `About: ${clean(contact.context_snippet)}` : '',
    (contact.key_details ?? []).length ? `Details: ${(contact.key_details ?? []).map(clean).join('; ')}` : ''
  ];

  const recent = [...captures]
    .sort((a, b) => (a.captured_at < b.captured_at ? 1 : a.captured_at > b.captured_at ? -1 : 0))
    .slice(0, MAX_CONVERSATIONS);
  for (const capture of recent) {
    lines.push(
      [
        `Conversation on ${capture.captured_at.slice(0, 10)}:`,
        clean(capture.summary),
        (capture.key_points ?? []).length ? `Key points: ${(capture.key_points ?? []).map(clean).join('; ')}.` : '',
        (capture.action_items ?? []).length ? `Next steps: ${(capture.action_items ?? []).map(clean).join('; ')}.` : '',
        clean(capture.transcript) ? `Notes: ${clean(capture.transcript).slice(0, TRANSCRIPT_CHARS)}` : ''
      ]
        .filter(Boolean)
        .join(' ')
    );
  }

  return lines.filter(Boolean).join('\n').slice(0, MAX_DOCUMENT_CHARS);
}

/**
 * Words that phrase a question about one's network ("who", "anyone",
 * "works", "know", ...). They appear in almost every document or question, so
 * left in, they make the keyword leg match nearly everyone and drown out the
 * real matches. Postgres already drops ordinary stop words.
 */
const QUESTION_WORDS = new Set(
  (
    'who whom whose what which where when why how anyone anybody someone somebody people person ' +
    'know knows knew met meet meeting network contact contacts help helps could would can should ' +
    'is are was were there any do does did work works working worked talk talked talking said say ' +
    'mention mentioned offered offer get got into me my i I a an the at in on for to of with about ' +
    'lives live based'
  ).split(/\s+/)
);

/** The question with its question-phrasing words removed, for the keyword leg. */
export function keywordQuery(question: string): string {
  return question
    .split(/[^\p{L}\p{N}+#.@-]+/u)
    .map((word) => word.replace(/^[.@-]+|[.@-]+$/g, ''))
    .filter((word) => word && !QUESTION_WORDS.has(word.toLowerCase()))
    .join(' ');
}

/**
 * A short, stable fingerprint of a document (cyrb53). When it matches the
 * stored one, the contact's embedding is still current and isn't recomputed.
 */
export function contentHash(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
