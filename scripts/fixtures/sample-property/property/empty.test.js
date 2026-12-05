import {expect, test} from 'vitest';
import {Stock} from '../stock.js';

test('taking one from empty is rejected without side effects', () => {
  const stock = new Stock();
  expect(stock.take(1)).toBe(false);
  expect(stock.units).toBe(0);
});
