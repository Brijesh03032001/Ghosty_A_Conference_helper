import { buildMecard, buildShareText, describeQrContact, parseContactQr } from '../qr';
import { UserProfile } from '../../types';

const profile = {
  name: 'Martin Luther King, Jr.',
  email: 'mlk@example.com',
  linkedin: 'https://www.linkedin.com/in/mlk',
  links: [],
  title: 'Organizer',
  school: 'Morehouse College'
} as unknown as UserProfile;

describe('Ghosty QR (MECARD)', () => {
  it('reads back exactly what it writes, including commas, colons and semicolons', () => {
    const card = buildMecard(profile);
    expect(card.startsWith('MECARD:N:Martin Luther King\\, Jr.;')).toBe(true);
    expect(parseContactQr(card)).toEqual({
      name: 'Martin Luther King, Jr.',
      email: 'mlk@example.com',
      phone: '',
      url: 'https://www.linkedin.com/in/mlk',
      title: 'Organizer',
      company: 'Morehouse College',
      note: ''
    });
  });

  it('uses the first link when there is no LinkedIn', () => {
    const card = buildMecard({ ...profile, linkedin: '', links: [{ label: 'Site', value: 'https://a.dev' }] } as UserProfile);
    expect(parseContactQr(card)?.url).toBe('https://a.dev');
  });

  it('shares the same card as text', () => {
    expect(buildShareText(profile)).toBe(
      'Martin Luther King, Jr.\nOrganizer · Morehouse College\nmlk@example.com\nhttps://www.linkedin.com/in/mlk'
    );
  });
});

describe('reading other contact QR codes', () => {
  it('reads another app’s MECARD with "Last,First" names', () => {
    expect(parseContactQr('MECARD:N:Doe,Jane;TEL:+15551234567;EMAIL:jane@example.com;ORG:Acme;;')).toMatchObject({
      name: 'Jane Doe',
      phone: '+15551234567',
      email: 'jane@example.com',
      company: 'Acme'
    });
  });

  it('keeps escaped separators inside a value', () => {
    expect(parseContactQr('MECARD:N:Lee,Sam;NOTE:Writes C\\; and Rust;;')?.note).toBe('Writes C; and Rust');
  });

  it('reads a vCard', () => {
    const vcard = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'N:Rivera;Ana;;;',
      'FN:Ana Rivera',
      'ORG:Figma;Design',
      'TITLE:Product Designer',
      'EMAIL;TYPE=INTERNET:ana@figma.com',
      'URL:https://ana.design',
      'NOTE:Met at the ',
      ' booth',
      'END:VCARD'
    ].join('\r\n');
    expect(parseContactQr(vcard)).toEqual({
      name: 'Ana Rivera',
      email: 'ana@figma.com',
      phone: '',
      url: 'https://ana.design',
      title: 'Product Designer',
      company: 'Figma',
      note: 'Met at the booth'
    });
  });

  it('builds the name from N when a vCard has no FN', () => {
    expect(parseContactQr('BEGIN:VCARD\nN:Rivera;Ana;;;\nEND:VCARD')?.name).toBe('Ana Rivera');
  });

  it('reads mailto and LinkedIn links', () => {
    expect(parseContactQr('mailto:sam%40example.com?subject=Hi')?.email).toBe('sam@example.com');
    expect(parseContactQr('https://www.linkedin.com/in/sam-lee')?.url).toBe('https://www.linkedin.com/in/sam-lee');
  });

  it('ignores codes that are not contacts', () => {
    expect(parseContactQr('WIFI:S:Cafe;T:WPA;P:secret;;')).toBeNull();
    expect(parseContactQr('https://example.com')).toBeNull();
    expect(parseContactQr('MECARD:TEL:+1555;;')).toBeNull();
    expect(parseContactQr('   ')).toBeNull();
  });

  it('describes a scanned contact for the AI', () => {
    const contact = parseContactQr('MECARD:N:Doe,Jane;ORG:Acme;;');
    expect(contact && describeQrContact({ ...contact, title: 'Recruiter' }, 'Said to apply by Friday.')).toBe(
      'Exchanged contact details with Jane Doe, Recruiter, at Acme by scanning their QR code. Said to apply by Friday.'
    );
  });
});
