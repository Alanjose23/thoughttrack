import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SYMBOLS, SYMBOL_IDS, symbolById } from '../shared/symbols.js';

test('the seven symbols come in the fixed order', () => {
  assert.deepEqual(SYMBOL_IDS, ['avarice', 'envy', 'wrath', 'sloth', 'gluttony', 'lust', 'pride']);
  assert.equal(symbolById('lust').animal, 'goat');
  assert.equal(symbolById('nope'), undefined);
});

test('every sprite is 16 x 16 and uses only its palette letters', () => {
  for (const symbol of SYMBOLS) {
    assert.equal(symbol.rows.length, 16, `${symbol.id} has 16 rows`);
    for (const row of symbol.rows) {
      assert.equal(row.length, 16, `${symbol.id} rows are 16 wide`);
      for (const letter of row) assert.ok(letter === '.' || letter in symbol.palette, `${symbol.id} uses unknown letter ${letter}`);
    }
    assert.match(symbol.tint, /^#[0-9a-f]{6}$/);
  }
});
