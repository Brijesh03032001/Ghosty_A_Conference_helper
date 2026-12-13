// Search eval for Ask Ghosty, using the production pieces end to end:
// 1. contacts = what the production model extracted in the extraction eval
//    (evals/results/extraction.json), with each conversation as its notes;
// 2. documents built by the same buildSearchDocument() the Edge Function uses,
//    embedded with the same CreateAI model (te3s);
// 3. ranked by the deployed search_contacts() SQL, running in a local Postgres
//    (PGlite + pgvector) that applied the real migrations.
//
// Each question is asked three ways: keyword only, meaning only, and hybrid
// (the setting the app uses).
//
// Run: npm run eval:search   (after npm run eval:extraction)

import { embed } from '../../supabase/functions/_shared/createai.ts';
import { buildSearchDocument, contentHash, keywordQuery } from '../../supabase/functions/_shared/search-doc.ts';
import { asUser, createUser, migratedDatabase, vectorLiteral } from '../../supabase/tests/pglite.ts';
import { CASES } from '../extraction/cases.ts';
import type { ExtractedContact } from '../extraction/score.ts';
import { measured, money, pct, RESULTS_DIR, table, writeResult } from '../lib.ts';
import { QUESTIONS } from './questions.ts';

const PRODUCTION_MODEL = 'openai/gpt6_luna';
const USER = '00000000-0000-4000-8000-0000000000e1';
const MODES = [
  { label: 'Keyword only', weights: [1, 0] },
  { label: 'Meaning only', weights: [0, 1] },
  { label: 'Hybrid (app)', weights: [1, 1] }
] as const;

const extraction = JSON.parse(await Deno.readTextFile(new URL('extraction.json', RESULTS_DIR))) as {
  runs: Record<string, Array<{ id: string; extracted?: ExtractedContact & { contextSnippet?: string; keyDetails?: string[] } }>>;
};
const extracted = new Map((extraction.runs[PRODUCTION_MODEL] ?? []).map((run) => [run.id, run.extracted]));

// 1. The stored contacts and their documents.
const contacts = CASES.map((testCase, index) => {
  const contact = extracted.get(testCase.id);
  if (!contact) throw new Error(`No ${PRODUCTION_MODEL} extraction for ${testCase.id}. Run npm run eval:extraction first.`);
  const id = `20000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`;
  const row = {
    id,
    name: contact.name || 'Unnamed contact',
    role: contact.role ?? '',
    company: contact.company ?? testCase.companyHint ?? '',
    intent_tag: contact.intentTag,
    context_snippet: contact.contextSnippet ?? '',
    key_details: contact.keyDetails ?? []
  };
  const capture = {
    contact_id: id,
    summary: '',
    key_points: [],
    action_items: [],
    transcript: testCase.transcript,
    captured_at: '2026-12-01T17:00:00Z'
  };
  return { caseId: testCase.id, row, content: buildSearchDocument(row, [capture]) };
});
const idByCase = new Map(contacts.map((contact) => [contact.caseId, contact.row.id]));
for (const question of QUESTIONS) {
  for (const caseId of question.relevant) {
    if (!idByCase.has(caseId)) throw new Error(`Question "${question.text}" names unknown case ${caseId}.`);
  }
}

// 2. Embeddings (documents and questions), with cost.
const embedded = await measured(() => embed([...contacts.map((c) => c.content), ...QUESTIONS.map((q) => q.text)]));
if (!embedded.value) throw new Error(`Embedding failed: ${embedded.error}`);
const vectors = embedded.value;
const embedCost = embedded.calls.reduce((sum, call) => sum + (call.cost ?? 0), 0);

