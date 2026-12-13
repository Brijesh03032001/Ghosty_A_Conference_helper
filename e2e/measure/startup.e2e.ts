/**
 * Startup time over repeated cold starts, read from Ghosty's own timer
 * (JS start → Capture screen drawn with the user's data loaded).
 *
 * Run against a production bundle for representative numbers:
 *   EXPO_PUBLIC_DIAGNOSTICS=1 npx expo start --no-dev --minify
 *   npm run e2e:startup
 */

import { goToTab, record, restartGhosty, scrollTo } from '../helpers';

const RUNS = Number(process.env.E2E_STARTUP_RUNS ?? 20);

async function readLastStartup() {
  await goToTab('Profile');
  const line = await scrollTo('name == "startup-times"');
  const text = (await line.getAttribute('label')) ?? '';
  const match = /Last (\d+) ms .*\((\w+) bundle, to (\w+)\)/.exec(text);
  if (!match) throw new Error(`Unexpected startup line: "${text}"`);
  return { ms: Number(match[1]), bundle: match[2], screen: match[3] };
}

const percentile = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)];

describe('Startup time', () => {
  it(`measures ${RUNS} cold starts`, async function () {
    this.timeout(RUNS * 90_000);
    const samples: number[] = [];
    let bundle = '';
    for (let run = 1; run <= RUNS; run += 1) {
      await restartGhosty();
      await driver.pause(1500); // the sample is saved just after the first frame
      const sample = await readLastStartup();
      expect(sample.screen).toBe('Capture');
      bundle = sample.bundle;
      record('startup', { run, ...sample });
      samples.push(sample.ms);
    }
    const sorted = [...samples].sort((a, b) => a - b);
    const summary = {
      bundle,
      runs: RUNS,
      medianMs: percentile(sorted, 0.5),
      p90Ms: percentile(sorted, 0.9),
      minMs: sorted[0],
      maxMs: sorted[sorted.length - 1]
    };
    record('startup-summary', summary);
    console.log(`Startup (${bundle} bundle): ${JSON.stringify(summary)}`);
  });
});
