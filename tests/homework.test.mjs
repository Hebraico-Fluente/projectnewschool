import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildHomework, publicItem, checkAnswer, normalize } from '../functions/_homework.js';

const doc = JSON.parse(readFileSync(new URL('./fixtures/template-small.json', import.meta.url), 'utf8'));
/* enrich the fixture's vocab so a unit has enough pairs */
doc.units[0].sections.find(s => s.kind === 'vocabulary').blocks[0].rows = [
  { term: 'vivir', he: 'לחיות' }, { term: 'trabajar', he: 'לעבוד' }, { term: 'leer', he: 'לקרוא' },
  { term: 'bailar', he: 'לרקוד' }, { term: 'cómo', he: 'איך' }, { term: 'amar / gustar', he: 'לאהוב / לחבב' }];
const unit = doc.units[0];

test('homework is built from the unit vocabulary, deterministically', () => {
  const a = buildHomework(unit, 'sess-1'), b = buildHomework(unit, 'sess-1');
  assert.deepEqual(a, b);
  assert.ok(a.length >= 6 && a.length <= 12, String(a.length));
  for (const it of a) assert.ok(['choice', 'type', 'card'].includes(it.kind));
  assert.ok(a.some(i => i.kind === 'choice') && a.some(i => i.kind === 'type'));
});

test('a unit without vocabulary has no homework', () => {
  assert.deepEqual(buildHomework(doc.units[1], 's'), []);
});

test('what reaches the student carries no answer', () => {
  for (const it of buildHomework(unit, 'sess-1')) {
    const p = publicItem(it);
    assert.ok(!('answer' in p) && !('accept' in p), JSON.stringify(p));
    if (it.kind === 'choice') { assert.equal(p.options.length, 4); assert.ok(p.options.includes(it.answer)); }
  }
});

test('checking: exact, accent slip, alternatives, wrong', () => {
  const t = { id: 'x', kind: 'type', dir: 'he-target', prompt: 'איך', answer: 'cómo', accept: ['cómo'] };
  assert.equal(checkAnswer(t, 'cómo').result, 'correct');
  assert.equal(checkAnswer(t, ' Cómo ').result, 'correct');
  const slip = checkAnswer(t, 'como');
  assert.equal(slip.result, 'almost'); assert.match(slip.explain, /מבטא/);
  const alt = { id: 'y', kind: 'type', prompt: 'לאהוב / לחבב', answer: 'amar / gustar', accept: ['amar / gustar', 'amar', 'gustar'] };
  assert.equal(checkAnswer(alt, 'gustar').result, 'correct');
  const w = checkAnswer(t, 'donde');
  assert.equal(w.result, 'wrong'); assert.equal(w.expected, 'cómo');
});

test('normalize keeps letters, drops case, spaces and punctuation', () => {
  assert.equal(normalize('  ¿Cómo  estás? '), 'cómo estás');
});
