// Scores one extraction against its labels. Pure functions with no imports
// beyond the case types, so the app's Jest suite can test the scorer itself.

import type { ExtractionCase, RoleSpec } from './cases.ts';

export const FIELDS = ['name', 'company', 'role', 'email', 'followUpDate', 'intent', 'seniority'] as const;
export type Field = (typeof FIELDS)[number];

export interface ExtractedContact {
  name: string;
  company: string | null;
  role: string | null;
  email: string | null;
  followUpDate: string | null;
  intentTag: string;
  estimatedSeniority: string;
  uncertainFields: string[];
}

export interface CaseScore {
  fields: Record<Field, boolean>;
  /** Fields that should have been empty but were filled in (made up). */
  hallucinated: Field[];
  /** For partial/unknown names: did the model flag the name as uncertain? */
  flaggedUncertainName: boolean | null;
}

/** Lowercase, strip accents, punctuation and honorifics, collapse spaces. */
export function normalize(value: string | null | undefined): string {
  return (value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9@.+\s-]/g, ' ')
    .replace(/\b(dr|prof|professor|mr|mrs|ms)\.?\s+/g, '')
    .replace(/[.-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function companyKey(value: string): string {
  return normalize(value)
    .replace(/\b(inc|llc|ltd|corp|corporation|co|the)\b/g, '')
    .replace(/\s+/g, '');
}

const isEmpty = (value: string | null | undefined) => !value || !value.trim();

export function matchName(expected: ExtractionCase['expected']['name'], actual: string): boolean {
  if (typeof expected === 'string') return normalize(expected) === normalize(actual);
  if ('empty' in expected) return isEmpty(actual) || /unknown|unnamed/i.test(actual);
  return normalize(actual).includes(normalize(expected.includes));
}

export function matchCompany(expected: string[] | null, actual: string | null): boolean {
  if (expected === null) return isEmpty(actual);
  if (isEmpty(actual)) return false;
  const got = companyKey(actual!);
  return expected.some((alias) => {
    const want = companyKey(alias);
    return got === want || (want.length >= 3 && got.includes(want)) || (got.length >= 3 && want.includes(got));
  });
}

export function matchRole(expected: RoleSpec | null, actual: string | null): boolean {
  if (expected === null) return isEmpty(actual);
  if (isEmpty(actual)) return Boolean(expected.allowNull);
  const got = normalize(actual).replace(/-/g, ' ');
  const has = (word: string) => got.includes(normalize(word));
  return expected.groups.every((group) => group.some(has)) && !(expected.exclude ?? []).some(has);
}

/** `today` is the date the model was told (YYYY-MM-DD). */
export function scoreCase(testCase: ExtractionCase, actual: ExtractedContact, today: string): CaseScore {
  const { expected } = testCase;
  const acceptedDates = expected.followUpDate(today);
  const fields: Record<Field, boolean> = {
    name: matchName(expected.name, actual.name),
    company: matchCompany(expected.company, actual.company),
    role: matchRole(expected.role, actual.role),
    email:
      expected.email === null
        ? isEmpty(actual.email)
        : (actual.email ?? '').trim().toLowerCase() === expected.email.toLowerCase(),
    followUpDate: acceptedDates.includes(isEmpty(actual.followUpDate) ? null : actual.followUpDate),
    intent: expected.intent.includes(actual.intentTag),
    seniority: expected.seniority.includes(actual.estimatedSeniority)
  };

  const hallucinated: Field[] = [];
  if (expected.company === null && !isEmpty(actual.company)) hallucinated.push('company');
  if (expected.role === null && !isEmpty(actual.role)) hallucinated.push('role');
  if (expected.email === null && !isEmpty(actual.email)) hallucinated.push('email');
  if (acceptedDates.every((value) => value === null) && !isEmpty(actual.followUpDate)) {
    hallucinated.push('followUpDate');
  }
  if (typeof expected.name === 'object' && 'empty' in expected.name && !matchName(expected.name, actual.name)) {
    hallucinated.push('name');
  }

  const nameIsUnclear = typeof expected.name === 'object';
  return {
    fields,
    hallucinated,
    flaggedUncertainName: nameIsUnclear ? actual.uncertainFields.includes('name') : null
  };
}
