// Tests for the eval's own scoring, so a "100%" can be trusted.

import { assertEquals } from 'jsr:@std/assert@1';

import { CASES, on } from './cases.ts';
import { matchCompany, matchName, matchRole, scoreCase, type ExtractedContact } from './score.ts';

Deno.test('date rules: weekdays', () => {
  // 2026-12-12 is a Saturday.
  assertEquals(on.weekday(5)('2026-12-12'), ['2026-12-18']); // "on Friday"
  assertEquals(on.weekday(6)('2026-12-12'), ['2026-12-12', '2026-12-19']); // "this Saturday", said on a Saturday
  assertEquals(on.nextWeekday(1)('2026-12-12'), ['2026-12-14', '2026-12-21']); // "next Monday"
  assertEquals(on.inDays(1)('2026-12-31'), ['2027-01-01']);
});

Deno.test('date rules: days of the month roll into the next month or year', () => {
  assertEquals(on.dayOfMonth(20)('2026-12-12'), ['2026-12-20']);
  assertEquals(on.dayOfMonth(5)('2026-12-12'), ['2027-01-05']);
  assertEquals(on.monthDay(3, 23)('2026-12-12'), ['2027-03-23']);
  assertEquals(on.monthDay(12, 12)('2026-12-12'), ['2026-12-12']);
  assertEquals(on.either(on.none, on.monthDay(5, 1))('2026-12-12'), [null, '2027-05-01']);
});

Deno.test('names ignore accents, case and titles', () => {
  assertEquals(matchName('José Álvarez', 'jose alvarez'), true);
  assertEquals(matchName('Hannah Weiss', 'Dr. Hannah Weiss'), true);
  assertEquals(matchName('Hannah Weiss', 'Hannah West'), false);
  assertEquals(matchName({ includes: 'Raj', uncertain: true }, 'Raj Venkat'), true);
  assertEquals(matchName({ empty: true }, ''), true);
  assertEquals(matchName({ empty: true }, 'Sarah'), false);
});

Deno.test('companies match aliases, spacing and suffixes, and empty means empty', () => {
  assertEquals(matchCompany(['Databricks'], 'Data Bricks'), true);
  assertEquals(matchCompany(['Stanford', 'Stanford University'], 'Stanford University'), true);
  assertEquals(matchCompany(['Stripe'], 'Stripe, Inc.'), true);
  assertEquals(matchCompany(['Spotify'], 'Intel'), false);
  assertEquals(matchCompany(null, ''), true);
  assertEquals(matchCompany(null, 'Some Corp'), false);
});

Deno.test('roles need every group and none of the excluded words', () => {
  const spec = { groups: [['engineering manager']], exclude: ['hiring', 'intern'] };
  assertEquals(matchRole(spec, 'Engineering Manager, Payments'), true);
  assertEquals(matchRole(spec, 'Engineering Manager (hiring interns)'), false);
  assertEquals(matchRole({ groups: [['vp', 'vice president'], ['engineering']] }, 'Vice President of Engineering'), true);
  assertEquals(matchRole({ groups: [['student']], allowNull: true }, null), true);
  assertEquals(matchRole(null, 'Engineer'), false);
});

Deno.test('a perfect extraction scores every field, a wrong one is caught', () => {
  const stripe = CASES.find((testCase) => testCase.id === 'stripe-recruiter')!;
  const perfect: ExtractedContact = {
    name: 'Sarah Kim',
    company: 'Stripe',
    role: 'Senior Technical Recruiter',
    email: 'sarah.kim@stripe.com',
    followUpDate: '2026-12-18',
    intentTag: 'recruiting',
    estimatedSeniority: 'senior',
    uncertainFields: []
  };
  const score = scoreCase(stripe, perfect, '2026-12-12');
  assertEquals(Object.values(score.fields).every(Boolean), true);
  assertEquals(score.hallucinated, []);

  const wrong = scoreCase(stripe, { ...perfect, followUpDate: '2026-12-19', email: null }, '2026-12-12');
  assertEquals(wrong.fields.followUpDate, false);
  assertEquals(wrong.fields.email, false);
});

Deno.test('filling in a field that should be empty counts as made up', () => {
  const coffee = CASES.find((testCase) => testCase.id === 'coffee-line-no-company')!;
  const score = scoreCase(
    coffee,
    {
      name: 'Fatima',
      company: 'CrowdStrike',
      role: 'Security Engineer',
      email: 'fatima@crowdstrike.com',
      followUpDate: null,
      intentTag: 'peer',
      estimatedSeniority: 'unknown',
      uncertainFields: ['name']
    },
    '2026-12-12'
  );
  assertEquals(score.hallucinated.sort(), ['company', 'email']);
  assertEquals(score.flaggedUncertainName, true);
});
