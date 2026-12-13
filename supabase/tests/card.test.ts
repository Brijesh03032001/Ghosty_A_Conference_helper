// The card reader's output cleaning: whatever the vision model returns, the
// app only ever gets well-formed fields.

import { assertEquals } from 'jsr:@std/assert@1';

import { cleanCardReading } from '../functions/_shared/card.ts';

Deno.test('keeps printed fields and tidies whitespace and case', () => {
  const reading = cleanCardReading({
    isCard: true,
    name: '  Priya   Raman ',
    title: 'Staff ML Engineer',
    company: 'Northwind Robotics',
    email: ' Priya.Raman@Northwind-Robotics.com ',
    phone: '+1 (480) 555-0142',
    url: 'linkedin.com/in/ priyaraman',
    note: '',
    uncertainFields: ['phone', 'bogus']
  });
  assertEquals(reading.isCard, true);
  assertEquals(reading.contact.name, 'Priya Raman');
  assertEquals(reading.contact.email, 'priya.raman@northwind-robotics.com');
  assertEquals(reading.contact.url, 'linkedin.com/in/priyaraman');
  assertEquals(reading.uncertainFields, ['phone']);
});

Deno.test('turns "null"/"unknown" placeholders into empty fields', () => {
  const reading = cleanCardReading({ name: 'Leo Park', title: 'null', company: 'N/A', email: 'none', phone: 'unknown' });
  assertEquals(reading.contact, { name: 'Leo Park', title: '', company: '', email: '', phone: '', url: '', note: '' });
});

Deno.test('moves an email that isn’t valid into the note instead of saving it', () => {
  const reading = cleanCardReading({ name: 'Leo Park', email: 'leo at park dot com' });
  assertEquals(reading.contact.email, '');
  assertEquals(reading.contact.note, 'Email as read: leoatparkdotcom');
});

Deno.test('rejects images that aren’t cards', () => {
  assertEquals(cleanCardReading({ isCard: false, name: '' }).isCard, false);
  // A "card" with nothing readable on it isn't usable either.
  assertEquals(cleanCardReading({ isCard: true }).isCard, false);
});
