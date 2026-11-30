/* Presentation mode: one section per screen, large type, for the classroom
   screen. Arrow keys or swipe move; teacher material is hidden unless the
   teacher chooses to show it. */
import { h } from './dom.js';
import { renderSection } from './notebook.js';

const STAFF_KINDS = new Set(['answers', 'teacher_note']);

export function present(nb, language) {
  const opener = document.activeElement;
  let i = 0, showStaff = false;
  const stage = h('div', { class: 'stage', dir: language.dir || 'ltr', lang: language.code || null });
  const counter = h('span', { 'aria-live': 'polite' });
  const toggle = h('input', { type: 'checkbox', id: 'present-staff' });
  const sections = () => nb.sections.filter(s => showStaff || !STAFF_KINDS.has(s.kind));
  function draw() {
    const list = sections();
    i = Math.max(0, Math.min(i, list.length - 1));
    const ctx = { ...nb.ctx, canWrite: false };
    const sec = renderSection(list[i], ctx);
    if (!showStaff) sec.querySelectorAll('[data-audience="teacher"]').forEach(el => el.remove());
    stage.replaceChildren(sec);
    counter.textContent = (i + 1) + ' / ' + list.length;
  }
  const close = () => { overlay.remove(); removeEventListener('keydown', onKey); opener && opener.focus && opener.focus(); };
  const next = () => { i++; draw(); }, prev = () => { i--; draw(); };
  const closeBtn = h('button', { type: 'button', class: 'btn secondary', text: 'סגירה', onclick: close });
  const overlay = h('div', { class: 'present', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'מצב הצגה' },
    stage,
    h('div', { class: 'controls' },
      h('button', { type: 'button', class: 'btn secondary', text: 'הקודם', onclick: prev }), counter,
      h('button', { type: 'button', class: 'btn secondary', text: 'הבא', onclick: next }),
      h('span', { class: 'toggle' }, toggle, h('label', { for: 'present-staff', text: 'הצגת הערות מורה' })),
      closeBtn));
  toggle.addEventListener('change', () => { showStaff = toggle.checked; draw(); });
  function onKey(e) {
    if (e.target && e.target.tagName === 'INPUT' && e.key !== 'Escape') return;
    /* The page is right-to-left: left is forward. */
    if (e.key === 'ArrowLeft' || e.key === 'PageDown' || e.key === ' ') { e.preventDefault(); next(); }
    else if (e.key === 'ArrowRight' || e.key === 'PageUp') { e.preventDefault(); prev(); }
    else if (e.key === 'Escape') close();
  }
  let x0 = null;
  overlay.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; }, { passive: true });
  overlay.addEventListener('touchend', e => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 50) (dx > 0 ? next : prev)(); x0 = null; });
  addEventListener('keydown', onKey);
  document.body.append(overlay);
  draw();
  closeBtn.focus();
}
