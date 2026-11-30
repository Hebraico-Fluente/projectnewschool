import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizePandoc } from '../scripts/lib/docx-md.mjs';
import { parseNotebook } from '../scripts/lib/parse-notebook.mjs';

const sample = `# Unidad 01 · Saludos

**QUIZLET [<u>Saludos ↗</u>](https://quizlet.com/x/1)**

## 1.3 Actividad 1: Primera reunión

**PREGUNTAS · 20 MINUTOS · EN PAREJAS**

<table>
<colgroup><col style="width: 100%" /></colgroup>
<thead>
<tr>
<th><p><strong>BANCO DE PREGUNTAS</strong></p>
<p>· ¿Cómo te llamas?</p>
<p>· ¿Dónde vives? &amp; más</p></th>
</tr>
</thead>
<tbody>
</tbody>
</table>

<table>
<tbody>
<tr><td><p>Estudiante A</p></td><td><p>¿Soy famoso?</p></td></tr>
</tbody>
</table>

Texto con <span dir="rtl">עברית</span> y **negrita**.
`;

test('HTML tables become pipe tables and markup is stripped', () => {
  const md = normalizePandoc(sample);
  assert.ok(!/<[a-z]/i.test(md), md);
  assert.ok(!md.includes('**'));
  assert.ok(md.includes('| BANCO DE PREGUNTAS · ¿Cómo te llamas? · ¿Dónde vives? & más |'), md);
  assert.ok(md.includes('| Estudiante A | ¿Soy famoso? |'));
  assert.ok(md.includes('Texto con עברית y negrita.'));
});

test('the parser reads the normalised output like a Drive export', () => {
  const { doc } = parseNotebook(normalizePandoc(sample), { language: 'es' });
  const u = doc.units[0];
  assert.equal(u.quizlet, 'https://quizlet.com/x/1');
  const act = u.sections.find(s => s.kind === 'activity');
  assert.equal(act.meta, 'PREGUNTAS · 20 MINUTOS · EN PAREJAS');
  const bank = act.blocks.find(b => b.type === 'callout');
  assert.equal(bank.label, 'BANCO DE PREGUNTAS');
  assert.deepEqual(bank.items, ['¿Cómo te llamas?', '¿Dónde vives? & más']);
  assert.ok(act.blocks.some(b => b.type === 'dialogue'));
});

test('blockquote/italic examples, bold bullets and one-column header tables', () => {
  const md = normalizePandoc(`**EJEMPLO**

> *Mi negocio es una escuela de música.*

**·** Nombre de la empresa

<table>
<thead><tr><th><p>MARCO DE ORACIONES</p></th></tr></thead>
<tbody><tr><td><p>· Este es mi ___</p></td></tr></tbody>
</table>
`);
  assert.ok(md.includes('\nMi negocio es una escuela de música.\n'), md);
  assert.ok(md.includes('\n· Nombre de la empresa\n'), md);
  assert.ok(md.includes('|  |\n| :-: |\n| MARCO DE ORACIONES |\n| · Este es mi ___ |'), md);
});

test('pandoc pipe tables: markup stripped, header kept only when it is bold', () => {
  const md = normalizePandoc(`| vivir | <span dir="rtl">לחיות</span><span dir="ltr"></span> |
|-------|------|
| leer  | <span dir="rtl">לקרוא</span> |

| **LUGAR** | **ELEMENTOS** |
|---|---|
| 1\\. Cocina | horno |
`);
  assert.ok(md.includes('|  |  |\n| :-: | :-: |\n| vivir | לחיות |\n| leer | לקרוא |'), md);
  assert.ok(md.includes('| LUGAR | ELEMENTOS |\n| :-: | :-: |\n| 1\\. Cocina | horno |'), md);
});
