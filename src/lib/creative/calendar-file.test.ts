import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bookingCalendar } from './calendar-file.ts';

const booking = {
  id: '00000000-0000-4000-8000-000000000001',
  reference: 'VTC-ABC123',
  packageName: 'VT Social',
  dayTitle: 'Streetwear, Day; One',
  dayStatus: 'open',
  sessionStartsAt: '2031-10-26T09:30:00.000Z',
  sessionEndsAt: '2031-10-26T10:15:00.000Z',
  location: 'Studio, Leeds',
  method: 'in_person' as const,
};

test('the session is written in UTC with escaped text and CRLF line ends', () => {
  const ics = bookingCalendar(booking, new Date('2031-10-01T00:00:00Z'));
  assert.match(ics, /DTSTART:20311026T093000Z\r\n/);
  assert.match(ics, /DTEND:20311026T101500Z\r\n/);
  assert.match(ics, /SUMMARY:VersaTalent Creative: Streetwear\\, Day\; One\r\n/);
  assert.match(ics, /LOCATION:Studio\\, Leeds\r\n/);
  assert.match(ics, /STATUS:TENTATIVE/);
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
});

test('a confirmed day is marked confirmed; long lines are folded', () => {
  const ics = bookingCalendar({ ...booking, dayStatus: 'confirmed', dayTitle: 'A'.repeat(120) });
  assert.match(ics, /STATUS:CONFIRMED/);
  for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line, 'utf8') <= 75, line);
});
