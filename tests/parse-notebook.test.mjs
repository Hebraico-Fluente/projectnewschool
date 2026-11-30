import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseNotebook } from '../scripts/lib/parse-notebook.mjs';
import { validateTemplate } from '../functions/_content.js';

const md = readFileSync(new URL('./fixtures/notebook-sample.md', import.meta.url), 'utf8');
const opts = { language: 'es', sourceTitle: 'Muestra', driveId: 'DRIVE123' };
const run = () => parseNotebook(md, opts);
const unit = (doc, id) => doc.units.find(u => u.id === id);
const section = (u, title) => u.sections.find(s => s.title.startsWith(title));

test('two units, intro kept, table of contents skipped', () => {
  const { doc, report } = run();
  assert.equal(report.units, 2);
  assert.equal(doc.units[0].title, 'Saludos');
  assert.ok(JSON.stringify(doc.intro).includes('כל שיעור עומד'));
  assert.ok(!JSON.stringify(doc).includes('UNIDAD'));
  assert.deepEqual(doc.source, { drive_id: 'DRIVE123', title: 'Muestra', imported_at: doc.source.imported_at });
});

test('unit header: skills, quizlet, date/participants writable', () => {
  const { doc } = run();
  const u1 = unit(doc, 'u01'), u2 = unit(doc, 'u02');
  assert.deepEqual(u1.skills, ['Hacer preguntas', 'Oraciones descriptivas']);
  assert.equal(u1.quizlet, 'https://quizlet.com/example/1');
  assert.deepEqual(u2.skills, ['posesivo', 'fechas y números']);
  const head = u1.sections[0];
  assert.equal(head.id, 'u01-s00');
  const w = head.blocks.find(b => b.type === 'writable');
  assert.deepEqual(w.slots.map(s => s.label), ['Fecha', 'Participantes']);
});

test('every section kind is classified', () => {
  const { report } = run();
  for (const k of ['intro_round', 'warmup', 'activity', 'grammar', 'vocabulary', 'homework', 'review', 'answers', 'other']) {
    assert.ok(report.sectionsByKind[k] > 0, k);
  }
});

test('answer placeholders become slots on the question', () => {
  const { doc } = run();
  const warm = section(unit(doc, 'u01'), 'Preguntas de calentamiento');
  const q1 = warm.blocks.find(b => b.type === 'prompt' && b.text.includes('¿Cómo te llamas?'));
  assert.deepEqual(q1.slots.map(s => s.id), ['s1', 's2', 's3']);
  assert.equal(q1.slots[0].label, 'Respuesta del estudiante 1');
  assert.equal(section(unit(doc, 'u01'), 'Actividad 2').blocks[0].slots[0].label, 'Escribe la pregunta');
});

test('a continuación heading merges into the section with its number', () => {
  const { doc } = run();
  const u1 = unit(doc, 'u01');
  assert.equal(u1.sections.filter(s => s.title.startsWith('Preguntas de calentamiento')).length, 1);
  assert.ok(JSON.stringify(section(u1, 'Preguntas de calentamiento')).includes('¿Qué haces?'));
});

test('callouts, teacher-only material, dialogue, example, list', () => {
  const { doc } = run();
  const act = section(unit(doc, 'u01'), 'Actividad 1');
  assert.equal(act.meta, 'PREGUNTAS · 20 MINUTOS · EN PAREJAS');
  const bank = act.blocks.find(b => b.type === 'callout' && b.label === 'BANCO DE PREGUNTAS');
  assert.deepEqual(bank.items, ['¿Cómo te llamas?', '¿Dónde vives?']);
  assert.equal(bank.audience, 'all');
  const prof = act.blocks.find(b => b.type === 'callout' && b.label === 'PARA EL PROFESOR');
  assert.equal(prof.audience, 'teacher');
  const dia = act.blocks.find(b => b.type === 'dialogue');
  assert.deepEqual(dia.lines, [{ who: 'Estudiante A', text: '¿Soy famoso?' }, { who: 'Estudiante B', text: 'Sí.' }]);
  assert.deepEqual(act.blocks.find(b => b.type === 'list').items.length, 2);
  const ronda = section(unit(doc, 'u01'), 'Ronda');
  assert.deepEqual(ronda.blocks.find(b => b.type === 'example').lines, ['Soy Ana. Me gustan los libros!']);
});

test('labels before a heading become that section\'s meta', () => {
  const { doc } = run();
  assert.equal(section(unit(doc, 'u01'), 'Actividad 2').meta, 'EJEMPLO DE DIÁLOGO');
  assert.equal(section(unit(doc, 'u01'), 'מילות שאלה').meta, 'המיומנות הראשונה שלמדנו · HACER PREGUNTAS');
});

test('vocabulary rows and group', () => {
  const { doc } = run();
  const v = section(unit(doc, 'u01'), 'Vocabulario').blocks.find(b => b.type === 'vocab_table');
  assert.equal(v.group, 'VERBOS');
  assert.deepEqual(v.rows, [{ term: 'vivir', he: 'לחיות' }, { term: 'trabajar', he: 'לעבוד' }]);
});

test('grammar table keeps its header; review starts at the חזרה line', () => {
  const { doc } = run();
  const t = section(unit(doc, 'u01'), 'מילות שאלה').blocks.find(b => b.type === 'table');
  assert.deepEqual(t.header, ['המילה', 'שימוש']);
  const rev = unit(doc, 'u01').sections.find(s => s.kind === 'review');
  assert.equal(rev.title, 'חזרה · יחידה 1');
});

test('answers section is teacher-only', () => {
  const { doc } = run();
  const ans = unit(doc, 'u01').sections.find(s => s.kind === 'answers');
  assert.ok(ans.blocks.length > 0 && ans.blocks.every(b => b.audience === 'teacher'));
});

test('markdown escapes are undone; lang is detected', () => {
  const { doc } = run();
  const p = section(unit(doc, 'u01'), 'Ronda').blocks[0];
  assert.equal(p.text, 'Soy [nombre]. Me gusta ____.');
  assert.equal(p.lang, 'es');
  const grammar = section(unit(doc, 'u01'), 'מילות שאלה');
  assert.equal(grammar.blocks[0].lang, 'he');
});

test('report: unclassified and suspects', () => {
  const { report } = run();
  assert.ok(report.unclassified.some(u => u.text.includes('Cosas sueltas')));
  assert.ok(report.suspects.some(s => /inglés/.test(s.note)));
  assert.ok(report.slots >= 8);
});

test('valid, and stable across runs', () => {
  const a = run(), b = run();
  assert.deepEqual(validateTemplate(a.doc).problems, []);
  delete a.doc.source.imported_at; delete b.doc.source.imported_at;
  assert.equal(JSON.stringify(a.doc), JSON.stringify(b.doc));
});

test('an example label with nothing after it leaves no empty block', () => {
  const { doc } = run();
  for (const u of doc.units) for (const s of u.sections) for (const b of s.blocks) {
    if (b.type === 'example') assert.ok(b.lines.length > 0, b.id);
  }
});
