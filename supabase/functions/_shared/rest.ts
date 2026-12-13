// Database access from an Edge Function *as the signed-in user*.
//
// Requests go to PostgREST with the caller's own access token, so Postgres
// Row-Level Security applies exactly as it does in the app: a function can
// only read and write the caller's rows. No service-role key is used.

import { HttpError } from './http.ts';

export interface UserRest {
  select<T>(path: string): Promise<T[]>;
  upsert(table: string, rows: Record<string, unknown>[], onConflict: string): Promise<void>;
  rpc<T>(name: string, args: Record<string, unknown>): Promise<T>;
}

export function userRest(request: Request): UserRest {
  const base = Deno.env.get('SUPABASE_URL');
  if (!base) throw new HttpError(500, 'config', 'SUPABASE_URL is not available to the function.');
  const headers = {
    Authorization: request.headers.get('authorization') ?? '',
    apikey: request.headers.get('apikey') ?? Deno.env.get('SUPABASE_ANON_KEY') ?? '',
    'Content-Type': 'application/json'
  };

  const call = async (path: string, init: RequestInit = {}) => {
    const response = await fetch(`${base}/rest/v1/${path}`, { ...init, headers: { ...headers, ...(init.headers ?? {}) } });
    if (!response.ok) {
      const detail = await response.text();
      console.error('[rest] error', response.status, path.split('?')[0], detail.slice(0, 300));
      throw new HttpError(502, 'database', 'The Ghosty database could not be read. Try again.');
    }
    return response;
  };

  return {
    async select<T>(path: string) {
      return (await (await call(path)).json()) as T[];
    },
    async upsert(table, rows, onConflict) {
      if (!rows.length) return;
      await call(`${table}?on_conflict=${onConflict}`, {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify(rows)
      });
    },
    async rpc<T>(name: string, args: Record<string, unknown>) {
      return (await (await call(`rpc/${name}`, { method: 'POST', body: JSON.stringify(args) })).json()) as T;
    }
  };
}
