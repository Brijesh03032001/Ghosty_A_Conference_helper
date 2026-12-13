// Helpers shared by the eval runners (Deno).

import { onUsage, type UsageRecord } from '../supabase/functions/_shared/createai.ts';

export const RESULTS_DIR = new URL('./results/', import.meta.url);

/** A CreateAI model, as provider/name (e.g. "aws/claude5_5_sonnet"). */
export function useTextModel(model: string) {
  const [provider, name] = model.split('/');
  if (!provider || !name) throw new Error(`Model must look like provider/name, got "${model}".`);
  Deno.env.set('CREATEAI_MODEL_PROVIDER', provider);
  Deno.env.set('CREATEAI_MODEL_NAME', name);
}

export function useVisionModel(model: string) {
  const [provider, name] = model.split('/');
  if (!provider || !name) throw new Error(`Model must look like provider/name, got "${model}".`);
  Deno.env.set('CREATEAI_VISION_PROVIDER', provider);
  Deno.env.set('CREATEAI_VISION_MODEL', name);
}

/** Collect the CreateAI calls made while `work` runs. */
export async function measured<T>(work: () => Promise<T>): Promise<{ value?: T; error?: string; ms: number; calls: UsageRecord[] }> {
  const calls: UsageRecord[] = [];
  onUsage((usage) => calls.push(usage));
  const started = performance.now();
  try {
    const value = await work();
    return { value, ms: Math.round(performance.now() - started), calls };
  } catch (error) {
    const message = error instanceof Error ? `${(error as { code?: string }).code ?? error.name}: ${error.message}` : String(error);
    return { error: message, ms: Math.round(performance.now() - started), calls };
  } finally {
    onUsage(null);
  }
}

export function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[index]!;
}

export const pct = (part: number, whole: number) => (whole ? `${((100 * part) / whole).toFixed(1)}%` : '–');
export const money = (value: number) => `$${value.toFixed(4)}`;

/** Run `work` over items with limited concurrency, keeping order. */
export async function mapLimit<T, R>(items: T[], limit: number, work: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await work(items[index]!, index);
    }
  });
  await Promise.all(workers);
  return results;
}

export async function writeResult(name: string, data: unknown, markdown: string) {
  await Deno.mkdir(RESULTS_DIR, { recursive: true });
  await Deno.writeTextFile(new URL(`${name}.json`, RESULTS_DIR), `${JSON.stringify(data, null, 2)}\n`);
  await Deno.writeTextFile(new URL(`${name}.md`, RESULTS_DIR), `${markdown.trim()}\n`);
}

export function table(headers: string[], rows: Array<Array<string | number>>): string {
  return [
    `| ${headers.join(' | ')} |`,
    `| ${headers.map(() => '---').join(' | ')} |`,
    ...rows.map((row) => `| ${row.join(' | ')} |`)
  ].join('\n');
}

/** Models from argv (`--models a/b,c/d`) or the default list. */
export function modelsFromArgs(defaults: string[]): string[] {
  const flag = Deno.args.find((arg) => arg.startsWith('--models='));
  return flag ? flag.slice('--models='.length).split(',').filter(Boolean) : defaults;
}
