import fc from 'fast-check';
import {expect, test} from 'vitest';
import {Stock} from '../stock.js';

// Model stock as individual tokens; check refusals, not just enabled transitions.
const command = fc.record({add: fc.boolean(), n: fc.integer({min: 1, max: 8})}).map(({add, n}) => ({
  check: () => true,
  run(tokens, stock) {
    if (add) {
      stock.add(n);
      tokens.push(...Array(n));
    } else {
      const allowed = tokens.length >= n;
      expect(stock.take(n), 'withdrawal guard').toBe(allowed);
      if (allowed) tokens.splice(0, n);
    }
    expect(stock.units, 'stock invariant').toBe(tokens.length);
  },
  toString: () => `${add ? 'add' : 'take'}(${n})`
}));

test('generated action sequences preserve stock and the withdrawal guard', () => {
  fc.assert(fc.property(fc.commands([command], {maxCommands: 60}), cmds => {
    fc.modelRun(() => ({model: [], real: new Stock()}), cmds);
  }), {numRuns: 200, seed: 138});
});
