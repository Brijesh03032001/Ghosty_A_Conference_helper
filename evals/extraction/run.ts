// Extraction eval: runs Ghosty's production `analyze_capture` code (the same
// prompt and output validation the Edge Function uses) over labeled
// conversations, for each model, and scores every field.
//
// Run: npm run eval:extraction            (default models)
//      npm run eval:extraction -- --models=aws/claude5_5_sonnet

import { analyzeCapture } from '../../supabase/functions/ai/tasks.ts';
import { mapLimit, measured, modelsFromArgs, money, pct, percentile, table, useTextModel, writeResult } from '../lib.ts';
import { CASES, EVAL_PROFILE } from './cases.ts';
import { FIELDS, scoreCase, type CaseScore, type ExtractedContact } from './score.ts';

/** The device's local date, exactly as the app sends it (override with EVAL_TODAY=YYYY-MM-DD). */
function localToday() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}
const EVAL_TODAY = Deno.env.get('EVAL_TODAY') || localToday();

const MODELS = modelsFromArgs(['openai/gpt6_luna', 'aws/claude5_5_sonnet', 'aws/claude5_5_haiku']);

interface CaseRun {
  id: string;
  ms: number;
  cost: number;
  error?: string;
  extracted?: ExtractedContact;
  score?: CaseScore;
}

const summaries = [];
const runs: Record<string, CaseRun[]> = {};

for (const model of MODELS) {
  useTextModel(model);
  console.log(`\n▶ ${model}: ${CASES.length} cases (today = ${EVAL_TODAY})`);
  // Cases run three at a time; each still makes its own single call.
  const results = await mapLimit(CASES, 3, async (testCase): Promise<CaseRun> => {
    const run = await measured(() =>
      analyzeCapture({ transcript: testCase.transcript, today: EVAL_TODAY, profile: EVAL_PROFILE, companyHint: testCase.companyHint ?? '' })
    );
    const cost = run.calls.reduce((sum, call) => sum + (call.cost ?? 0), 0);
    if (!run.value) {
      console.log(`  ✗ ${testCase.id}: ${run.error}`);
      return { id: testCase.id, ms: run.ms, cost, error: run.error };
    }
    const extracted = run.value.contact as ExtractedContact;
    const score = scoreCase(testCase, extracted, EVAL_TODAY);
    const misses = FIELDS.filter((field) => !score.fields[field]);
    console.log(`  ${misses.length ? '•' : '✓'} ${testCase.id} ${run.ms}ms${misses.length ? `  missed: ${misses.map((f) => `${f}=${JSON.stringify(f === 'intent' ? extracted.intentTag : f === 'seniority' ? extracted.estimatedSeniority : extracted[f as keyof ExtractedContact])}`).join(', ')}` : ''}`);
    return { id: testCase.id, ms: run.ms, cost, extracted, score };
  });
  runs[model] = results;

  const scored = results.filter((run) => run.score);
  const fieldHits = Object.fromEntries(
    FIELDS.map((field) => [field, scored.filter((run) => run.score!.fields[field]).length])
  ) as Record<string, number>;
  const totalHits = Object.values(fieldHits).reduce((a, b) => a + b, 0);
  const uncertainCases = scored.filter((run) => run.score!.flaggedUncertainName !== null);
  summaries.push({
    model,
    cases: CASES.length,
    errors: results.length - scored.length,
    fieldAccuracy: totalHits / (CASES.length * FIELDS.length),
    perfectCases: scored.filter((run) => FIELDS.every((field) => run.score!.fields[field])).length,
    perField: Object.fromEntries(FIELDS.map((field) => [field, fieldHits[field]! / CASES.length])),
    hallucinations: scored.reduce((sum, run) => sum + run.score!.hallucinated.length, 0),
    unclearNamesFlagged: `${uncertainCases.filter((run) => run.score!.flaggedUncertainName).length}/${uncertainCases.length}`,
    p50Ms: percentile(results.map((run) => run.ms), 50),
    p95Ms: percentile(results.map((run) => run.ms), 95),
    totalCost: results.reduce((sum, run) => sum + run.cost, 0),
    costPerCapture: results.reduce((sum, run) => sum + run.cost, 0) / CASES.length
  });
}

const date = new Date().toISOString().slice(0, 10);
const markdown = `# Extraction eval (${date})

${CASES.length} labeled conversations × ${FIELDS.length} fields (${FIELDS.join(', ')}), scored against the production \`analyze_capture\` prompt. The model is told today is ${EVAL_TODAY}, as the app would tell it. "Made up" counts fields that should have been empty but were filled in.

${table(
  ['Model', 'Field accuracy', 'All 7 fields right', 'Made up', 'Unclear names flagged', 'Errors', 'p50', 'p95', 'Cost / capture'],
  summaries.map((s) => [
    s.model,
    pct(s.fieldAccuracy * CASES.length * FIELDS.length, CASES.length * FIELDS.length),
    `${s.perfectCases}/${s.cases}`,
    s.hallucinations,
    s.unclearNamesFlagged,
    s.errors,
    `${(s.p50Ms / 1000).toFixed(1)} s`,
    `${(s.p95Ms / 1000).toFixed(1)} s`,
    money(s.costPerCapture)
  ])
)}

## Per field

${table(
  ['Model', ...FIELDS],
  summaries.map((s) => [s.model, ...FIELDS.map((field) => pct(s.perField[field]! * CASES.length, CASES.length))])
)}
`;

await writeResult('extraction', { date, today: EVAL_TODAY, summaries, runs }, markdown);
console.log(`\n${markdown}`);
