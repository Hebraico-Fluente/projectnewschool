/* The canonical shape of a notebook, and the rules that decide what a student
   may see of it. Pure functions with no Worker imports, so node --test can
   load this file directly (tests/content.test.mjs).

   A document is { intro: Block[], units: Unit[], source? }.
   Unit    { id, n, title, title_he?, skills?, quizlet?, sections: Section[] }
   Section { id, kind, title, meta?, blocks: Block[] }
   Block   { id, type, audience: 'all'|'teacher', lang, …type fields,
             slots?: [{ id, label, visibility? }] }

   The server — never the client — strips teacher material before a notebook
   reaches a student. */

export const SECTION_KINDS = [
  'intro_round', 'warmup', 'activity', 'grammar', 'vocabulary',
  'homework', 'review', 'answers', 'teacher_note', 'other'
];
export const BLOCK_TYPES = [
  'heading', 'paragraph', 'list', 'table', 'example', 'callout', 'dialogue',
  'vocab_table', 'prompt', 'writable', 'image_missing', 'link'
];
export const SLOT_VIS = ['class', 'staff'];
const AUDIENCES = ['all', 'teacher'];
const STAFF_SECTIONS = ['answers', 'teacher_note'];
export const MAX_DOC_BYTES = 2 * 1024 * 1024;

const clone = (x) => JSON.parse(JSON.stringify(x));

function* eachBlock(doc) {
  for (const b of doc.intro || []) yield { unit: null, section: null, block: b };
  for (const u of doc.units || []) {
    for (const s of u.sections || []) {
      for (const b of s.blocks || []) yield { unit: u, section: s, block: b };
    }
  }
}

export function validateTemplate(doc) {
  const problems = [];
  if (!doc || typeof doc !== 'object' || !Array.isArray(doc.units)) {
    return { ok: false, problems: ['המסמך חייב לכלול רשימת יחידות (units).'] };
  }
  if (JSON.stringify(doc).length > MAX_DOC_BYTES) problems.push('המסמך גדול מ־2MB.');
  const ids = new Set();
  const seen = (id, what) => {
    if (!id || typeof id !== 'string') { problems.push(what + ' ללא מזהה.'); return; }
    if (ids.has(id)) problems.push('מזהה כפול: ' + id);
    ids.add(id);
  };
  for (const u of doc.units) {
    seen(u.id, 'יחידה');
    if (!Number.isFinite(u.n) || !u.title) problems.push('יחידה ' + u.id + ' חסרה מספר או כותרת.');
    for (const s of u.sections || []) {
      seen(s.id, 'קטע');
      if (SECTION_KINDS.indexOf(s.kind) < 0) problems.push('סוג קטע לא מוכר ב־' + s.id + ': ' + s.kind);
    }
  }
  for (const { block: b } of eachBlock(doc)) {
    seen(b.id, 'בלוק');
    if (BLOCK_TYPES.indexOf(b.type) < 0) problems.push('סוג בלוק לא מוכר ב־' + b.id + ': ' + b.type);
    if (AUDIENCES.indexOf(b.audience) < 0) problems.push('קהל לא חוקי ב־' + b.id + ': ' + b.audience);
    if (b.slots) {
      const slotIds = new Set();
      for (const sl of b.slots) {
        if (!sl.id || slotIds.has(sl.id)) problems.push('שדה כפול או חסר ב־' + b.id);
        slotIds.add(sl.id);
        if (sl.visibility && SLOT_VIS.indexOf(sl.visibility) < 0) problems.push('נראות לא חוקית ב־' + b.id + '/' + sl.id);
      }
    }
  }
  return { ok: problems.length === 0, problems };
}

/* Every section gets one notes block: a "class" slot students who attended
   can read, and a "private" slot that stays with the staff. */
export function ensureSectionNotes(doc) {
  const out = clone(doc);
  for (const u of out.units) {
    for (const s of u.sections) {
      const id = s.id + '-notes';
      if (s.blocks.some(b => b.id === id)) continue;
      s.blocks.push({
        id, type: 'writable', audience: 'all', lang: 'he', notes: true,
        slots: [
          { id: 'class', label: 'הערות לכיתה', visibility: 'class' },
          { id: 'private', label: 'הערה פרטית למורה', visibility: 'staff' }
        ]
      });
    }
  }
  return out;
}

export function findUnit(doc, unitId) {
  return (doc && doc.units || []).find(u => u.id === unitId) || null;
}

function studentBlock(b) {
  const c = clone(b);
  if (c.slots) c.slots = c.slots.filter(sl => (sl.visibility || 'class') === 'class');
  if (c.type === 'image_missing') delete c.src;
  return c;
}

export function unitForStudent(unit) {
  const out = clone(unit);
  out.sections = out.sections
    .filter(s => STAFF_SECTIONS.indexOf(s.kind) < 0)
    .map(s => ({ ...s, blocks: s.blocks.filter(b => b.audience !== 'teacher').map(studentBlock) }));
  return out;
}

export function slotVisibility(doc, blockId, slotId) {
  for (const { section, block } of eachBlock(doc)) {
    if (block.id !== blockId) continue;
    const slot = (block.slots || []).find(s => s.id === slotId);
    if (!slot) return null;
    if (block.audience === 'teacher') return 'staff';
    if (section && STAFF_SECTIONS.indexOf(section.kind) > -1) return 'staff';
    return slot.visibility || 'class';
  }
  return null;
}

export function entriesForStudent(doc, entries) {
  return entries.filter(e => slotVisibility(doc, e.blockId, e.slotId) === 'class');
}
