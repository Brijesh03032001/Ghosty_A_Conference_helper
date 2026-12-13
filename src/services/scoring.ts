/**
 * Transparent Connection Value Score (1-10). See .kiro/steering/scoring-algorithm.md.
 * Every factor is shown to the user with its points; nothing is hidden.
 */

import { CompanyTier, Contact, ExtractedContactCard, IntentTag, SalaryBand, ScoreFactor, Seniority } from '../types';

const intentWeights: Record<IntentTag, number> = {
  recruiting: 2,
  mentor: 1.5,
  amplifier: 1.2,
  collaborator: 1.15,
  peer: 0.8
};

const seniorityWeights: Record<Seniority, number> = {
  junior: 0.8,
  mid: 1.4,
  senior: 2.2,
  director: 2.6,
  vp: 2.9,
  'c-suite': 3,
  unknown: 1
};

const companyTierPoints: Record<CompanyTier, number> = {
  big_tech: 2,
  enterprise: 1.6,
  growth: 1.4,
  startup: 1.1,
  nonprofit_or_academic: 1,
  unknown: 0.7
};

export const companyTierLabels: Record<CompanyTier, string> = {
  big_tech: 'Big tech',
  enterprise: 'Large company',
  growth: 'Scale-up',
  startup: 'Startup',
  nonprofit_or_academic: 'Nonprofit / academic',
  unknown: 'Unknown size'
};

const SALARY_SOURCE = 'Role-based estimate (not market data)';

/** A rough US salary range for the contact's role, labelled as an estimate. */
export function getSalaryBand(role: string, tier: CompanyTier): SalaryBand | null {
  const normalized = role.toLowerCase();
  if (!normalized.trim()) return null;

  // First match wins, so more senior / more specific titles come first.
  const bands: Array<[RegExp, [number, number]]> = [
    [/\b(vp|vice president|chief|cto|ceo|cfo|coo|head of)\b/, [250000, 450000]],
    [/\bdirector\b/, [200000, 330000]],
    [/\b(product manager|pm|product lead|product owner)\b/, [140000, 240000]],
    [/\bmanager\b/, [150000, 260000]],
    [/\bfounder\b/, [100000, 300000]],
    [/\b(engineer|engineering|developer|scientist|architect|swe|sre|devops)\b/, [120000, 230000]],
    [/\b(designer|analyst|consultant)\b/, [90000, 170000]],
    [/\b(recruiter|talent|sourcer)\b/, [70000, 140000]]
  ];
  const base: [number, number] = bands.find(([pattern]) => pattern.test(normalized))?.[1] ?? [55000, 110000];

  const multiplier = tier === 'big_tech' ? 1.2 : tier === 'startup' || tier === 'nonprofit_or_academic' ? 0.85 : 1;
  return {
    role,
    low: Math.round((base[0] * multiplier) / 1000) * 1000,
    high: Math.round((base[1] * multiplier) / 1000) * 1000,
    source: SALARY_SOURCE
  };
}

export interface ScoringContext {
  careerGoal: string;
  targetRoles: string[];
}

export function calculateConnectionValue(
  extracted: Pick<
    ExtractedContactCard,
    'company' | 'role' | 'estimatedSeniority' | 'companyTier' | 'intentTag' | 'contextSnippet'
  >,
  context: ScoringContext,
  createdAt = new Date().toISOString()
) {
  const company = extracted.company?.trim() || 'Unknown company';
  const role = extracted.role?.trim() || 'Unknown role';
  const roleWeight = seniorityWeights[extracted.estimatedSeniority];
  const companyTier = companyTierPoints[extracted.companyTier];
  const intentWeight = intentWeights[extracted.intentTag];
  const relevance = calculateRelevance(role, extracted.contextSnippet, context);
  const recencyBonus = calculateRecencyBonus(createdAt);

  const raw = roleWeight * 1.05 + companyTier * 1.05 + intentWeight * 1.35 + relevance * 1.2 + recencyBonus;
  const score = Math.min(10, Math.max(1, Number(raw.toFixed(1))));

  const valueBreakdown: ScoreFactor[] = [
    { label: 'Role Seniority', detail: role, value: round(roleWeight), max: 3 },
    {
      label: 'Company Tier',
      detail: `${company} · ${companyTierLabels[extracted.companyTier]}`,
      value: round(companyTier),
      max: 2
    },
    { label: 'Opportunity Type', detail: `#${extracted.intentTag}`, value: round(intentWeight), max: 2 },
    {
      label: 'Career Relevance',
      detail: context.careerGoal || 'Set a career goal in your profile',
      value: round(relevance),
      max: 2
    },
    { label: 'Recency Bonus', detail: 'Captured today', value: round(recencyBonus), max: 1 }
  ];

  const salaryBand = getSalaryBand(extracted.role ?? '', extracted.companyTier);
  const estimatedCareerValue = salaryBand
    ? Math.round((((salaryBand.low + salaryBand.high) / 2) * (score / 10)) / 1000) * 1000
    : 0;

  return { score, valueBreakdown, salaryBand, estimatedCareerValue };
}

export function rankFollowUps(contacts: Contact[]) {
  const urgencyWeight = { overdue: 1.4, today: 1.25, soon: 1.08, later: 0.9 };
  return [...contacts]
    .filter((contact) => !contact.followedUpAt)
    .sort((a, b) => b.valueScore * urgencyWeight[b.urgency] - a.valueScore * urgencyWeight[a.urgency]);
}

export function calculatePipelineValue(contacts: Contact[]) {
  return contacts
    .filter((contact) => !contact.followedUpAt)
    .reduce((total, contact) => total + contact.estimatedCareerValue, 0);
}

function calculateRelevance(role: string, context: string, scoring: ScoringContext) {
  const haystack = `${role} ${context}`.toLowerCase();
  const directRoleMatch = scoring.targetRoles.some((target) => target.trim() && haystack.includes(target.toLowerCase()));
  const careerWords = scoring.careerGoal
    .toLowerCase()
    .split(/\W+/)
    .filter((word) => word.length > 3);
  const careerHits = careerWords.filter((word) => haystack.includes(word)).length;
  return directRoleMatch ? 1.85 : Math.min(2, 1 + careerHits * 0.25);
}

function calculateRecencyBonus(createdAt: string) {
  const weeksOld = Math.max(0, (Date.now() - new Date(createdAt).getTime()) / (1000 * 60 * 60 * 24 * 7));
  return Math.max(0.25, Number((1 - weeksOld * 0.1).toFixed(2)));
}

function round(value: number) {
  return Number(value.toFixed(1));
}
