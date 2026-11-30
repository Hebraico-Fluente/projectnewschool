/* #/homework/:id — practising a lesson's words. One item at a time, an
   answer is checked on the server, feedback explains it, and the round ends
   with a summary and the option to practise only the mistakes. */
import { api } from './api.js';
import { h, alertBox } from './dom.js';

const DIR = { 'he-target': 'תרגמו לשפה הנלמדת', 'target-he': 'תרגמו לעברית' };

export async function homeworkView(view, { id }) {
  const r = await api('/api/learn/sessions/' + encodeURIComponent(id) + '/homework');
  if (!r.ok) { view.replaceChildren(h('h1', { text: 'שיעורי בית' }), alertBox(r.body.error || 'לא ניתן לפתוח את שיעורי הבית.'), h('p', {}, h('a', { href: '#/', text: 'חזרה' }))); return; }
  const all = r.body.items;
  if (!all.length) { view.replaceChildren(h('h1', { text: 'שיעורי בית' }), h('p', { class: 'empty', text: 'בשיעור הזה אין עדיין תרגול אוצר מילים.' })); return; }
  const post = (body) => api('/api/learn/sessions/' + id + '/homework/answer', { method: 'POST', body });

  function round(items) {
    let i = 0;
    const results = new Map();
    const dots = h('ol', { class: 'hw-dots', 'aria-hidden': 'true' }, items.map(() => h('li')));
    const counter = h('p', { class: 'meta-line', 'aria-live': 'polite' });
    const stage = h('div');
    view.replaceChildren(
      h('p', { class: 'crumbs' }, h('a', { href: '#/', text: 'הלמידה שלי' })),
      h('h1', { text: 'שיעורי בית · ' + r.body.unitTitle }),
      dots, counter, stage);

    function mark(res) {
      results.set(items[i].id, res);
      dots.children[i].className = res === 'wrong' ? 'bad' : 'ok';
    }
    function feedback(res, text) {
      const box = h('div', { class: 'hw-feedback ' + res, role: 'status' },
        h('p', { class: 'hw-verdict', text: res === 'correct' ? 'נכון!' : res === 'almost' ? 'כמעט נכון' : 'לא בדיוק' }),
        text ? h('p', { dir: 'auto', text }) : null);
      const next = h('button', { type: 'button', class: 'btn', text: i + 1 < items.length ? 'הבא' : 'לסיכום' });
      next.addEventListener('click', () => { i++; i < items.length ? show() : summary(); });
      stage.append(box, h('div', { class: 'toolbar' }, next));
      next.focus();
    }
    function show() {
      const it = items[i];
      counter.textContent = 'שאלה ' + (i + 1) + ' מתוך ' + items.length;
      dots.children[i].classList.add('now');
      const prompt = h('p', { class: 'hw-prompt', dir: 'auto', text: it.prompt });
      const card = h('section', { class: 'hw-item', 'aria-label': 'שאלה ' + (i + 1) }, h('p', { class: 'hw-dir', text: it.kind === 'card' ? 'כרטיסייה: האם אתם יודעים מה זה?' : DIR[it.dir] }), prompt);
      stage.replaceChildren(card);
      if (it.kind === 'choice') {
        const opts = h('div', { class: 'hw-options' }, it.options.map(o => {
          const b = h('button', { type: 'button', dir: 'auto', text: o });
          b.addEventListener('click', async () => {
            opts.querySelectorAll('button').forEach(x => x.disabled = true);
            const a = await post({ itemId: it.id, answer: o });
            if (!a.ok) { stage.append(alertBox(a.body.error || 'לא נבדק.')); return; }
            b.classList.add(a.body.result === 'correct' ? 'ok' : 'bad');
            opts.querySelectorAll('button').forEach(x => { if (x.textContent === a.body.expected) x.classList.add('ok'); });
            mark(a.body.result); feedback(a.body.result, a.body.result === 'correct' ? '' : a.body.explain);
          });
          return b;
        }));
        card.append(opts);
        opts.querySelector('button').focus();
      } else if (it.kind === 'type') {
        const inp = h('input', { type: 'text', id: 'hw-in', dir: 'auto', autocomplete: 'off', spellcheck: 'false' });
        const form = h('form', { class: 'hw-type' }, h('label', { for: 'hw-in', text: 'התשובה שלך' }), inp, h('button', { type: 'submit', class: 'btn', text: 'בדיקה' }));
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          if (!inp.value.trim()) { inp.focus(); return; }
          form.querySelector('button').disabled = true; inp.readOnly = true;
          const a = await post({ itemId: it.id, answer: inp.value });
          if (!a.ok) { stage.append(alertBox(a.body.error || 'לא נבדק.')); return; }
          mark(a.body.result); feedback(a.body.result, a.body.result === 'correct' ? '' : a.body.explain);
        });
        card.append(form); inp.focus();
      } else {
        const flip = h('button', { type: 'button', class: 'btn secondary', text: 'הפיכת הכרטיס' });
        flip.addEventListener('click', async () => {
          const a = await post({ itemId: it.id, reveal: true });
          flip.replaceWith(h('p', { class: 'hw-back', dir: 'auto', text: a.body.expected || '' }),
            h('div', { class: 'toolbar' },
              h('button', { type: 'button', class: 'btn', text: 'ידעתי', onclick: async () => { await post({ itemId: it.id, self: 'knew' }); mark('correct'); feedback('correct', ''); } }),
              h('button', { type: 'button', class: 'btn secondary', text: 'עוד לא', onclick: async () => { await post({ itemId: it.id, self: 'not' }); mark('wrong'); feedback('wrong', 'נחזור על זה בתרגול הטעויות.'); } })));
        });
        card.append(flip); flip.focus();
      }
    }
    function summary() {
      const good = items.filter(x => results.get(x.id) !== 'wrong');
      const bad = items.filter(x => results.get(x.id) === 'wrong');
      view.replaceChildren(
        h('p', { class: 'crumbs' }, h('a', { href: '#/', text: 'הלמידה שלי' })),
        h('h1', { text: 'סיכום' }),
        h('p', { class: 'big-number', text: good.length + ' מתוך ' + items.length + ' נכונות' }),
        h('section', { class: 'card', 'aria-labelledby': 'hw-good' }, h('h2', { id: 'hw-good', text: 'מה הלך טוב' }),
          good.length ? h('ul', { class: 'hw-list' }, good.map(x => h('li', { dir: 'auto', text: x.prompt }))) : h('p', { class: 'empty', text: 'הפעם עוד לא — זה בדיוק בשביל זה יש תרגול.' })),
        h('section', { class: 'card', 'aria-labelledby': 'hw-bad' }, h('h2', { id: 'hw-bad', text: 'מה כדאי לתרגל לפני השיעור הבא' }),
          bad.length ? h('ul', { class: 'hw-list' }, bad.map(x => h('li', { dir: 'auto', text: x.prompt }))) : h('p', { class: 'empty', text: 'הכל נכון. כל הכבוד!' })),
        h('div', { class: 'toolbar' },
          bad.length ? h('button', { type: 'button', class: 'btn', text: 'תרגול הטעויות', onclick: () => round(bad) }) : null,
          h('button', { type: 'button', class: 'btn secondary', text: 'סבב נוסף על הכל', onclick: () => round(all) }),
          h('a', { href: '#/', text: 'חזרה ללמידה שלי' })));
    }
    show();
  }
  round(all);
}
