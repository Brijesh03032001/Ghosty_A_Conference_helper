// Shared test data. Only imported by tests.

import { CaptureAnalysis, ContactInput, ExtractedContactCard } from '../types';

export function analysisFor(name: string, contact: Partial<ExtractedContactCard> = {}): CaptureAnalysis {
  return {
    contact: {
      name,
      company: 'Stripe',
      role: 'Software Engineer',
      email: null,
      linkedin: null,
      followUpDate: null,
      intentTag: 'recruiting',
      estimatedSeniority: 'mid',
      companyTier: 'growth',
      contextSnippet: 'Talked about payments infrastructure.',
      keyDetails: [],
      uncertainFields: [],
      ...contact
    },
    summary: 'You met them at the booth.',
    keyPoints: [],
    actionItems: []
  };
}

export function contactRecord(fields: Partial<ContactInput> = {}): ContactInput {
  return {
    id: 'contact-1',
    eventId: null,
    name: 'Maya Chen',
    company: 'Stripe',
    role: 'Engineering Manager',
    email: '',
    linkedin: '',
    intentTag: 'recruiting',
    seniority: 'senior',
    companyTier: 'growth',
    contextSnippet: '',
    keyDetails: [],
    uncertainFields: [],
    followUpDate: null,
    baseScore: 8,
    valueBreakdown: [],
    baseCareerValue: 150000,
    salaryBand: null,
    createdAt: new Date().toISOString(),
    followedUpAt: null,
    ...fields
  };
}
