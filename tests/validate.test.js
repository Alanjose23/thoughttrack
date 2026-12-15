import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as v from '../server/validate.js';

const fails = (fn, message) =>
  assert.throws(fn, (error) => error instanceof v.HttpError && error.status === 400 && error.message === message);

test('date accepts real days and rejects everything else with the readable message', () => {
  const message = 'day must be a date like 2026-11-17.';
  assert.equal(v.date('2026-11-17'), '2026-11-17');
  assert.equal(v.date('2028-02-29'), '2028-02-29');
  for (const bad of ['2026-13-45', '0000-00-00', '2026-02-31', '2027-02-29', 'abc', '2026-1-5', '', null, undefined, 20261117, ['2026-11-17']]) {
    fails(() => v.date(bad), message);
  }
  fails(() => v.date('nope', 'week'), 'week must be a date like 2026-11-17.');
});

test('integer accepts whole numbers and digit strings only', () => {
  const opts = { label: 'Minutes', min: 1, max: 1440 };
  const message = 'Minutes must be a whole number from 1 to 1440.';
  assert.equal(v.integer({ n: 30 }, 'n', opts), 30);
  assert.equal(v.integer({ n: '30' }, 'n', opts), 30);
  for (const bad of [true, false, ' ', [], [5], {}, 1.5, '1.5', 'abc', 0, 1441, NaN, Infinity]) {
    fails(() => v.integer({ n: bad }, 'n', opts), message);
  }
});

test('integer handles absent, null and empty values', () => {
  assert.equal(v.integer({}, 'n'), undefined);
  assert.equal(v.integer(undefined, 'n'), undefined);
  assert.equal(v.integer({ n: null }, 'n'), undefined);
  assert.equal(v.integer({ n: '' }, 'n'), undefined);
  assert.equal(v.integer({ n: null }, 'n', { nullable: true }), null);
  assert.equal(v.integer({ n: '' }, 'n', { nullable: true }), null);
  assert.equal(v.integer({}, 'n', { nullable: true }), undefined);
  fails(() => v.integer({}, 'n', { label: 'Pages', required: true }), 'Pages is required.');
  fails(() => v.integer({ n: null }, 'n', { label: 'Pages', required: true }), 'Pages is required.');
});

test('text, boolean, oneOf and symbol give their messages', () => {
  assert.equal(v.text({ a: ' hi ' }, 'a'), 'hi');
  assert.equal(v.text({ a: ' hi ' }, 'a', { trim: false }), ' hi ');
  assert.equal(v.text({}, 'a'), undefined);
  fails(() => v.text({}, 'a', { label: 'Task', required: true }), 'Task is required.');
  fails(() => v.text({ a: 1 }, 'a', { label: 'Task' }), 'Task must be text.');
  fails(() => v.text({ a: ' ' }, 'a', { label: 'Task', allowEmpty: false }), "Task can't be empty.");
  fails(() => v.text({ a: 'xxx' }, 'a', { label: 'Task', max: 2 }), 'Task must be 2 characters or fewer.');
  assert.equal(v.boolean({ a: false }, 'a'), false);
  fails(() => v.boolean({ a: 'yes' }, 'a', { label: 'done' }), 'done must be true or false.');
  assert.equal(v.oneOf({ a: 'x' }, 'a', ['x', 'y']), 'x');
  fails(() => v.oneOf({ a: 'z' }, 'a', ['x', 'y'], { label: 'Status' }), 'Status must be one of: x, y.');
  assert.equal(v.symbol({ symbol: null }), null);
  assert.equal(v.symbol({}), undefined);
  fails(() => v.symbol({ symbol: 'joy' }), 'Symbol must be one of: avarice, envy, wrath, sloth, gluttony, lust, pride.');
  assert.throws(() => v.found(undefined, 'Thought'), (e) => e.status === 404 && e.message === 'Thought not found.');
});
