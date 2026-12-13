// Labeled conversations for the extraction eval. Every person and detail is
// made up.
//
// Like the app, the eval tells the model today's real local date, so the
// expected follow-up dates are rules ("the coming Friday", "the next 3/23")
// worked out from that date when the eval runs.
//
// Expected values:
// - name: exact (accents, case, punctuation and titles like "Dr." ignored),
//   or { includes, uncertain } for a partial or misheard name.
// - company: any alias matches (case, spacing and Inc/LLC ignored); null = must be empty.
// - role: every group must have one of its words present; `exclude` words must
//   not appear; null = must be empty; allowNull = empty is also accepted.
// - email: exact; null = must be empty.
// - followUpDate: any date the rule allows (null when the rule allows none).
// - intent / seniority: any listed value.

/** Accepted follow-up dates (YYYY-MM-DD or null) given today's date. */
export type DateRule = (today: string) => Array<string | null>;

function shift(today: string, days: number): string {
  const date = new Date(`${today}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function weekdayOf(today: string): number {
  return new Date(`${today}T00:00:00Z`).getUTCDay();
}

/** The first date on or after today with this month and day. */
function nextMonthDay(today: string, month: number, day: number): string {
  const year = Number(today.slice(0, 4));
  const candidate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return candidate >= today ? candidate : `${year + 1}${candidate.slice(4)}`;
}

export const on = {
  none: ((_today: string) => [null]) as DateRule,
  inDays: (days: number): DateRule => (today) => [shift(today, days)],
  /** "on Friday": the next Friday after today (or today, if it is Friday). */
  weekday: (day: number): DateRule => (today) => {
    const ahead = (day - weekdayOf(today) + 7) % 7;
    return ahead === 0 ? [today, shift(today, 7)] : [shift(today, ahead)];
  },
  /** "next Monday": the coming Monday or the one after it. */
  nextWeekday: (day: number): DateRule => (today) => {
    const ahead = (day - weekdayOf(today) + 7) % 7 || 7;
    return [shift(today, ahead), shift(today, ahead + 7)];
  },
  /** "on the 20th": the next 20th (today counts, and so does next month's then). */
  dayOfMonth: (day: number): DateRule => (today) => {
    const [year, month] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
    const thisMonth = `${today.slice(0, 8)}${String(day).padStart(2, '0')}`;
    const next = month === 12 ? `${year + 1}-01-${String(day).padStart(2, '0')}` : `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    return thisMonth > today ? [thisMonth] : thisMonth === today ? [today, next] : [next];
  },
  /** "3/23", "March 18th": the next such date. */
  monthDay: (month: number, day: number): DateRule => (today) => [nextMonthDay(today, month, day)],
  either: (...rules: DateRule[]): DateRule => (today) => rules.flatMap((rule) => rule(today))
};

export interface RoleSpec {
  groups: string[][];
  exclude?: string[];
  allowNull?: boolean;
}

export interface ExtractionCase {
  id: string;
  transcript: string;
  companyHint?: string;
  expected: {
    name: string | { includes: string; uncertain: true } | { empty: true };
    company: string[] | null;
    role: RoleSpec | null;
    email: string | null;
    followUpDate: DateRule;
    intent: string[];
    seniority: string[];
  };
}

