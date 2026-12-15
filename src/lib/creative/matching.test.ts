import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addModels,
  buildSuggestions,
  candidateDates,
  contactable,
  fitOnDate,
  inviteMailto,
  pickModels,
  suggestTimes,
  toMatchRequest,
  weekdayOf,
  type MatchPackage,
  type MatchRequest,
} from './matching.ts';

const req = (over: Partial<MatchRequest> & { id: string }): MatchRequest => ({
  name: `Customer ${over.id}`,
  brand: null,
  email: `${over.id}@example.com`,
  status: 'new',
  marketingConsent: false,
  preferredDates: [],
  fromDate: null,
  toDate: null,
  weekdays: [],
  times: [],
  method: null,
  remoteOk: false,
  packageSlug: null,
  preferredModels: [],
  contentDeadline: null,
  ...over,
});

const launch: MatchPackage = { packageId: 'p1', slug: 'vt-launch', name: 'VT Launch', deliveryDays: 10, methods: ['in_person', 'remote'] };
const collection: MatchPackage = { packageId: 'p2', slug: 'vt-collection', name: 'VT Collection', deliveryDays: 21, methods: ['in_person'] };

test('weekdays of calendar dates', () => {
  assert.equal(weekdayOf('2027-03-06'), 'sat');
  assert.equal(weekdayOf('2027-03-08'), 'mon');
});

test('a named date fits best; a range and weekdays fit by pattern', () => {
  const r = req({ id: 'a', preferredDates: ['2027-03-06'], fromDate: '2027-03-01', toDate: '2027-03-31', weekdays: ['sat', 'sun'] });
  const named = fitOnDate(r, '2027-03-06');
  assert.equal(named.fits, true);
  assert.equal(named.score, 3);
  assert.deepEqual(named.reasons, ['Named this date']);

  const pattern = fitOnDate(r, '2027-03-13');
  assert.equal(pattern.fits, true);
  assert.equal(pattern.score, 3);
  assert.deepEqual(pattern.reasons, ['Inside their dates', 'Saturday suits them']);

  assert.equal(fitOnDate(r, '2027-03-10').reason, 'Not a weekday they chose');
  assert.equal(fitOnDate(r, '2027-04-03').reason, 'Outside their dates');
  // Only named dates: nothing else fits
  assert.equal(fitOnDate(req({ id: 'b', preferredDates: ['2027-03-06'] }), '2027-03-07').reason, 'Not one of their dates');
});

test('the content deadline uses the package delivery time', () => {
  const r = req({ id: 'a', fromDate: '2027-03-01', toDate: '2027-03-31', contentDeadline: '2027-03-20', packageSlug: 'vt-launch' });
  // 10 days to deliver: 10 March is ready on the 20th
  const ok = fitOnDate(r, '2027-03-10', { pkg: launch });
  assert.equal(ok.fits, true);
  assert.ok(ok.reasons.includes('Ready before their deadline'));
  assert.ok(ok.reasons.includes('Wants VT Launch'));
  assert.equal(ok.score, 2 + 1 + 1);
  assert.match(fitOnDate(r, '2027-03-11', { pkg: launch }).reason!, /too late/);
  // No package: 14 days assumed
  assert.equal(fitOnDate(req({ id: 'b', fromDate: '2027-03-01', contentDeadline: '2027-03-20' }), '2027-03-07').fits, false);
});

test('how they take part, against an existing day', () => {
  const inPerson = req({ id: 'a', preferredDates: ['2027-03-06'], method: 'in_person' });
  const flexible = req({ id: 'b', preferredDates: ['2027-03-06'], method: 'in_person', remoteOk: true });
  const remote = req({ id: 'c', preferredDates: ['2027-03-06'], method: 'remote' });
  const remoteDay = { date: '2027-03-06', methods: ['remote'], packageSlugs: ['vt-launch'] };
  assert.equal(fitOnDate(inPerson, '2027-03-06', { day: remoteDay }).reason, 'Wants to attend in person');
  const f = fitOnDate(flexible, '2027-03-06', { day: remoteDay });
  assert.equal(f.method, 'remote');
  assert.ok(f.reasons.includes('Remote would work for them'));
  assert.equal(fitOnDate(remote, '2027-03-06', { day: { ...remoteDay, methods: ['in_person'] } }).reason, 'Wants remote production');
  assert.equal(fitOnDate(req({ id: 'd', preferredDates: ['2027-03-06'], method: 'private' }), '2027-03-06').reason, 'Asked for a private production');
  // A package the day doesn't offer is noted, not a reason to leave them out
  const other = fitOnDate(req({ id: 'e', preferredDates: ['2027-03-06'], packageSlug: 'vt-collection' }), '2027-03-06', { day: remoteDay });
  assert.equal(other.fits, true);
  assert.ok(other.reasons.includes('Their package is not offered on this day'));
});

test('candidate dates inside the window', () => {
  const r = req({ id: 'a', preferredDates: ['2027-02-01', '2027-03-03'], fromDate: '2027-03-01', toDate: '2027-03-14', weekdays: ['sat'] });
  assert.deepEqual(candidateDates(r, '2027-02-15', '2027-06-30'), ['2027-03-03', '2027-03-06', '2027-03-13']);
  // Weekdays only: every one in the window
  assert.deepEqual(candidateDates(req({ id: 'b', weekdays: ['sun'] }), '2027-03-01', '2027-03-15'), ['2027-03-07', '2027-03-14']);
});

