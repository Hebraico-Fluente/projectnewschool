import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  validateTemplate, ensureSectionNotes, findUnit, unitForStudent,
  slotVisibility, entriesForStudent, SECTION_KINDS, BLOCK_TYPES
} from '../functions/_content.js';

const load = () => JSON.parse(readFileSync(new URL('./fixtures/template-small.json', import.meta.url), 'utf8'));

test('the fixture is a valid template', () => {
  const r = validateTemplate(load());
  assert.deepEqual(r.problems, []);
  assert.equal(r.ok, true);
});

test('the fixture covers every section kind and block type', () => {
  const doc = load();
  const kinds = new Set(), types = new Set();
  for (const u of doc.units) for (const s of u.sections) { kinds.add(s.kind); for (const b of s.blocks) types.add(b.type); }
  for (const k of SECTION_KINDS) assert.ok(kinds.has(k), 'kind ' + k);
  for (const t of BLOCK_TYPES) assert.ok(types.has(t), 'type ' + t);
});

test('a duplicate block id is reported by id', () => {
  const doc = load();
  doc.units[1].sections[0].blocks[0].id = 'u01-s01-b01';
  const r = validateTemplate(doc);
  assert.equal(r.ok, false);
  assert.ok(r.problems.some(p => p.includes('u01-s01-b01')));
});

test('an unknown block type, a bad audience and a unit without a title are refused', () => {
  const doc = load();
  doc.units[0].sections[0].blocks[0].type = 'video_magic';
  doc.units[0].sections[0].blocks[1].audience = 'everyone';
  doc.units[1].title = '';
  const r = validateTemplate(doc);
  assert.equal(r.ok, false);
  assert.equal(r.problems.length, 3, r.problems.join(' | '));
});

test('ensureSectionNotes adds class + private slots once', () => {
  const once = ensureSectionNotes(load());
  const twice = ensureSectionNotes(JSON.parse(JSON.stringify(once)));
  assert.equal(JSON.stringify(once), JSON.stringify(twice));
  const notes = once.units[0].sections[2].blocks.find(b => b.id === 'u01-s03-notes');
  assert.deepEqual(notes.slots.map(s => [s.id, s.visibility]), [['class', 'class'], ['private', 'staff']]);
  assert.equal(validateTemplate(once).ok, true);
});

test('unitForStudent removes everything a student must not see', () => {
  const doc = ensureSectionNotes(load());
  const out = unitForStudent(findUnit(doc, 'u01'));
  const s = JSON.stringify(out);
  assert.ok(!s.includes('"audience":"teacher"'));
  assert.ok(!out.sections.some(x => x.kind === 'answers' || x.kind === 'teacher_note'));
  assert.ok(!s.includes('"visibility":"staff"'));
  assert.ok(!s.includes('drive.google.com'));
  assert.ok(s.includes('u01-s03-b02'), 'ordinary callout stays');
  assert.equal(findUnit(doc, 'u01').sections.length, 10, 'the source unit is not mutated');
});

test('slotVisibility', () => {
  const doc = ensureSectionNotes(load());
  assert.equal(slotVisibility(doc, 'u01-s02-b01', 's1'), 'class');
  assert.equal(slotVisibility(doc, 'u01-s03-notes', 'private'), 'staff');
  assert.equal(slotVisibility(doc, 'u01-s08-notes', 'class'), 'staff', 'answers section is staff-only');
  assert.equal(slotVisibility(doc, 'nope', 's1'), null);
  assert.equal(slotVisibility(doc, 'u01-s02-b01', 's9'), null);
});

test('entriesForStudent keeps only class-visible entries', () => {
  const doc = ensureSectionNotes(load());
  const entries = [
    { blockId: 'u01-s02-b01', slotId: 's1', value: 'Me llamo Dana' },
    { blockId: 'u01-s03-notes', slotId: 'private', value: 'Dana struggles' },
    { blockId: 'u01-s09-notes', slotId: 'class', value: 'teacher section' }
  ];
  assert.deepEqual(entriesForStudent(doc, entries).map(e => e.value), ['Me llamo Dana']);
});
