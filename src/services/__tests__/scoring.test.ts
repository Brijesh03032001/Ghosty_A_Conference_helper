import { calculateConnectionValue, calculatePipelineValue, getSalaryBand, rankFollowUps } from '../scoring';
import { Contact } from '../../types';

const goal = { careerGoal: 'Become a product designer', targetRoles: [] as string[] };

describe('Connection Value Score', () => {
  it('adds up the five factors with their published weights', () => {
    const result = calculateConnectionValue(
      {
        company: 'Tiny Co',
        role: 'Junior Developer',
        estimatedSeniority: 'junior',
        companyTier: 'startup',
        intentTag: 'peer',
        contextSnippet: 'Chatted about hiking.'
      },
      goal
    );
    // 0.8×1.05 + 1.1×1.05 + 0.8×1.35 + 1×1.2 + 1 = 5.275
    expect(result.score).toBe(5.3);
    expect(result.valueBreakdown.map((factor) => [factor.label, factor.max])).toEqual([
      ['Role Seniority', 3],
      ['Company Tier', 2],
      ['Opportunity Type', 2],
      ['Career Relevance', 2],
      ['Recency Bonus', 1]
    ]);
  });

  it('stays between 1 and 10', () => {
    const top = calculateConnectionValue(
      {
        company: 'Google',
        role: 'VP of Engineering',
        estimatedSeniority: 'vp',
        companyTier: 'big_tech',
        intentTag: 'recruiting',
        contextSnippet: 'Offered a referral.'
      },
      { careerGoal: '', targetRoles: ['VP of Engineering'] }
    );
    expect(top.score).toBe(10);
  });

  it('ranks a recruiter above a peer, all else equal', () => {
    const base = {
      company: 'Stripe',
      role: 'Engineer',
      estimatedSeniority: 'mid' as const,
      companyTier: 'growth' as const,
      contextSnippet: ''
    };
    const recruiting = calculateConnectionValue({ ...base, intentTag: 'recruiting' }, goal);
    const peer = calculateConnectionValue({ ...base, intentTag: 'peer' }, goal);
    expect(recruiting.score).toBeGreaterThan(peer.score);
  });

  it('rewards a match with your target roles', () => {
    const fields = {
      company: 'Figma',
      role: 'Product Designer',
      estimatedSeniority: 'mid' as const,
      companyTier: 'growth' as const,
      intentTag: 'mentor' as const,
      contextSnippet: ''
    };
    const match = calculateConnectionValue(fields, { careerGoal: '', targetRoles: ['product designer'] });
    const noMatch = calculateConnectionValue(fields, { careerGoal: '', targetRoles: ['data scientist'] });
    expect(match.score).toBeGreaterThan(noMatch.score);
  });

  it('shrinks the recency bonus as the capture gets older', () => {
    const fiveWeeksAgo = new Date(Date.now() - 5 * 7 * 86_400_000).toISOString();
    const old = calculateConnectionValue(
      {
        company: 'Stripe',
        role: 'Engineer',
        estimatedSeniority: 'mid',
        companyTier: 'growth',
        intentTag: 'peer',
        contextSnippet: ''
      },
      goal,
      fiveWeeksAgo
    );
    expect(old.valueBreakdown.find((factor) => factor.label === 'Recency Bonus')?.value).toBe(0.5);
  });
});

describe('salary estimate', () => {
  it('matches the most specific title first', () => {
    expect(getSalaryBand('Engineering Manager', 'enterprise')).toMatchObject({ low: 150000, high: 260000 });
    expect(getSalaryBand('Senior Product Manager', 'big_tech')).toMatchObject({ low: 168000, high: 288000 });
    expect(getSalaryBand('Senior Site Reliability Engineer', 'enterprise')).toMatchObject({ low: 120000, high: 230000 });
  });

  it('adjusts for company size and labels itself an estimate', () => {
    const band = getSalaryBand('Software Engineer', 'startup');
    expect(band).toMatchObject({ low: 102000, high: 196000 });
    expect(band?.source).toMatch(/estimate/i);
  });

  it('falls back for unknown titles and returns nothing without a role', () => {
    expect(getSalaryBand('Barista', 'unknown')).toMatchObject({ low: 55000, high: 110000 });
    expect(getSalaryBand('  ', 'big_tech')).toBeNull();
  });
});

describe('follow-up queue', () => {
  const contact = (id: string, valueScore: number, urgency: Contact['urgency'], followedUpAt: string | null = null) =>
    ({ id, valueScore, urgency, followedUpAt, estimatedCareerValue: valueScore * 10000 }) as Contact;

  it('weighs urgency against score and leaves out contacts already followed up', () => {
    const ranked = rankFollowUps([
      contact('high-later', 8, 'later'),
      contact('lower-overdue', 6.5, 'overdue'),
      contact('done', 9.5, 'today', '2026-01-01T00:00:00Z')
    ]);
    expect(ranked.map((item) => item.id)).toEqual(['lower-overdue', 'high-later']);
  });

  it('sums the value still waiting on a follow-up', () => {
    expect(
      calculatePipelineValue([contact('a', 8, 'later'), contact('b', 5, 'soon'), contact('c', 9, 'today', '2026-01-01')])
    ).toBe(130000);
  });
});
