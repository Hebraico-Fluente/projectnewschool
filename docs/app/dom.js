/* Tiny DOM helpers. Content is always set as text, never parsed as HTML:
   notebook content comes from documents, not from us. */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}
export const safeHref = (u) => /^https?:\/\//i.test(String(u || '')) ? u : null;
export const LANGS = new Set(['es', 'he', 'ar', 'it', 'fr', 'de', 'en']);
export function fmtDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${Number(d)}.${Number(m)}.${y}`;
}
export function alertBox(text) { return h('p', { class: 'alert', role: 'alert', text }); }
/* A row of details shown as separate items (spacing does the separating). */
export function metaLine(parts) {
  return h('p', { class: 'meta-line' }, parts.filter(Boolean).map(t => h('span', { dir: 'auto', text: t })));
}
