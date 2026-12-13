// Business-card eval: runs Ghosty's production card reader (the same prompt
// and cleaning the `scan-card` function uses) over the generated cards, for
// each vision model, and scores every field.
//
// Run: npm run eval:cards        (generates the images first)

import { readCard } from '../../supabase/functions/_shared/card.ts';
import { normalize } from '../extraction/score.ts';
import { mapLimit, measured, modelsFromArgs, money, pct, percentile, table, useVisionModel, writeResult } from '../lib.ts';

const MODELS = modelsFromArgs(['aws/claude5_5_haiku', 'openai/gpt4o', 'gcp-deepmind/geminiflash3_5']);
const CARD_FIELDS = ['name', 'title', 'company', 'email', 'phone', 'url'] as const;
type CardField = (typeof CARD_FIELDS)[number];

interface Truth {
  id: string;
  condition: string;
  isCard: boolean;
  name?: string;
  title?: string;
  company?: string;
  email?: string;
  phone?: string;
  url?: string;
}

const truth = JSON.parse(await Deno.readTextFile(new URL('./truth.json', import.meta.url))) as Truth[];

const digits = (value: string) => value.replace(/\D/g, '');
const bareUrl = (value: string) => value.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/+$/, '');

function fieldMatches(field: CardField, expected: string, actual: string): boolean {
  switch (field) {
    case 'email':
      return actual.trim().toLowerCase() === expected.toLowerCase();
    case 'phone': {
      const [want, got] = [digits(expected), digits(actual)];
      return want === got || (got.length >= 10 && want.endsWith(got)) || (want.length >= 10 && got.endsWith(want));
    }
    case 'url':
      return bareUrl(actual) === bareUrl(expected);
    default:
      return normalize(actual) === normalize(expected);
  }
}

const summaries = [];
const runs: Record<string, unknown[]> = {};

for (const model of MODELS) {
  useVisionModel(model);
  console.log(`\n▶ ${model}: ${truth.length} images`);
  const results = await mapLimit(truth, 3, async (card) => {
    const image = await Deno.readFile(new URL(`./images/${card.id}.jpg`, import.meta.url));
    const base64 = btoa(Array.from(image, (byte) => String.fromCharCode(byte)).join(''));
    const run = await measured(() => readCard(base64, 'image/jpeg'));
    const cost = run.calls.reduce((sum, call) => sum + (call.cost ?? 0), 0);
    if (!run.value) {
      console.log(`  ✗ ${card.id}: ${run.error}`);
      return { id: card.id, condition: card.condition, ms: run.ms, cost, error: run.error };
    }
    const reading = run.value;
    if (!card.isCard) {
      const correct = !reading.isCard;
      console.log(`  ${correct ? '✓' : '•'} ${card.id} ${run.ms}ms  isCard=${reading.isCard}`);
      return { id: card.id, condition: card.condition, ms: run.ms, cost, rejectedNonCard: correct };
    }
    const fields = Object.fromEntries(
      CARD_FIELDS.map((field) => [field, fieldMatches(field, card[field] ?? '', reading.contact[field])])
    ) as Record<CardField, boolean>;
    const misses = CARD_FIELDS.filter((field) => !fields[field]);
    console.log(`  ${misses.length ? '•' : '✓'} ${card.id} ${run.ms}ms${misses.length ? `  missed: ${misses.map((f) => `${f}=${JSON.stringify(reading.contact[f])}`).join(', ')}` : ''}`);
    return { id: card.id, condition: card.condition, ms: run.ms, cost, fields, read: reading.contact };
  });
  runs[model] = results;

  const cards = results.filter((run) => 'fields' in run) as Array<{ fields: Record<CardField, boolean>; condition: string }>;
  const cardCount = truth.filter((card) => card.isCard).length;
  const hits = (field: CardField) => cards.filter((run) => run.fields[field]).length;
  const nonCard = results.find((run) => 'rejectedNonCard' in run) as { rejectedNonCard: boolean } | undefined;
  const byCondition: Record<string, string> = {};
  for (const condition of [...new Set(truth.filter((c) => c.isCard).map((c) => c.condition))]) {
    const group = cards.filter((run) => run.condition === condition);
    const groupHits = group.reduce((sum, run) => sum + CARD_FIELDS.filter((field) => run.fields[field]).length, 0);
    byCondition[condition] = pct(groupHits, truth.filter((c) => c.condition === condition && c.isCard).length * CARD_FIELDS.length);
  }
  summaries.push({
    model,
    cards: cardCount,
    errors: results.filter((run) => 'error' in run).length,
    fieldAccuracy: CARD_FIELDS.reduce((sum, field) => sum + hits(field), 0) / (cardCount * CARD_FIELDS.length),
    perfectCards: cards.filter((run) => CARD_FIELDS.every((field) => run.fields[field])).length,
    perField: Object.fromEntries(CARD_FIELDS.map((field) => [field, hits(field) / cardCount])),
    byCondition,
    rejectedNonCard: nonCard?.rejectedNonCard ?? false,
    p50Ms: percentile(results.map((run) => run.ms), 50),
    p95Ms: percentile(results.map((run) => run.ms), 95),
    costPerCard: results.reduce((sum, run) => sum + run.cost, 0) / results.length
  });
}

const date = new Date().toISOString().slice(0, 10);
const conditions = Object.keys(summaries[0]?.byCondition ?? {});
const markdown = `# Business-card eval (${date})

${truth.filter((c) => c.isCard).length} generated cards × ${CARD_FIELDS.length} fields (${CARD_FIELDS.join(', ')}), plus one image that isn't a card. Images are resized and compressed like the app does before upload (1280 px, JPEG 70%).

${table(
  ['Model', 'Field accuracy', 'Every field right', 'Rejected non-card', 'Errors', 'p50', 'p95', 'Cost / card'],
  summaries.map((s) => [
    s.model,
    pct(s.fieldAccuracy * s.cards * CARD_FIELDS.length, s.cards * CARD_FIELDS.length),
    `${s.perfectCards}/${s.cards}`,
    s.rejectedNonCard ? 'yes' : 'no',
    s.errors,
    `${(s.p50Ms / 1000).toFixed(1)} s`,
    `${(s.p95Ms / 1000).toFixed(1)} s`,
    money(s.costPerCard)
  ])
)}

## By photo condition (field accuracy)

${table(['Model', ...conditions], summaries.map((s) => [s.model, ...conditions.map((c) => s.byCondition[c] ?? '–')]))}

## Per field

${table(['Model', ...CARD_FIELDS], summaries.map((s) => [s.model, ...CARD_FIELDS.map((f) => pct(s.perField[f]! * s.cards, s.cards))]))}
`;

await writeResult('cards', { date, summaries, runs }, markdown);
console.log(`\n${markdown}`);
