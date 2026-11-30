/* Renders one unit of a notebook. Every block type of the content model
   (functions/_content.js) has a renderer here. When canWrite, answer slots
   become labelled textareas that report changes through onInput. */
import { h, safeHref, LANGS } from './dom.js';

export const KIND_LABEL = {
  intro_round: 'סבב פתיחה', warmup: 'שאלות חימום', activity: 'פעילות', grammar: 'דקדוק',
  vocabulary: 'אוצר מילים', homework: 'שיעורי בית', review: 'חזרה', answers: 'תשובות · למורה',
  teacher_note: 'למורה', other: ''
};
const STAFF_KINDS = new Set(['answers', 'teacher_note']);

const langAttr = (b, fallback) => (LANGS.has(b.lang) ? b.lang : (b.lang === 'mixed' ? null : fallback));
const T = (tag, text, lang) => h(tag, { dir: 'auto', lang: lang || null, text });

function renderSlots(b, ctx) {
  const out = [];
  for (const sl of b.slots || []) {
    const key = b.id + '|' + sl.id;
    const val = ctx.values.get(key) || '';
    const isPrivate = sl.visibility === 'staff';
    const wrap = h('div', { class: 'slot' + (isPrivate ? ' private' : '') });
    if (ctx.canWrite) {
      const id = 'f-' + b.id + '-' + sl.id;
      const ta = h('textarea', { id, 'data-slot': key, rows: 1, dir: 'auto', spellcheck: 'true' });
      ta.value = val;
      /* One ruled line that grows with what is written. */
      const fit = () => { ta.style.height = 'auto'; ta.style.height = Math.max(34, ta.scrollHeight) + 'px'; };
      requestAnimationFrame(fit);
      ta.addEventListener('input', () => { fit(); ctx.onInput && ctx.onInput(b.id, sl.id, ta.value); });
      ta.addEventListener('blur', () => ctx.onBlur && ctx.onBlur());
      wrap.append(h('label', { for: id, text: sl.label || 'תשובה' }), ta);
    } else {
      if (!val) continue;
      wrap.append(h('span', { class: 'slot-label', text: sl.label || '' }), h('p', { class: 'answer', dir: 'auto', text: val }));
    }
    out.push(wrap);
  }
  return out;
}

function renderBlock(b, ctx) {
  const lang = langAttr(b, ctx.lang);
  const el = h('div', { class: 'blk', 'data-block-id': b.id, 'data-type': b.type, 'data-audience': b.audience, lang });
  if (b.audience === 'teacher') el.append(h('span', { class: 'tag teacher', text: 'למורה בלבד' }));
  switch (b.type) {
    case 'heading': el.append(T('h3', b.text)); break;
    case 'paragraph': el.append(T('p', b.text)); break;
    case 'list': el.append(h('ul', {}, (b.items || []).map(i => T('li', i)))); break;
    case 'example':
      el.append(h('figure', { class: 'example' }, h('figcaption', { text: b.label || 'דוגמה' }), (b.lines || []).map(l => T('p', l))));
      break;
    case 'callout':
      el.append(h('aside', { class: 'callout' }, b.label ? h('strong', { dir: 'auto', text: b.label }) : null,
        h('ul', {}, (b.items || []).map(i => T('li', i)))));
      break;
    case 'dialogue':
      el.append(h('div', { class: 'dialogue' }, (b.lines || []).map(l => h('p', { dir: 'auto' }, h('b', { text: l.who + ': ' }), l.text))));
      break;
    case 'table': {
      const t = h('table', {},
        b.header ? h('thead', {}, h('tr', {}, b.header.map(c => h('th', { scope: 'col', dir: 'auto', text: c })))) : null,
        h('tbody', {}, (b.rows || []).map(r => h('tr', {}, r.map(c => h('td', { dir: 'auto', text: c }))))));
      el.append(h('div', { class: 'table-wrap' }, t));
      break;
    }
    case 'vocab_table': {
      const t = h('table', { class: 'vocab' },
        b.group ? h('caption', { dir: 'auto', text: b.group }) : null,
        h('thead', {}, h('tr', {}, h('th', { scope: 'col', text: 'מילה' }), h('th', { scope: 'col', text: 'תרגום' }))),
        h('tbody', {}, (b.rows || []).map(r => h('tr', {}, h('td', { lang: ctx.lang, dir: 'auto', text: r.term }), h('td', { lang: 'he', dir: 'auto', text: r.he })))));
      el.append(h('div', { class: 'table-wrap' }, t));
      break;
    }
    case 'prompt': if (b.text) el.append(T('p', b.text)); break;
    case 'writable': break;
    case 'image_missing': {
      const href = safeHref(b.src);
      el.append(h('p', { class: 'missing-image' }, 'כאן יש תמונה במחברת המקורית. ', href ? h('a', { href, target: '_blank', rel: 'noopener', text: 'פתיחת המקור' }) : null));
      break;
    }
    case 'link': {
      const href = safeHref(b.href);
      el.append(href ? h('p', {}, h('a', { href, target: '_blank', rel: 'noopener noreferrer', dir: 'auto', text: (b.text || href) + ' ↗' })) : T('p', b.text));
      break;
    }
    default: el.append(T('p', b.text || ''));
  }
  el.append(...renderSlots(b, ctx));
  return el;
}

export function renderSection(s, ctx) {
  const hid = 'h-' + s.id;
  const staff = STAFF_KINDS.has(s.kind);
  return h('section', { class: 'nb-section' + (staff ? ' staff' : ''), 'data-kind': s.kind, 'data-section-id': s.id, 'aria-labelledby': hid },
    h('h2', { id: hid }, h('span', { dir: 'auto', text: s.title }), KIND_LABEL[s.kind] ? h('span', { class: 'kind', text: KIND_LABEL[s.kind] }) : null),
    s.meta ? h('p', { class: 'smeta', dir: 'auto', text: s.meta }) : null,
    (s.blocks || []).map(b => renderBlock(b, ctx)));
}

export function renderNotebook(container, { unit, entries = [], canWrite = false, language = {}, onInput, onBlur }) {
  const values = new Map(entries.map(e => [e.blockId + '|' + e.slotId, e.value]));
  const ctx = { canWrite, values, lang: language.code || null, onInput, onBlur };
  const article = h('article', { class: 'notebook', dir: language.dir || 'ltr', lang: language.code || null, 'aria-labelledby': 'unit-title' },
    h('header', { class: 'unit-head' },
      h('h1', { id: 'unit-title', dir: 'auto' }, unit.title),
      unit.title_he ? h('p', { class: 'meta-line', lang: 'he', dir: 'rtl', text: unit.title_he }) : null,
      unit.skills && unit.skills.length ? h('ul', { class: 'skills', 'aria-label': 'מיומנויות' }, unit.skills.map(s => T('li', s))) : null),
    (unit.sections || []).map(s => renderSection(s, ctx)));
  container.replaceChildren(article);
  return { article, sections: unit.sections || [], ctx, destroy() { article.remove(); } };
}
