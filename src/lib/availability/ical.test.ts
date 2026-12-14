import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IcalError, parseIcal, resolveZone, zonedInstant } from './ical.ts';

const cal = (...events: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//test//EN', ...events, 'END:VCALENDAR'].join('\r\n');
const ev = (...lines: string[]) => ['BEGIN:VEVENT', ...lines, 'END:VEVENT'].join('\r\n');
const wide = { from: new Date('2026-01-01T00:00:00Z'), to: new Date('2028-01-01T00:00:00Z') };
const iso = (d: Date) => d.toISOString();
const starts = (r: ReturnType<typeof parseIcal>) => r.instances.map((i) => iso(i.start));

test('a timed event in a time zone, a UTC one and a floating one (London time)', () => {
  const r = parseIcal(
    cal(
      ev('UID:a', 'DTSTART;TZID=America/New_York:20270115T090000', 'DTEND;TZID=America/New_York:20270115T100000'),
      ev('UID:b', 'DTSTART:20270116T090000Z', 'DTEND:20270116T093000Z'),
      ev('UID:c', 'DTSTART:20270717T090000', 'DURATION:PT2H')
    ),
    wide
  );
  assert.deepEqual(
    r.instances.map((i) => [iso(i.start), iso(i.end), i.allDay]),
    [
      ['2027-01-15T14:00:00.000Z', '2027-01-15T15:00:00.000Z', false],
      ['2027-01-16T09:00:00.000Z', '2027-01-16T09:30:00.000Z', false],
      ['2027-07-17T08:00:00.000Z', '2027-07-17T10:00:00.000Z', false], // 09:00 BST
    ]
  );
});

test('all-day events run London midnight to midnight; no end means one day', () => {
  const r = parseIcal(cal(ev('UID:a', 'DTSTART;VALUE=DATE:20270710', 'DTEND;VALUE=DATE:20270712'), ev('UID:b', 'DTSTART;VALUE=DATE:20270101')), wide);
  assert.deepEqual(
    r.instances.map((i) => [iso(i.start), iso(i.end), i.allDay]),
    [
      ['2027-01-01T00:00:00.000Z', '2027-01-02T00:00:00.000Z', true],
      ['2027-07-09T23:00:00.000Z', '2027-07-11T23:00:00.000Z', true],
    ]
  );
});

test('folded lines, quoted parameters and nested alarms', () => {
  const text = cal(
    [
      'BEGIN:VEVENT',
      'UID:folded-',
      ' uid',
      'DTSTART;TZID="Europe/London":2027011',
      '\t5T100000',
      'DTEND;TZID="Europe/London":20270115T110000',
      'BEGIN:VALARM',
      'TRIGGER:-PT15M',
      'DTSTART:20990101T000000Z',
      'END:VALARM',
      'END:VEVENT',
    ].join('\r\n')
  );
  const r = parseIcal(text, wide);
  assert.equal(r.instances.length, 1);
  assert.equal(iso(r.instances[0].start), '2027-01-15T10:00:00.000Z');
  assert.equal(r.instances[0].key, 'folded-uid');
});

test('weekly at 09:00 London keeps 09:00 across the spring and autumn clock changes', () => {
  const r = parseIcal(cal(ev('UID:w', 'DTSTART;TZID=Europe/London:20270322T090000', 'DTEND;TZID=Europe/London:20270322T100000', 'RRULE:FREQ=WEEKLY;COUNT=3')), wide);
  // 28 March 2027: clocks go forward
  assert.deepEqual(starts(r), ['2027-03-22T09:00:00.000Z', '2027-03-29T08:00:00.000Z', '2027-04-05T08:00:00.000Z']);
  assert.ok(r.instances.every((i) => i.end.getTime() - i.start.getTime() === 3_600_000));
  const autumn = parseIcal(cal(ev('UID:a', 'DTSTART;TZID=Europe/London:20271025T090000', 'DURATION:PT1H', 'RRULE:FREQ=DAILY;COUNT=2;INTERVAL=7')), wide);
  // 31 October 2027: clocks go back
  assert.deepEqual(starts(autumn), ['2027-10-25T08:00:00.000Z', '2027-11-01T09:00:00.000Z']);
});

test('a time skipped by the clocks going forward moves forward', () => {
  assert.equal(iso(zonedInstant({ y: 2027, m: 3, d: 28, h: 1, mi: 30, s: 0 }, 'Europe/London')), '2027-03-28T01:30:00.000Z');
});

test('weekly on chosen days with an interval, until a date', () => {
  const r = parseIcal(
    cal(ev('UID:w', 'DTSTART:20270104T100000Z', 'DTEND:20270104T110000Z', 'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;UNTIL=20270120T235959Z')),
    wide
  );
  assert.deepEqual(starts(r), ['2027-01-04T10:00:00.000Z', '2027-01-06T10:00:00.000Z', '2027-01-18T10:00:00.000Z', '2027-01-20T10:00:00.000Z']);
});

test('monthly: last Friday, the 31st (skipping short months), and the last weekday by BYSETPOS', () => {
  const lastFri = parseIcal(cal(ev('UID:f', 'DTSTART:20270129T120000Z', 'DURATION:PT1H', 'RRULE:FREQ=MONTHLY;BYDAY=-1FR;COUNT=3')), wide);
  assert.deepEqual(starts(lastFri), ['2027-01-29T12:00:00.000Z', '2027-02-26T12:00:00.000Z', '2027-03-26T12:00:00.000Z']);
  const the31st = parseIcal(cal(ev('UID:d', 'DTSTART:20270131T120000Z', 'DURATION:PT1H', 'RRULE:FREQ=MONTHLY;COUNT=3')), wide);
  assert.deepEqual(starts(the31st), ['2027-01-31T12:00:00.000Z', '2027-03-31T12:00:00.000Z', '2027-05-31T12:00:00.000Z']);
  const lastWeekday = parseIcal(cal(ev('UID:l', 'DTSTART:20270129T120000Z', 'DURATION:PT1H', 'RRULE:FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1;COUNT=2')), wide);
  assert.deepEqual(starts(lastWeekday), ['2027-01-29T12:00:00.000Z', '2027-02-26T12:00:00.000Z']);
  const second = parseIcal(cal(ev('UID:s', 'DTSTART:20270101T120000Z', 'DURATION:PT1H', 'RRULE:FREQ=MONTHLY;BYMONTHDAY=15,-1;COUNT=3')), wide);
  assert.deepEqual(starts(second), ['2027-01-15T12:00:00.000Z', '2027-01-31T12:00:00.000Z', '2027-02-15T12:00:00.000Z']);
});

test('yearly: a birthday, 29 February only in leap years, and BYMONTH with BYDAY', () => {
  const r = parseIcal(cal(ev('UID:y', 'DTSTART;VALUE=DATE:20260710', 'RRULE:FREQ=YEARLY')), wide);
  assert.deepEqual(starts(r), ['2026-07-09T23:00:00.000Z', '2027-07-09T23:00:00.000Z']);
  const leap = parseIcal(cal(ev('UID:l', 'DTSTART;VALUE=DATE:20240229', 'RRULE:FREQ=YEARLY')), { from: new Date('2024-01-01Z'), to: new Date('2029-01-01Z') });
  assert.deepEqual(starts(leap), ['2024-02-29T00:00:00.000Z', '2028-02-29T00:00:00.000Z']);
  const mothers = parseIcal(cal(ev('UID:m', 'DTSTART:20270509T100000Z', 'DURATION:PT1H', 'RRULE:FREQ=YEARLY;BYMONTH=5;BYDAY=2SU;COUNT=2')), { from: wide.from, to: new Date('2029-01-01Z') });
  assert.deepEqual(starts(mothers), ['2027-05-09T10:00:00.000Z', '2028-05-14T10:00:00.000Z']);
});

test('EXDATE removes occurrences; a changed occurrence moves; a cancelled one goes', () => {
  const r = parseIcal(
    cal(
      ev(
        'UID:series',
        'DTSTART;TZID=Europe/London:20270104T090000',
        'DTEND;TZID=Europe/London:20270104T100000',
        'RRULE:FREQ=DAILY;COUNT=5',
        'EXDATE;TZID=Europe/London:20270105T090000,20270106T090000'
      ),
      ev('UID:series', 'RECURRENCE-ID;TZID=Europe/London:20270107T090000', 'DTSTART;TZID=Europe/London:20270107T150000', 'DTEND;TZID=Europe/London:20270107T160000'),
      ev('UID:series', 'RECURRENCE-ID;TZID=Europe/London:20270108T090000', 'DTSTART;TZID=Europe/London:20270108T090000', 'DTEND;TZID=Europe/London:20270108T100000', 'STATUS:CANCELLED')
    ),
    wide
  );
  assert.deepEqual(starts(r), ['2027-01-04T09:00:00.000Z', '2027-01-07T15:00:00.000Z']);
  // The moved occurrence keeps its original identity, so a re-read updates it in place
  assert.equal(r.instances[1].key, `series|${Date.parse('2027-01-07T09:00:00Z')}`);
});

test('cancelled and free events are left out; zero-length ones too', () => {
  const r = parseIcal(
    cal(
      ev('UID:1', 'DTSTART:20270104T090000Z', 'DTEND:20270104T100000Z', 'STATUS:CANCELLED'),
      ev('UID:2', 'DTSTART:20270104T090000Z', 'DTEND:20270104T100000Z', 'TRANSP:TRANSPARENT'),
      ev('UID:3', 'DTSTART:20270104T090000Z', 'DTEND:20270104T100000Z', 'X-MICROSOFT-CDO-BUSYSTATUS:FREE'),
      ev('UID:4', 'DTSTART:20270104T090000Z'),
      ev('UID:5', 'DTSTART:20270104T090000Z', 'DTEND:20270104T100000Z', 'TRANSP:OPAQUE')
    ),
    wide
  );
  assert.deepEqual(r.instances.map((i) => i.key.split('|')[0]), ['5']);
});

test('only the window is returned, endless series stop, and the limit is reported', () => {
  const window = { from: new Date('2027-01-10T00:00:00Z'), to: new Date('2027-01-13T00:00:00Z') };
  const r = parseIcal(cal(ev('UID:d', 'DTSTART:20200101T090000Z', 'DURATION:PT1H', 'RRULE:FREQ=DAILY')), window);
  assert.deepEqual(starts(r), ['2027-01-10T09:00:00.000Z', '2027-01-11T09:00:00.000Z', '2027-01-12T09:00:00.000Z']);
  const many = parseIcal(cal(ev('UID:m', 'DTSTART:20270101T000000Z', 'DURATION:PT1M', 'RRULE:FREQ=DAILY')), wide, { maxInstances: 10 });
  assert.equal(many.instances.length, 10);
  assert.equal(many.truncated, true);
});

test('Windows and prefixed time zone names; unknown ones fall back to London with a warning', () => {
  assert.equal(resolveZone('GMT Standard Time'), 'Europe/London');
  assert.equal(resolveZone('W. Europe Standard Time'), 'Europe/Berlin');
  assert.equal(resolveZone('/mozilla.org/20050126_1/Europe/Paris'), 'Europe/Paris');
  assert.equal(resolveZone('Nowhere/Special'), null);
  const r = parseIcal(cal(ev('UID:u', 'DTSTART;TZID=Mars Standard Time:20270115T090000', 'DURATION:PT1H')), wide);
  assert.equal(iso(r.instances[0].start), '2027-01-15T09:00:00.000Z');
  assert.match(r.warnings[0], /Unknown time zone/);
});

test('events with no UID get a stable key; anything not a calendar is refused', () => {
  const text = cal(ev('DTSTART:20270115T090000Z', 'DURATION:PT1H'));
  assert.equal(parseIcal(text, wide).instances[0].key, parseIcal(text, wide).instances[0].key);
  assert.throws(() => parseIcal('<html>Sign in</html>', wide), IcalError);
});

test('a moved one-off event keeps its key; occurrences of a series each have their own', () => {
  const at = (start: string) => parseIcal(cal(ev('UID:once', `DTSTART:${start}`, 'DURATION:PT1H')), wide).instances[0].key;
  assert.equal(at('20270115T090000Z'), at('20270116T150000Z'));
  const series = parseIcal(cal(ev('UID:s', 'DTSTART:20270115T090000Z', 'DURATION:PT1H', 'RRULE:FREQ=DAILY;COUNT=2')), wide);
  assert.notEqual(series.instances[0].key, series.instances[1].key);
});

test('details never come out: only times', () => {
  const r = parseIcal(cal(ev('UID:p', 'SUMMARY:Doctor appointment', 'LOCATION:Clinic', 'DTSTART:20270115T090000Z', 'DURATION:PT1H')), wide);
  assert.deepEqual(Object.keys(r.instances[0]).sort(), ['allDay', 'end', 'key', 'start']);
  assert.ok(!JSON.stringify(r).includes('Doctor'));
});
