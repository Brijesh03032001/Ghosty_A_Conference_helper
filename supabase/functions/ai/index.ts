// Edge Function `ai`: every Ghosty AI feature, routed by `task`.
// The CreateAI token stays here on the server; the app only sends its
// Supabase session.

import { requireUser } from '../_shared/auth.ts';
import { HttpError, json, readJson, serve } from '../_shared/http.ts';
import { analyzeCapture, askNetwork, draftFollowUps, planEvent, rewriteDraft, type TaskContext } from './tasks.ts';

const MAX_BODY_BYTES = 200_000;

// deno-lint-ignore no-explicit-any
const tasks: Record<string, (input: any, context: TaskContext) => Promise<unknown>> = {
  analyze_capture: analyzeCapture,
  draft_followups: draftFollowUps,
  rewrite_draft: rewriteDraft,
  plan_event: planEvent,
  ask_network: askNetwork
};

serve(async (request) => {
  const user = await requireUser(request);
  const body = await readJson<{ task?: string; input?: unknown }>(request, MAX_BODY_BYTES);

  const run = body.task ? tasks[body.task] : undefined;
  if (!run) {
    throw new HttpError(400, 'unknown_task', `Unknown task. Use one of: ${Object.keys(tasks).join(', ')}.`);
  }

  const started = Date.now();
  const result = await run(body.input ?? {}, { user, request });
  console.log(`[ai] task=${body.task} user=${user.id.slice(0, 8)} ms=${Date.now() - started}`);
  return json(result);
});
