export type IntentTag = 'recruiting' | 'mentor' | 'collaborator' | 'amplifier' | 'peer';

export type Seniority = 'junior' | 'mid' | 'senior' | 'director' | 'vp' | 'c-suite' | 'unknown';

export type CompanyTier = 'big_tech' | 'enterprise' | 'growth' | 'startup' | 'nonprofit_or_academic' | 'unknown';

export type DraftType = 'linkedin' | 'email' | 'coverLetter';

export type RewriteMode = 'shorter' | 'formal' | 'skill';

export type AccountRole = 'student' | 'recruiter';

export type ProfileTab = 'bio' | 'resume' | 'urls' | 'skills';

export type ConversationCaptureMode = 'text' | 'voice' | 'review';

export type CaptureSource = 'voice' | 'text' | 'qr' | 'card';

export type AppTab = 'profile' | 'events' | 'followup' | 'wand' | 'qr';

export interface ScoreFactor {
  label: string;
  detail: string;
  value: number;
  max: number;
}

export interface DraftMessages {
  linkedin: string;
  email: string;
  coverLetter: string;
}

export interface SalaryBand {
  source: string;
  low: number;
  high: number;
  role: string;
}

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  title: string;
  school: string;
  linkedin: string;
  bio: string;
  careerGoal: string;
  graduation: string;
  resumeSummary: string;
  accountRole: AccountRole;
  skills: string[];
  targetRoles: string[];
  links: Array<{ label: string; value: string }>;
  onboardedAt: string | null;
}

export interface Contact {
  id: string;
  eventId: string | null;
  name: string;
  company: string;
  role: string;
  email: string;
  linkedin: string;
  intentTag: IntentTag;
  seniority: Seniority;
  companyTier: CompanyTier;
  contextSnippet: string;
  keyDetails: string[];
  uncertainFields: string[];
  followUpDate: string | null;
  /** Score when the contact was scored, before aging. Stored in Postgres. */
  baseScore: number;
  valueBreakdown: ScoreFactor[];
  /** Career value estimate before aging. Stored in Postgres. */
  baseCareerValue: number;
  salaryBand: SalaryBand | null;
  createdAt: string;
  followedUpAt: string | null;
  // Derived on the device from the fields above and the contact's captures.
  initials: string;
  dueLabel: string;
  urgency: 'overdue' | 'today' | 'soon' | 'later';
  /** Live score after relationship aging (10% per week without action). */
  valueScore: number;
  /** Live career value after aging. */
  estimatedCareerValue: number;
  lastActionAt: string;
  agingWeeks: number;
}

/** The stored part of a contact; everything else is derived on the device. */
export type ContactInput = Omit<
  Contact,
  'initials' | 'dueLabel' | 'urgency' | 'valueScore' | 'estimatedCareerValue' | 'lastActionAt' | 'agingWeeks'
>;

export interface FollowUp {
  id: string;
  contactId: string;
  drafts: DraftMessages;
  status: 'draft' | 'sent' | 'skipped';
  sentChannel: DraftType | null;
  sentAt: string | null;
}

export interface Capture {
  id: string;
  eventId: string | null;
  contactId: string | null;
  company: string;
  source: CaptureSource;
  transcript: string;
  summary: string;
  keyPoints: string[];
  actionItems: string[];
  capturedAt: string;
}

export interface EventCompany {
  name: string;
  booth: string;
  hiringSignal: string;
  priority: 'High' | 'Medium' | 'Low';
  about: string;
  recruiters: string[];
  whyTarget: string;
  pitchHint: string;
  talkingPoints: string[];
}

export interface GhostyEvent {
  id: string;
  title: string;
  location: string;
  startsOn: string | null;
  timeLabel: string;
  homepageUrl: string;
  exhibitorUrl: string;
  notes: string;
  companies: EventCompany[];
  createdAt: string;
}

/** What the AI pulls out of a conversation transcript. */
export interface ExtractedContactCard {
  name: string;
  company: string | null;
  role: string | null;
  email: string | null;
  linkedin: string | null;
  followUpDate: string | null;
  intentTag: IntentTag;
  estimatedSeniority: Seniority;
  companyTier: CompanyTier;
  contextSnippet: string;
  keyDetails: string[];
  uncertainFields: string[];
}

export interface CaptureAnalysis {
  contact: ExtractedContactCard;
  summary: string;
  keyPoints: string[];
  actionItems: string[];
}

export interface NetworkSearchResult {
  contact: Contact;
  reason: string;
  suggestedAsk: string;
  /** Which part of the hybrid search found them (absent for offline keyword matches). */
  matchedBy?: 'keywords' | 'meaning' | 'both';
}
