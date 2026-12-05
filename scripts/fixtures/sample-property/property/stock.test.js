import fc from 'fast-check';
import {expect, test} from 'vitest';
import {Stock} from '../stock.js';

test('adding then taking the same amount restores empty stock', () => {
  fc.assert(fc.property(fc.nat(1000), n => {
    const stock = new Stock();
    stock.add(n);
    expect(stock.take(n)).toBe(true);
    expect(stock.units).toBe(0);
  }), {numRuns: 40});
});
