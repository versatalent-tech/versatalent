import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FetchRefused, calendarHint, isPublicAddress, normaliseCalendarUrl } from './safe-fetch.ts';

test('private, local and special addresses are not public', () => {
  for (const a of [
    '127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0',
    '224.0.0.1', '255.255.255.255', '::1', '::', 'fe80::1', 'fd00::1', 'fc00::1', '::ffff:127.0.0.1', '::ffff:7f00:1',
    '::ffff:a9fe:a9fe', '64:ff9b::a00:1', 'not-an-ip',
  ]) {
    assert.equal(isPublicAddress(a), false, a);
  }
  for (const a of ['8.8.8.8', '142.250.180.14', '172.32.0.1', '2a00:1450:4009:81f::200e', '::ffff:8.8.8.8']) {
    assert.equal(isPublicAddress(a), true, a);
  }
});

test('links: https or webcal only, no private hosts, ports or passwords', () => {
  assert.equal(normaliseCalendarUrl('webcal://p01-caldav.icloud.com/published/2/abc').toString(), 'https://p01-caldav.icloud.com/published/2/abc');
  assert.equal(normaliseCalendarUrl('  https://calendar.google.com/calendar/ical/x/private-y/basic.ics ').hostname, 'calendar.google.com');
  const refused = (url: string, code: string) =>
    assert.throws(() => normaliseCalendarUrl(url), (e: unknown) => e instanceof FetchRefused && e.code === code, url);
  refused('http://calendar.google.com/x.ics', 'NOT_HTTPS');
  refused('file:///etc/passwd', 'NOT_HTTPS');
  refused('ftp://example.com/x.ics', 'NOT_HTTPS');
  refused('not a link', 'BAD_URL');
  refused('https://user:pass@example.com/x.ics', 'BAD_URL');
  refused('https://example.com:8443/x.ics', 'BAD_URL');
  refused('https://127.0.0.1/x.ics', 'PRIVATE_ADDRESS');
  refused('https://[::1]/x.ics', 'PRIVATE_ADDRESS');
  refused('https://169.254.169.254/latest/meta-data', 'PRIVATE_ADDRESS');
  refused('https://localhost/x.ics', 'PRIVATE_ADDRESS');
  refused('https://printer.local/x.ics', 'PRIVATE_ADDRESS');
  // The tests' calendar origin only when set, and only that one
  refused('http://127.0.0.1:4014/cal/a.ics', 'NOT_HTTPS');
  process.env.EXTERNAL_CALENDAR_TEST_ORIGIN = 'http://127.0.0.1:4014';
  try {
    assert.equal(normaliseCalendarUrl('http://127.0.0.1:4014/cal/a.ics').port, '4014');
    refused('http://127.0.0.1:4015/cal/a.ics', 'NOT_HTTPS');
  } finally {
    delete process.env.EXTERNAL_CALENDAR_TEST_ORIGIN;
  }
});

test('only the host is shown back', () => {
  assert.equal(calendarHint('https://calendar.google.com/calendar/ical/me%40gmail.com/private-secret/basic.ics'), 'calendar.google.com');
  assert.equal(calendarHint('rubbish'), 'calendar');
});
