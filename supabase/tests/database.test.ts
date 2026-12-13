// Database tests: apply the real migrations to a local Postgres and check
// Row-Level Security, the hybrid search function, the card capture source and
// the Realtime publication.
//
// Run: npm run test:db

import { assert, assertEquals, assertRejects } from 'jsr:@std/assert@1';

import { asUser, createUser, migratedDatabase, vectorLiteral } from './pglite.ts';

const ALICE = '00000000-0000-4000-8000-00000000000a';
const BOB = '00000000-0000-4000-8000-00000000000b';

/** A 1536-d unit vector pointing mostly along `axis`. */
function axisVector(axis: number, blend = 0): number[] {
  const values = new Array(1536).fill(0);
  values[axis] = 1 - blend;
  values[(axis + 1) % 1536] = blend;
  return values;
}

async function seed() {
  const db = await migratedDatabase();
  await createUser(db, ALICE, 'alice@example.com');
  await createUser(db, BOB, 'bob@example.com');

  const contacts = [
    { id: '10000000-0000-4000-8000-000000000001', user: ALICE, name: 'Priya Raman', content: 'Priya Raman, staff engineer building warehouse robotics and robot arms', axis: 1 },
    { id: '10000000-0000-4000-8000-000000000002', user: ALICE, name: 'Leo Park', content: 'Leo Park, recruiter hiring data scientists for the payments team', axis: 2 },
    { id: '10000000-0000-4000-8000-000000000003', user: ALICE, name: 'Mina Torres', content: 'Mina Torres, designer who offered to mentor you on portfolio reviews', axis: 3 },
    { id: '10000000-0000-4000-8000-000000000004', user: BOB, name: 'Bob Secret', content: 'Bob Secret, robotics founder who must never show up in Alice results', axis: 1 }
  ];
  for (const contact of contacts) {
    await db.query('insert into public.contacts (id, user_id, name) values ($1, $2, $3)', [contact.id, contact.user, contact.name]);
    await db.query(
      'insert into public.contact_search (contact_id, user_id, content, content_hash, embedding) values ($1, $2, $3, $4, $5::extensions.vector)',
      [contact.id, contact.user, contact.content, 'h', vectorLiteral(axisVector(contact.axis))]
    );
  }
  return { db, contacts };
}

type Match = { contact_id: string; keyword_rank: number | null; semantic_rank: number | null; score: number };

async function search(db: Awaited<ReturnType<typeof migratedDatabase>>, text: string, embedding: number[], weights = [1, 1]) {
  const { rows } = await db.query<Match>(
    'select * from public.search_contacts($1, $2::extensions.vector, 8, $3, $4)',
    [text, vectorLiteral(embedding), weights[0], weights[1]]
  );
  return rows;
}

Deno.test('migrations apply and add the search table, card source and realtime tables', async () => {
  const db = await migratedDatabase();
  const { rows } = await db.query<{ tablename: string }>(
    "select tablename from pg_publication_tables where pubname = 'supabase_realtime' order by tablename"
  );
  assertEquals(rows.map((row) => row.tablename), ['captures', 'contacts', 'events', 'follow_ups', 'profiles']);
  await db.close();
});

Deno.test('hybrid search finds a keyword match even when meaning points elsewhere', async () => {
  const { db, contacts } = await seed();
  const results = await asUser(db, ALICE, () => search(db, 'who builds robotics?', axisVector(3)));
  assertEquals(results[0]?.contact_id, contacts[0]!.id, 'the keyword "robotics" should lift Priya to the top');
  assertEquals(results[0]?.keyword_rank, 1);
  await db.close();
});

Deno.test('hybrid search finds a meaning match with no shared words', async () => {
  const { db, contacts } = await seed();
  // No keyword overlap with any document; the embedding points at Leo.
  const results = await asUser(db, ALICE, () => search(db, 'quantitative analytics openings', axisVector(2, 0.1)));
  assertEquals(results[0]?.contact_id, contacts[1]!.id);
  assertEquals(results[0]?.keyword_rank, null);
  assertEquals(results[0]?.semantic_rank, 1);
  await db.close();
});

Deno.test('setting a weight to 0 turns that leg off', async () => {
  const { db } = await seed();
  const keywordOnly = await asUser(db, ALICE, () => search(db, 'robotics', axisVector(2), [1, 0]));
  assert(keywordOnly.every((row) => row.semantic_rank === null));
  const semanticOnly = await asUser(db, ALICE, () => search(db, 'robotics', axisVector(2), [0, 1]));
  assert(semanticOnly.every((row) => row.keyword_rank === null));
  await db.close();
});

Deno.test('RLS: search and the search table only ever return the caller’s rows', async () => {
  const { db, contacts } = await seed();
  const bobContact = contacts[3]!.id;

  const results = await asUser(db, ALICE, () => search(db, 'robotics founder', axisVector(1)));
  assert(results.length > 0);
  assert(!results.some((row) => row.contact_id === bobContact), 'Alice must never see Bob’s contact');

  const visible = await asUser(db, ALICE, () => db.query<{ contact_id: string }>('select contact_id from public.contact_search'));
  assertEquals(visible.rows.length, 3);

  // Alice can't index Bob's contact, even by naming it directly.
  await assertRejects(() =>
    asUser(db, ALICE, () =>
      db.query(
        'insert into public.contact_search (contact_id, user_id, content, content_hash, embedding) values ($1, $2, $3, $4, $5::extensions.vector)',
        [bobContact, ALICE, 'hijack', 'h', vectorLiteral(axisVector(9))]
      )
    )
  );

  // Signed out (no user): nothing.
  const anonymous = await asUser(db, '', () => search(db, 'robotics', axisVector(1)));
  assertEquals(anonymous.length, 0);
  await db.close();
});

Deno.test('deleting a contact removes its search document', async () => {
  const { db, contacts } = await seed();
  await asUser(db, ALICE, () => db.query('delete from public.contacts where id = $1', [contacts[0]!.id]));
  const { rows } = await db.query('select 1 from public.contact_search where contact_id = $1', [contacts[0]!.id]);
  assertEquals(rows.length, 0);
  await db.close();
});

Deno.test('captures accept the card source and reject unknown ones', async () => {
  const { db } = await seed();
  await asUser(db, ALICE, () =>
    db.query("insert into public.captures (user_id, source, transcript) values ($1, 'card', 'Read from a business card')", [ALICE])
  );
  await assertRejects(() =>
    asUser(db, ALICE, () => db.query("insert into public.captures (user_id, source) values ($1, 'fax')", [ALICE]))
  );
  await db.close();
});