export const CASES: ExtractionCase[] = [
  {
    id: 'stripe-recruiter',
    transcript:
      "Just talked to Sarah Kim at the Stripe booth. She's a senior technical recruiter on the payments infrastructure team. They're hiring new grad backend engineers, she said to email her on Friday at sarah.kim@stripe.com and mention the distributed systems project.",
    expected: {
      name: 'Sarah Kim',
      company: ['Stripe'],
      role: { groups: [['recruiter']] },
      email: 'sarah.kim@stripe.com',
      followUpDate: on.weekday(5),
      intent: ['recruiting'],
      seniority: ['senior']
    }
  },
  {
    id: 'microsoft-mentor',
    transcript:
      'Met Daniel Abebe, he’s an engineering manager at Microsoft on the Azure storage team. Super nice, offered to do a mock interview with me and give feedback on my resume. Said ping him on LinkedIn next Monday.',
    expected: {
      name: 'Daniel Abebe',
      company: ['Microsoft'],
      role: { groups: [['engineering manager']] },
      email: null,
      followUpDate: on.nextWeekday(1),
      intent: ['mentor'],
      seniority: ['mid', 'senior']
    }
  },
  {
    id: 'snowflake-partial-name',
    transcript:
      'uh okay so that was um Raj, I think his last name was like Venkat something, he does uh product at Snowflake, product manager, we talked about the data marketplace thing and he said they might have a summer PM intern role opening up so I should apply by March 31st',
    expected: {
      name: { includes: 'Raj', uncertain: true },
      company: ['Snowflake'],
      role: { groups: [['product manager']] },
      email: null,
      followUpDate: on.none,
      intent: ['recruiting'],
      seniority: ['mid', 'unknown']
    }
  },
  {
    id: 'stanford-collaborator',
    transcript:
      'Chatted with Elena Rossi, she’s a PhD student at Stanford working on robot grasping. We want to collaborate on a dataset for the ICRA workshop. Her email is erossi@stanford.edu. Follow up tomorrow to set up a call.',
    expected: {
      name: 'Elena Rossi',
      company: ['Stanford', 'Stanford University'],
      role: { groups: [['phd', 'doctoral']] },
      email: 'erossi@stanford.edu',
      followUpDate: on.inDays(1),
      intent: ['collaborator'],
      seniority: ['junior']
    }
  },
  {
    id: 'techcrunch-amplifier',
    transcript:
      'Met Marcus Lee, he writes for TechCrunch, covers developer tools. He said if we launch the open source version he’d be happy to take a look and maybe feature it. No rush, maybe reach out in two weeks.',
    expected: {
      name: 'Marcus Lee',
      company: ['TechCrunch'],
      role: { groups: [['writer', 'reporter', 'journalist', 'editor']], allowNull: true },
      email: null,
      followUpDate: on.inDays(14),
      intent: ['amplifier'],
      seniority: ['unknown', 'mid', 'senior']
    }
  },
  {
    id: 'asu-peer',
    transcript:
      'Talked with Aisha Mohammed, another ASU student, she’s doing a computer science masters too and also looking for internships. We swapped notes on which booths are worth visiting. Nothing specific to follow up on.',
    expected: {
      name: 'Aisha Mohammed',
      company: ['ASU', 'Arizona State University'],
      role: { groups: [['student', 'master']], allowNull: true },
      email: null,
      followUpDate: on.none,
      intent: ['peer'],
      seniority: ['junior', 'unknown']
    }
  },
  {
    id: 'datadog-spelled-email',
    transcript:
      'That was Tom Becker from Datadog, staff site reliability engineer. His email is tom dot becker at datadoghq dot com. He said to send him my resume and he’ll forward it to the hiring manager for the SRE internship.',
    expected: {
      name: 'Tom Becker',
      company: ['Datadog'],
      role: { groups: [['site reliability', 'sre']] },
      email: 'tom.becker@datadoghq.com',
      followUpDate: on.none,
      intent: ['recruiting'],
      seniority: ['senior']
    }
  },
  {
    id: 'nvidia-booth-hint',
    companyHint: 'Nvidia',
    transcript:
      'Spoke with Grace Liu, she’s a deep learning solutions architect. She explained the inference stack and said they have new grad roles opening in the fall. Check back with her on the 20th.',
    expected: {
      name: 'Grace Liu',
      company: ['Nvidia'],
      role: { groups: [['solutions architect']] },
      email: null,
      followUpDate: on.dayOfMonth(20),
      intent: ['recruiting'],
      seniority: ['mid', 'senior', 'unknown']
    }
  },
  {
    id: 'intercom-spelled-name',
    transcript:
      'Met a woman named Siobhan, she spelled it out, S-I-O-B-H-A-N, Siobhan Murphy, she’s the VP of engineering at Intercom. She said there are no open roles right now but she’s happy to chat about career growth. Email her on Thursday.',
    expected: {
      name: 'Siobhan Murphy',
      company: ['Intercom'],
      role: { groups: [['vp', 'vice president'], ['engineering']] },
      email: null,
      followUpDate: on.weekday(4),
      intent: ['mentor'],
      seniority: ['vp']
    }
  },
  {
    id: 'google-two-people',
    transcript:
      'At the Google booth I met Kevin Osei, a software engineer on YouTube’s recommendations team. His manager Lisa was there too but I mostly talked to Kevin. He said he’d refer me for the STEP internship if I send my resume by Thursday.',
    expected: {
      name: 'Kevin Osei',
      company: ['Google', 'YouTube'],
      role: { groups: [['software engineer']], exclude: ['manager'] },
      email: null,
      followUpDate: on.either(on.weekday(4), on.none),
      intent: ['recruiting'],
      seniority: ['mid', 'junior', 'unknown']
    }
  },
  {
    id: 'amazon-no-name',
    transcript:
      'Talked to someone from the Amazon Robotics booth, didn’t catch her name. She works on the fulfillment center automation team as a hardware engineer. Said to apply online and mention the booth.',
    expected: {
      name: { empty: true },
      company: ['Amazon Robotics', 'Amazon'],
      role: { groups: [['hardware engineer']] },
      email: null,
      followUpDate: on.none,
      intent: ['recruiting'],
      seniority: ['mid', 'unknown']
    }
  },
  {
    id: 'loomwise-ceo',
    transcript:
      'Met the CEO of a tiny startup called Loomwise, his name is Arjun Mehta. They’re building AI note taking for nurses. Seed stage, five people. He’s looking for a founding engineer and wants to grab coffee, text him at 480-555-0199 this Saturday.',
    expected: {
      name: 'Arjun Mehta',
      company: ['Loomwise'],
      role: { groups: [['ceo', 'chief executive', 'founder']] },
      email: null,
      followUpDate: on.weekday(6),
      intent: ['recruiting'],
      seniority: ['c-suite']
    }
  },
  {
    id: 'mayo-deadline-vs-followup',
    transcript:
      'Conversation with Dr. Hannah Weiss, Director of Clinical Data Science at Mayo Clinic. Discussed my healthcare ML research. She suggested I apply to their summer fellowship; the deadline is April 15. She asked me to send her my paper by March 18.',
    expected: {
      name: 'Hannah Weiss',
      company: ['Mayo Clinic'],
      role: { groups: [['director'], ['data science']] },
      email: null,
      followUpDate: on.monthDay(3, 18),
      intent: ['recruiting', 'mentor'],
      seniority: ['director']
    }
  },
  {
    id: 'mercadolibre-accents',
    transcript:
      'Met José Álvarez from Mercado Libre, he’s a senior backend engineer in Buenos Aires, here for the payments talk. He wants to collaborate on an open source fraud detection library. Email jose.alvarez@mercadolibre.com, he’s flying back Friday so reach out next Monday.',
    expected: {
      name: 'José Álvarez',
      company: ['Mercado Libre'],
      role: { groups: [['backend engineer', 'back-end engineer']] },
      email: 'jose.alvarez@mercadolibre.com',
      followUpDate: on.nextWeekday(1),
      intent: ['collaborator'],
      seniority: ['senior']
    }
  },
  {
    id: 'meta-numeric-date',
    transcript:
      'Recruiter from Meta, name is Chloe Dubois, university recruiting for infrastructure. She said the new grad production engineering applications open on 3/23 and I should email her that day at cdubois@meta.com.',
    expected: {
      name: 'Chloe Dubois',
      company: ['Meta'],
      role: { groups: [['recruit']] },
      email: 'cdubois@meta.com',
      followUpDate: on.monthDay(3, 23),
      intent: ['recruiting'],
      seniority: ['mid', 'unknown', 'junior']
    }
  },
  {
    id: 'sequoia-investor',
    transcript:
      'Met Priyanka Shah, partner at Sequoia, she invests in developer tools. Said if we have a demo of Ghosty in a couple months she’d like to see it. Follow up in May.',
    expected: {
      name: 'Priyanka Shah',
      company: ['Sequoia', 'Sequoia Capital'],
      role: { groups: [['partner']] },
      email: null,
      followUpDate: on.either(on.none, on.monthDay(5, 1)),
      intent: ['amplifier'],
      seniority: ['senior', 'director', 'vp', 'c-suite']
    }
  },
  {
    id: 'georgia-tech-professor',
    transcript:
      'Professor Alan Okonkwo from Georgia Tech, he teaches the computer vision course. He gave great advice about grad school applications and said he’d be happy to read my statement of purpose. Email aokonkwo@gatech.edu whenever it’s ready.',
    expected: {
      name: 'Alan Okonkwo',
      company: ['Georgia Tech', 'Georgia Institute of Technology'],
      role: { groups: [['professor']] },
      email: 'aokonkwo@gatech.edu',
      followUpDate: on.none,
      intent: ['mentor'],
      seniority: ['senior', 'director', 'unknown']
    }
  },
  {
    id: 'shopify-terse-note',
    transcript: 'Ben Carter, Shopify, frontend dev. Liked my React Native project. Follow up 3/17.',
    expected: {
      name: 'Ben Carter',
      company: ['Shopify'],
      role: { groups: [['frontend', 'front-end', 'front end']] },
      email: null,
      followUpDate: on.monthDay(3, 17),
      intent: ['peer', 'recruiting'],
      seniority: ['mid', 'unknown', 'junior']
    }
  },
  {
    id: 'spotify-user-distractor',
    transcript:
      'I told her about my internship at Intel last summer and my capstone. She is Olivia Grant, a data engineer at Spotify on the podcast analytics team. She mentioned Spotify is not hiring interns this cycle but she’d introduce me to someone on the ML team. Message her on March 18th.',
    expected: {
      name: 'Olivia Grant',
      company: ['Spotify'],
      role: { groups: [['data engineer']] },
      email: null,
      followUpDate: on.monthDay(3, 18),
      intent: ['amplifier', 'mentor'],
      seniority: ['mid', 'unknown']
    }
  },
  {
    id: 'block-role-not-hiring-news',
    transcript:
      'Met Wei Zhang, engineering manager for the payments team at Block, the Cash App side. They’re hiring two backend interns this summer and he’s the hiring manager. He said email him tomorrow, weizhang@block.xyz.',
    expected: {
      name: 'Wei Zhang',
      company: ['Block', 'Cash App'],
      role: { groups: [['engineering manager']], exclude: ['hiring', 'intern'] },
      email: 'weizhang@block.xyz',
      followUpDate: on.inDays(1),
      intent: ['recruiting'],
      seniority: ['mid', 'senior']
    }
  },
  {
    id: 'coffee-line-no-company',
    transcript:
      'Had a nice chat with a woman named Fatima about hiking trails in Sedona while waiting in the coffee line. She works in cybersecurity somewhere. Didn’t exchange contact info.',
    expected: {
      name: { includes: 'Fatima', uncertain: true },
      company: null,
      role: { groups: [['security']], allowNull: true },
      email: null,
      followUpDate: on.none,
      intent: ['peer'],
      seniority: ['unknown']
    }
  },
  {
    id: 'databricks-misheard',
    transcript:
      'Spoke to Nina Patel from data bricks, she’s a solutions engineer, said the company is growing fast and the new grad solutions engineering program takes applications through April. Get back to her Friday.',
    expected: {
      name: 'Nina Patel',
      company: ['Databricks'],
      role: { groups: [['solutions engineer']] },
      email: null,
      followUpDate: on.weekday(5),
      intent: ['recruiting'],
      seniority: ['mid', 'unknown']
    }
  },
  {
    id: 'figma-linkedin',
    transcript:
      'Met Carlos Mendez, he’s a senior UX researcher at Figma. He said to connect on LinkedIn, his profile is linkedin.com/in/carlosmendezux. He’ll give feedback on my portfolio, follow up on the 25th.',
    expected: {
      name: 'Carlos Mendez',
      company: ['Figma'],
      role: { groups: [['ux', 'user experience'], ['research']] },
      email: null,
      followUpDate: on.dayOfMonth(25),
      intent: ['mentor'],
      seniority: ['senior']
    }
  },
  {
    id: 'apple-new-grad',
    transcript:
      'Met Lily Chen, she just started as a new grad software engineer at Apple, on the Maps team. She did the same internship pipeline I’m in and gave me tips on the interview loop. No follow up needed really, maybe just connect.',
    expected: {
      name: 'Lily Chen',
      company: ['Apple'],
      role: { groups: [['software engineer']] },
      email: null,
      followUpDate: on.none,
      intent: ['mentor', 'peer'],
      seniority: ['junior']
    }
  },
  {
    id: 'code-for-america-nonprofit',
    transcript:
      'Met James Whitfield, program director at Code for America. They run a civic tech fellowship and he thinks my accessibility project fits well. He’ll be at the career fair again tomorrow, meet him at booth 42 at 2pm.',
    expected: {
      name: 'James Whitfield',
      company: ['Code for America'],
      role: { groups: [['director']] },
      email: null,
      followUpDate: on.inDays(1),
      intent: ['recruiting', 'collaborator'],
      seniority: ['director']
    }
  }
];

/** The fictional student the drafts and scores are tailored to. */
export const EVAL_PROFILE = {
  name: 'Sam Rivera',
  title: 'MS Computer Science student',
  school: 'Arizona State University',
  careerGoal: 'Land a software or ML engineering internship',
  targetRoles: ['Software Engineer', 'Machine Learning Engineer'],
  skills: ['TypeScript', 'React Native', 'Python', 'PyTorch'],
  resumeSummary: 'Built Ghosty, a conference networking app; ML research on clinical notes.'
};
