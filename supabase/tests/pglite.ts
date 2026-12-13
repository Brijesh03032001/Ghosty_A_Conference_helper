// A local Postgres (PGlite, with pgvector) that runs Ghosty's real migration
// files. Supabase-only pieces (the auth schema, roles, the Realtime
// publication) are stubbed just enough for the migrations to apply.
//
// Used by the database tests and the search eval, so both exercise the exact
// SQL that is deployed.

import { PGlite } from 'npm:@electric-sql/pglite@0.3';
import { vector } from 'npm:@electric-sql/pglite@0.3/vector';

const MIGRATIONS_DIR = new URL('../migrations/', import.meta.url);

const SUPABASE_STUBS = `
create schema if not exists extensions;
create schema if not exists auth;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable
  as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create role anon nologin;
create role authenticated nologin;
create publication supabase_realtime;
`;

const GRANTS = `
grant usage on schema public, auth, extensions to authenticated;
grant all on all tables in schema public to authenticated;
grant execute on function auth.uid() to authenticated;
`;

export async function migratedDatabase(): Promise<PGlite> {
  const db = await PGlite.create({ extensions: { vector } });
  await db.exec(SUPABASE_STUBS);
  const files = [...Deno.readDirSync(MIGRATIONS_DIR)]
    .map((entry) => entry.name)
    .filter((name) => name.endsWith('.sql'))
    .sort();
  for (const file of files) {
    await db.exec(await Deno.readTextFile(new URL(file, MIGRATIONS_DIR)));
  }
  await db.exec(GRANTS);
  return db;
}

/** Create an auth user (the sign-up trigger adds their profile row). */
export async function createUser(db: PGlite, id: string, email: string) {
  await db.query('insert into auth.users (id, email) values ($1, $2)', [id, email]);
}

/** Run `work` as a signed-in user, with RLS enforced. */
export async function asUser<T>(db: PGlite, userId: string, work: () => Promise<T>): Promise<T> {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${userId}', false);`);
  try {
    return await work();
  } finally {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`);
  }
}

/** pgvector's text format. */
export function vectorLiteral(values: number[]): string {
  return `[${values.join(',')}]`;
}
