// Browser-free checks of the thought page's pure logic: prompts, changed-state and wording.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { promptsFor, hasWriting, newLayer, fromServer, layerChanged, markSaved, nameChanged, firstName, metaLine, deleteThoughtMessage } from '../public/js/thought-model.js';

test('depth prompts follow appendix B and repeat the last pair from depth 6', () => {
  assert.deepEqual(promptsFor(1), ['What’s the thought?', 'Write it plainly, the way it first shows up.']);
  assert.equal(promptsFor(3)[0], 'What’s underneath that?');
  assert.deepEqual(promptsFor(6), ['Go one layer deeper', 'What’s still unsaid?']);
  assert.deepEqual(promptsFor(12), promptsFor(6));
});

test('a draft counts as changed only once it has writing', () => {
  const draft = newLayer('avarice');
  assert.equal(layerChanged(draft), false);
  draft.symbol = 'lust';
  draft.isInsight = true;
  assert.equal(layerChanged(draft), false);
  draft.details = '  ';
  assert.equal(hasWriting(draft), false);
  draft.title = 'x';
  assert.equal(layerChanged(draft), true);
});

test('a saved layer is changed when any saved field differs', () => {
  const layer = fromServer({ id: 4, title: 'a', details: 'b', symbol: null, isInsight: false });
  assert.equal(layerChanged(layer), false);
  for (const [field, value] of [['title', 'z'], ['details', ''], ['symbol', 'envy'], ['isInsight', true]]) {
    const copy = { ...layer, [field]: value };
    assert.equal(layerChanged(copy), true, field);
  }
  layer.isInsight = true;
  markSaved(layer, { title: 'a', details: 'b', symbol: undefined, isInsight: true });
  assert.equal(layerChanged(layer), false);
});

test('the name is changed only when it is non-empty and differs', () => {
  assert.equal(nameChanged('  ', ''), false);
  assert.equal(nameChanged('Fear', ''), true);
  assert.equal(nameChanged(' Fear ', 'Fear'), false);
  assert.equal(nameChanged('', 'Fear'), false);
});

test('a new thought is named by the typed name, layer 1’s title, or Untitled thought', () => {
  assert.equal(firstName(' Mine ', [{ title: 'T' }]), 'Mine');
  assert.equal(firstName('', [{ title: ' T ' }]), 'T');
  assert.equal(firstName('', [{ title: '' }]), 'Untitled thought');
  assert.equal(firstName('', [{ title: 'x'.repeat(200) }]), 'x'.repeat(120)); // the server allows 120
  assert.equal(firstName('', [{ title: `${'x'.repeat(119)} y` }]), 'x'.repeat(119));
});

test('the meta line wording', () => {
  assert.equal(
    metaLine({ id: null, symbol: 'avarice' }),
    'A new seed on Avarice. Name it, write the first layer, then save with ◇ or the spiral.',
  );
  assert.equal(metaLine({ id: null, symbol: null }), 'A new seed. Name it, write the first layer, then save with ◇ or the spiral.');
  const saved = { id: 1, symbol: 'avarice', createdAt: '2026-11-22T10:00:00', savedLayers: 3 };
  assert.equal(metaLine(saved), '3 layers, started on Avarice. Started Nov 22.');
  assert.equal(metaLine({ ...saved, savedLayers: 1 }), '1 layer, started on Avarice. Started Nov 22.');
  assert.equal(metaLine({ ...saved, savedLayers: 0, symbol: null }), 'Just a seed so far. Started Nov 22.');
  assert.equal(metaLine({ ...saved, coreReached: true, nameUnsaved: true }), '3 layers, started on Avarice. Started Nov 22. Reached the core. Name not saved yet.');
});

test('the delete message counts saved layers', () => {
  assert.equal(deleteThoughtMessage('Fear', 3), '“Fear” and all 3 layers will be deleted. This can’t be undone.');
  assert.equal(deleteThoughtMessage('Fear', 1), '“Fear” and its layer will be deleted. This can’t be undone.');
  assert.equal(deleteThoughtMessage('Fear', 0), '“Fear” and its seed will be deleted. This can’t be undone.');
});
