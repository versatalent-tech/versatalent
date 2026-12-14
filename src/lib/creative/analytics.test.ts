import { test } from 'node:test';
import assert from 'node:assert/strict';
import { average, canSeeReport, csvValue, daysBetween, deliveryPerformance, filtersFromQuery, rateBp, toCsv } from './analytics.ts';

test('rates and averages leave out what there is nothing to measure', () => {
  assert.equal(rateBp(1, 3), 3333);
  assert.equal(rateBp(0, 0), null);
  assert.equal(average(1000, 3), 333);
  assert.equal(average(10, 0), null);
});

test('days between London calendar dates, across the clock change', () => {
  assert.equal(daysBetween('2027-03-27', '2027-03-29'), 2);
  assert.equal(daysBetween('2026-12-31', '2027-01-01'), 1);
});

test('delivery performance against each package target', () => {
  const now = new Date('2027-02-20T12:00:00Z');
  const r = deliveryPerformance(
    [
      // Session late in the evening London time: still that day
      { reference: 'A', sessionStartsAt: new Date('2027-01-10T23:30:00Z'), deliveredAt: new Date('2027-01-20T10:00:00Z'), targetDays: 10 },
      { reference: 'B', sessionStartsAt: new Date('2027-01-10T10:00:00Z'), deliveredAt: new Date('2027-01-25T10:00:00Z'), targetDays: 10 },
      { reference: 'C', sessionStartsAt: new Date('2027-02-01T10:00:00Z'), deliveredAt: null, targetDays: 10 },
      { reference: 'D', sessionStartsAt: new Date('2027-02-15T10:00:00Z'), deliveredAt: null, targetDays: 10 },
      { reference: 'E', sessionStartsAt: new Date('2027-02-01T10:00:00Z'), deliveredAt: new Date('2027-02-03T10:00:00Z'), targetDays: null },
    ],
    now
  );
  assert.deepEqual(
    r.rows.map((x) => [x.reference, x.days, x.state]),
    [
      ['A', 10, 'on_time'],
      ['B', 15, 'late'],
      ['C', null, 'overdue'],
      ['D', null, 'waiting'],
      ['E', 2, 'no_target'],
    ]
  );
  assert.equal(r.delivered, 3);
  assert.equal(r.averageDays, 9);
  assert.equal(r.onTimeBp, 5000);
  assert.equal(r.late, 1);
  assert.equal(r.overdue, 1);
});

test('managers never get money reports', () => {
  assert.equal(canSeeReport('revenue_package', false), false);
  assert.equal(canSeeReport('day_margins', false), false);
  assert.equal(canSeeReport('occupancy', false), true);
  assert.equal(canSeeReport('revenue_package', true), true);
});

test('filters: dates required, ranges checked, blanks ignored', () => {
  assert.equal(filtersFromQuery(new URLSearchParams('from=2027-01-01')).success, false);
  assert.equal(filtersFromQuery(new URLSearchParams('from=2027-02-01&to=2027-01-01')).success, false);
  assert.equal(filtersFromQuery(new URLSearchParams('from=2020-01-01&to=2027-01-01')).success, false);
  const ok = filtersFromQuery(new URLSearchParams('from=2027-01-01&to=2027-03-31&customer_id=&method=remote'));
  assert.equal(ok.success, true);
  if (ok.success) assert.deepEqual(ok.data, { from: '2027-01-01', to: '2027-03-31', customer_id: null, package_id: null, talent_id: null, method: 'remote', status: 'all' });
});

test('CSV: pounds, percentages, and no spreadsheet formulas', () => {
  assert.equal(csvValue('pence', 12345), '123.45');
  assert.equal(csvValue('pence', -500), '-5.00');
  assert.equal(csvValue('bp', 3333), '33.3');
  assert.equal(csvValue('int', null), '');
  assert.equal(csvValue('text', '=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
  const csv = toCsv({
    columns: [
      { key: 'name', label: 'Package', kind: 'text' },
      { key: 'revenue', label: 'Revenue', kind: 'pence' },
    ],
    rows: [{ name: 'VT Collection', revenue: 19500 }],
    totals: { name: 'Total', revenue: 19500 },
  });
  assert.equal(csv, '"Package","Revenue (£)"\r\n"VT Collection",195.00\r\n"Total",195.00\r\n');
});