// 3. Load the local database through the real migrations.
const db = await migratedDatabase();
await createUser(db, USER, 'eval@example.com');
for (const [index, contact] of contacts.entries()) {
  const { row } = contact;
  await db.query(
    `insert into public.contacts (id, user_id, name, role, company, intent_tag, context_snippet, key_details)
     values ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [row.id, USER, row.name, row.role, row.company, row.intent_tag, row.context_snippet, row.key_details]
  );
  await db.query(
    `insert into public.contact_search (contact_id, user_id, content, content_hash, embedding)
     values ($1, $2, $3, $4, $5::extensions.vector)`,
    [row.id, USER, contact.content, contentHash(contact.content), vectorLiteral(vectors[index]!)]
  );
}

// 4. Ask every question every way.
interface ModeResult {
  mode: string;
  hit1: number;
  hit3: number;
  mrr: number;
  perQuestion: Array<{ question: string; kind: string; rank: number | null }>;
}
const results: ModeResult[] = [];
for (const mode of MODES) {
  let hit1 = 0;
  let hit3 = 0;
  let reciprocal = 0;
  const perQuestion: ModeResult['perQuestion'] = [];
  for (const [index, question] of QUESTIONS.entries()) {
    const queryVector = vectors[contacts.length + index]!;
    const { rows } = await asUser(db, USER, () =>
      db.query<{ contact_id: string; score: number }>(
        'select contact_id, score from public.search_contacts($1, $2::extensions.vector, 8, $3, $4)',
        [keywordQuery(question.text), vectorLiteral(queryVector), mode.weights[0], mode.weights[1]]
      )
    );
    const ranked = rows.filter((row) => row.score > 0).map((row) => row.contact_id);
    const relevant = new Set(question.relevant.map((caseId) => idByCase.get(caseId)!));
    const firstHit = ranked.findIndex((id) => relevant.has(id));
    if (firstHit === 0) hit1 += 1;
    if (firstHit >= 0 && firstHit < 3) hit3 += 1;
    if (firstHit >= 0) reciprocal += 1 / (firstHit + 1);
    perQuestion.push({ question: question.text, kind: question.kind, rank: firstHit >= 0 ? firstHit + 1 : null });
  }
  results.push({ mode: mode.label, hit1, hit3, mrr: reciprocal / QUESTIONS.length, perQuestion });
}
await db.close();

const byKind = (kind: string) => QUESTIONS.filter((q) => q.kind === kind).length;
const kindHit3 = (result: ModeResult, kind: string) =>
  result.perQuestion.filter((q) => q.kind === kind && q.rank !== null && q.rank <= 3).length;

const date = new Date().toISOString().slice(0, 10);
const markdown = `# Ask Ghosty search eval (${date})

${QUESTIONS.length} questions over ${contacts.length} contacts (the production model's extractions of the labeled conversations), ranked by the deployed \`search_contacts\` SQL in a local Postgres with pgvector. As in the app, the keyword leg gets the question without its question-phrasing words (\`keywordQuery\`). "Paraphrase" questions share no key word with the right contact (e.g. "music streaming" for someone at Spotify). Embeddings: CreateAI openai/te3s, ${money(embedCost)} for all ${vectors.length} texts.

${table(
  ['Ranking', 'Top result right', 'Right one in top 3', 'MRR', `Keyword questions, top 3 (${byKind('keyword')})`, `Paraphrase questions, top 3 (${byKind('paraphrase')})`],
  results.map((r) => [
    r.mode,
    pct(r.hit1, QUESTIONS.length),
    pct(r.hit3, QUESTIONS.length),
    r.mrr.toFixed(3),
    `${kindHit3(r, 'keyword')}/${byKind('keyword')}`,
    `${kindHit3(r, 'paraphrase')}/${byKind('paraphrase')}`
  ])
)}

## Rank of the first right contact, per question

${table(
  ['Question', 'Kind', ...results.map((r) => r.mode)],
  QUESTIONS.map((q, i) => [q.text, q.kind, ...results.map((r) => String(r.perQuestion[i]!.rank ?? '–'))])
)}
`;

await writeResult('search', { date, embedCost, results }, markdown);
console.log(markdown);
