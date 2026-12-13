// The search document builder is shared with the Edge Function and the eval
// suite (it lives in supabase/functions/_shared and has no imports).
import {
  buildSearchDocument,
  contentHash,
  keywordQuery,
  SearchCaptureRow,
  SearchContactRow
} from '../../../supabase/functions/_shared/search-doc';

const contact: SearchContactRow = {
  id: 'c1',
  name: 'Priya Raman',
  role: 'Staff ML Engineer',
  company: 'Northwind Robotics',
  intent_tag: 'mentor',
  context_snippet: 'Builds robot arms for warehouses.',
  key_details: ['Offered to introduce you to her team', 'Hiring in spring']
};

function capture(day: string, summary: string): SearchCaptureRow {
  return {
    contact_id: 'c1',
    summary,
    key_points: [],
    action_items: [],
    transcript: `Transcript from ${day}`,
    captured_at: `${day}T10:00:00Z`
  };
}

describe('buildSearchDocument', () => {
  it('includes who they are and what was said, newest conversation first', () => {
    const doc = buildSearchDocument(contact, [capture('2026-11-01', 'First chat.'), capture('2026-12-01', 'Second chat.')]);
    expect(doc).toContain('Name: Priya Raman');
    expect(doc).toContain('Role: Staff ML Engineer at Northwind Robotics');
    expect(doc).toContain('Relationship: mentor (advice and guidance)');
    expect(doc).toContain('Details: Offered to introduce you to her team; Hiring in spring');
    expect(doc.indexOf('Second chat.')).toBeLessThan(doc.indexOf('First chat.'));
  });

  it('keeps at most five conversations and a bounded length', () => {
    const many = Array.from({ length: 8 }, (_, i) => ({
      ...capture(`2026-12-0${i + 1}`, `Chat ${i + 1}.`),
      transcript: 'x'.repeat(5000)
    }));
    const doc = buildSearchDocument(contact, many);
    expect(doc.match(/Conversation on/g)).toHaveLength(5);
    expect(doc).not.toContain('Chat 1.');
    expect(doc.length).toBeLessThanOrEqual(9000);
  });
});

describe('contentHash', () => {
  it('is stable for the same text and changes when it changes', () => {
    const doc = buildSearchDocument(contact, []);
    expect(contentHash(doc)).toBe(contentHash(buildSearchDocument(contact, [])));
    expect(contentHash(doc)).not.toBe(contentHash(buildSearchDocument({ ...contact, role: 'Director' }, [])));
  });
});

describe('keywordQuery', () => {
  it('drops the words every network question has', () => {
    expect(keywordQuery('Who works at Datadog?')).toBe('Datadog');
    expect(keywordQuery('Do I know anyone at a music streaming company?')).toBe('music streaming company');
    expect(keywordQuery('Who can critique my UI design work?')).toBe('critique UI design');
  });

  it('keeps names, emails and tech terms intact', () => {
    expect(keywordQuery('who knows C++ or C#?')).toBe('C++ or C#');
    expect(keywordQuery('who is priya.raman@northwind.com')).toBe('priya.raman@northwind.com');
  });
});
