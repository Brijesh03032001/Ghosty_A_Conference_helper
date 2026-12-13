// Questions for the Ask Ghosty search eval, each with the contacts (by
// extraction case id) that are a right answer.
// keyword: the question shares a distinctive word with the right contact.
// paraphrase: it doesn't; only the meaning connects them.

export interface SearchQuestion {
  text: string;
  kind: 'keyword' | 'paraphrase';
  relevant: string[];
}

export const QUESTIONS: SearchQuestion[] = [
  { text: 'Who works at Datadog?', kind: 'keyword', relevant: ['datadog-spelled-email'] },
  { text: 'Who mentioned the SRE internship?', kind: 'keyword', relevant: ['datadog-spelled-email'] },
  { text: 'Who talked about a data marketplace?', kind: 'keyword', relevant: ['snowflake-partial-name'] },
  { text: 'Who is a recruiter at Meta?', kind: 'keyword', relevant: ['meta-numeric-date'] },
  { text: 'Who offered to do a mock interview?', kind: 'keyword', relevant: ['microsoft-mentor'] },
  { text: 'Who can refer me to Google?', kind: 'keyword', relevant: ['google-two-people'] },
  { text: 'Who gave me tips about the Apple interview loop?', kind: 'keyword', relevant: ['apple-new-grad'] },
  { text: 'Who is a product manager?', kind: 'keyword', relevant: ['snowflake-partial-name'] },
  { text: 'Which startup founder is looking for a founding engineer?', kind: 'keyword', relevant: ['loomwise-ceo'] },
  { text: 'Who said there is a fellowship I should apply to?', kind: 'keyword', relevant: ['mayo-deadline-vs-followup', 'code-for-america-nonprofit'] },
  { text: 'Who invests in developer tools?', kind: 'keyword', relevant: ['sequoia-investor'] },
  { text: 'Who is the VP of engineering I met?', kind: 'keyword', relevant: ['intercom-spelled-name'] },
  { text: 'Which journalist could cover my launch?', kind: 'paraphrase', relevant: ['techcrunch-amplifier'] },
  { text: 'Do I know anyone at a music streaming company?', kind: 'paraphrase', relevant: ['spotify-user-distractor'] },
  { text: 'Who could help me get into robot manipulation research?', kind: 'paraphrase', relevant: ['stanford-collaborator', 'amazon-no-name'] },
  { text: 'Who can critique my UI design work?', kind: 'paraphrase', relevant: ['figma-linkedin', 'code-for-america-nonprofit'] },
  { text: 'Who offered to look over my grad school essay?', kind: 'paraphrase', relevant: ['georgia-tech-professor'] },
  { text: 'Who is hiring in fintech?', kind: 'paraphrase', relevant: ['stripe-recruiter', 'block-role-not-hiring-news'] },
  { text: 'Anyone working on AI for hospitals or patients?', kind: 'paraphrase', relevant: ['mayo-deadline-vs-followup', 'loomwise-ceo'] },
  { text: 'Who knows about chips for running neural networks?', kind: 'paraphrase', relevant: ['nvidia-booth-hint'] },
  { text: 'Is there a venture capitalist in my network?', kind: 'paraphrase', relevant: ['sequoia-investor'] },
  { text: 'Who works in government or public-service tech?', kind: 'paraphrase', relevant: ['code-for-america-nonprofit'] },
  { text: 'Who lives in South America?', kind: 'paraphrase', relevant: ['mercadolibre-accents'] },
  { text: 'Who could connect me with a machine learning team?', kind: 'paraphrase', relevant: ['spotify-user-distractor'] },
  { text: 'Who works on cloud file storage?', kind: 'paraphrase', relevant: ['microsoft-mentor'] }
];