test('day hours from the times customers chose', () => {
  assert.deepEqual(suggestTimes([{ times: ['morning'] }, { times: ['morning', 'afternoon'] }]), { label: 'Mornings suit everyone', format: 'half_day', start: '09:00', end: '13:00' });
  assert.equal(suggestTimes([{ times: ['afternoon'] }, { times: [] }]).start, '13:00');
  assert.equal(suggestTimes([{ times: ['morning'] }, { times: ['afternoon'] }]).format, 'full_day');
  assert.equal(suggestTimes([{ times: ['any'] }]).label, 'Any time');
});

test('requests are grouped by shared dates, most requests first', () => {
  const requests = [
    req({ id: 'a', preferredDates: ['2027-03-06'], packageSlug: 'vt-launch', method: 'in_person', preferredModels: ['Filipe Silva'] }),
    req({ id: 'b', fromDate: '2027-03-01', toDate: '2027-03-10', weekdays: ['sat'], packageSlug: 'vt-launch', method: 'remote' }),
    req({ id: 'c', preferredDates: ['2027-03-20'], packageSlug: 'vt-collection' }),
    req({ id: 'd', preferredDates: ['2027-03-06'], method: 'private' }),
    // Too soon: inside the lead time
    req({ id: 'e', preferredDates: ['2027-02-03'] }),
  ];
  const list = buildSuggestions(requests, [launch, collection], {
    today: '2027-02-01',
    existingDays: [{ id: 'day1', title: 'Spring day', status: 'open', date: '2027-03-06' }],
  });
  assert.deepEqual(
    list.map((s) => [s.date, s.requests.map((r) => r.request.id)]),
    [
      ['2027-03-06', ['a', 'b']],
      ['2027-03-20', ['c']],
    ]
  );
  const top = list[0];
  assert.equal(top.package?.slug, 'vt-launch');
  assert.deepEqual(top.methods, ['in_person', 'remote']);
  assert.deepEqual(top.preferredModels, ['Filipe Silva']);
  assert.deepEqual(top.existingDays, [{ id: 'day1', title: 'Spring day', status: 'open' }]);
  assert.equal(buildSuggestions(requests, [launch, collection], { today: '2027-02-01', minRequests: 2 }).length, 1);
});

test('free models add to the score; busy preferred models are named', () => {
  const requests = [
    req({ id: 'a', preferredDates: ['2027-03-06'], preferredModels: ['Filipe Silva', 'Deejay WG'] }),
    req({ id: 'b', preferredDates: ['2027-03-07'] }),
    req({ id: 'c', preferredDates: ['2027-03-07'] }),
  ];
  const list = buildSuggestions(requests, [], { today: '2027-02-01' });
  assert.equal(list[0].date, '2027-03-07');
  const out = addModels(
    list,
    new Map([
      ['2027-03-06', [{ talentId: 't1', name: 'Filipe Silva' }, { talentId: 't3', name: 'Ana' }]],
      ['2027-03-07', [{ talentId: 't3', name: 'Ana' }]],
    ])
  );
  const six = out.find((s) => s.date === '2027-03-06')!;
  assert.deepEqual(six.freeModels.map((m) => [m.name, m.preferred]), [['Filipe Silva', true], ['Ana', false]]);
  assert.deepEqual(six.busyPreferred, ['Deejay WG']);
  assert.deepEqual(six.requests[0].reasons, ['Named this date', 'Filipe Silva free', 'Deejay WG not free']);
  assert.equal(six.score, 4);
  assert.deepEqual(pickModels(six, 1), ['t1']);
  assert.deepEqual(pickModels(six, 5), ['t1', 't3']);
});

test('who may be contacted about a date', () => {
  assert.equal(contactable({ status: 'new', marketingConsent: false }), true);
  assert.equal(contactable({ status: 'invited', marketingConsent: false }), true);
  assert.equal(contactable({ status: 'closed', marketingConsent: false }), false);
  assert.equal(contactable({ status: 'closed', marketingConsent: true }), true);
  assert.equal(contactable({ status: 'spam', marketingConsent: true }), false);
  assert.equal(contactable({ status: 'quoted', marketingConsent: true }), false);
});

test('the invitation email', () => {
  const url = inviteMailto({ email: 'ana+brand@example.com', name: 'Ana Lima', dayTitle: 'Spring day', date: '2027-03-06', bookingUrl: 'https://example.com/creative/book?day=1', packageName: 'VT Launch' });
  assert.ok(url.startsWith('mailto:ana%2Bbrand@example.com?subject='));
  const body = decodeURIComponent(url.split('&body=')[1]);
  assert.match(body, /^Hi Ana,/);
  assert.match(body, /Spring day, on Sat, 6 Mar 2027/);
  assert.match(body, /You asked about VT Launch/);
  assert.match(body, /https:\/\/example\.com\/creative\/book\?day=1/);
});

test('form details become a match request', () => {
  const r = toMatchRequest({
    id: 'x',
    name: 'N',
    brand: null,
    email: 'n@example.com',
    status: 'new',
    marketingConsent: true,
    details: { preferred_dates: ['2027-03-06'], weekdays: ['sat'], times: ['morning'], method: 'remote', remote_ok: true, package_slug: 'vt-launch', preferred_models: ['Ana'], content_deadline: '2027-04-01', from_date: '' },
  });
  assert.equal(r.fromDate, null);
  assert.equal(r.method, 'remote');
  assert.equal(r.remoteOk, true);
  assert.deepEqual(r.preferredModels, ['Ana']);
});
