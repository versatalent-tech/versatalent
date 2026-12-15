import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MoneyError,
  addVat,
  allocate,
  applyPercent,
  formatGBP,
  marginBasisPoints,
  parsePercent,
  parsePounds,
  splitDeposit,
  sumPence,
  vatFromGross,
} from './pence.ts';

test('pounds typed by people become exact pence', () => {
  assert.equal(parsePounds('299'), 29900);
  assert.equal(parsePounds('£1,050'), 105000);
  assert.equal(parsePounds('12.5'), 1250);
  assert.equal(parsePounds('0.10'), 10);
  assert.equal(parsePounds(' £ 20.00 '), 2000);
  // 0.1 + 0.2 style float errors can't happen: no floating point is used
  assert.equal(parsePounds('19.99') + parsePounds('0.01'), 2000);
});

test('amounts that are not whole pence are refused', () => {
  for (const bad of ['12.345', 'abc', '', '-5', '1,05', '£', '1e3']) {
    assert.throws(() => parsePounds(bad), MoneyError, bad);
  }
});

test('pence display as pounds', () => {
  assert.equal(formatGBP(105000), '£1,050.00');
  assert.equal(formatGBP(105000, { wholePounds: true }), '£1,050');
  assert.equal(formatGBP(1250, { wholePounds: true }), '£12.50');
  assert.equal(formatGBP(-500), '-£5.00');
  assert.equal(formatGBP(0), '£0.00');
});

test('percentages are exact basis points', () => {
  assert.equal(parsePercent('35'), 3500);
  assert.equal(parsePercent('12.5'), 1250);
  assert.equal(parsePercent('100'), 10000);
  assert.throws(() => parsePercent('100.01'), MoneyError);
  assert.throws(() => parsePercent('12.345'), MoneyError);
});

test('35% agency commission on £280 is exactly £98', () => {
  assert.equal(applyPercent(28000, 3500), 9800);
});

test('percentages round half a penny up', () => {
  assert.equal(applyPercent(1, 5000), 1); // 0.5p → 1p
  assert.equal(applyPercent(3, 5000), 2); // 1.5p → 2p
  assert.equal(applyPercent(-3, 5000), -2); // symmetrical for credits
  assert.equal(applyPercent(999, 3333), 333); // 332.97p → 333p
});

test('a 50% reservation payment and the balance always add up to the total', () => {
  assert.deepEqual(splitDeposit(69500, 5000), { deposit: 34750, balance: 34750 });
  assert.deepEqual(splitDeposit(29901, 5000), { deposit: 14951, balance: 14950 });
  assert.deepEqual(splitDeposit(105000, 0), { deposit: 0, balance: 105000 });
  assert.deepEqual(splitDeposit(105000, 10000), { deposit: 105000, balance: 0 });
});

test('allocating spreads an amount by weight without losing a penny', () => {
  const parts = allocate(1000, [1, 1, 1]);
  assert.deepEqual(parts, [334, 333, 333]);
  assert.equal(sumPence(parts), 1000);
  // 2146.45 + 2864.32 + 4989.23: the spare penny goes to the largest remainder (.45)
  assert.deepEqual(allocate(10000, [29900, 39900, 69500]), [2147, 2864, 4989]);
  assert.equal(sumPence(allocate(10000, [29900, 39900, 69500])), 10000);
  assert.deepEqual(allocate(500, [0, 0]), [250, 250]);
  assert.throws(() => allocate(100, []), MoneyError);
});

test('VAT at 20% added to a net price', () => {
  assert.deepEqual(addVat(29900, 2000), { net: 29900, vat: 5980, gross: 35880 });
});

test('VAT inside a VAT-inclusive price', () => {
  assert.deepEqual(vatFromGross(35880, 2000), { net: 29900, vat: 5980, gross: 35880 });
  // £299 including VAT: VAT is £49.83, net £249.17 — and they add back to £299
  const split = vatFromGross(29900, 2000);
  assert.equal(split.vat, 4983);
  assert.equal(split.net + split.vat, 29900);
});

test('no VAT means no change', () => {
  assert.deepEqual(vatFromGross(29900, 0), { net: 29900, vat: 0, gross: 29900 });
});

test('contribution margin in basis points', () => {
  assert.equal(marginBasisPoints(25000, 100000), 2500);
  assert.equal(marginBasisPoints(-1000, 100000), -100);
  assert.equal(marginBasisPoints(1, 3), 3333);
  assert.equal(marginBasisPoints(5000, 0), null);
});

test('non-integer pence are refused everywhere', () => {
  assert.throws(() => applyPercent(10.5, 1000), MoneyError);
  assert.throws(() => sumPence([1, 2.5]), MoneyError);
  assert.throws(() => splitDeposit(100, 10001), MoneyError);
});
