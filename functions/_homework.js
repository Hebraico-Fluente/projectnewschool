/* Homework built from a unit's vocabulary tables — the word and its
   translation exactly as the notebook prints them, so every answer is
   checked against the source and nothing is invented. Pure functions (no
   Worker imports) so node --test loads this file directly.

   Items are deterministic per session (seeded by its id): the same lesson
   gives every student the same homework, and an answer can always be
   checked by rebuilding the item on the server. */

const MAX_ITEMS = 10;

function seeded(seed) {
  let h = 2166136261;
  for (const ch of String(seed)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 100000) / 100000; };
}
function shuffle(arr, rnd) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

export function normalize(s) {
  return String(s || '').toLowerCase().replace(/[¿?¡!.,;:"“”'’()]/g, ' ').replace(/\s+/g, ' ').trim();
}
const stripMarks = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');

/* "amar / gustar" accepts either word as well as the whole line. */
function accepted(text) {
  const parts = String(text).split(/\s*\/\s*/).map(s => s.trim()).filter(Boolean);
  return [...new Set([text.trim(), ...(parts.length > 1 ? parts : [])])];
}

export function vocabPairs(unit) {
  const pairs = [];
  for (const s of unit.sections || []) {
    for (const b of s.blocks || []) {
      if (b.type !== 'vocab_table') continue;
      (b.rows || []).forEach((r, i) => {
        if (r.term && r.he && r.term.length <= 60 && r.he.length <= 60) pairs.push({ ref: b.id + ':' + i, term: r.term.trim(), he: r.he.trim() });
      });
    }
  }
  /* one entry per word */
  const seen = new Set();
  return pairs.filter(p => { const k = normalize(p.term); if (seen.has(k)) return false; seen.add(k); return true; });
}

export function buildHomework(unit, seed) {
  const pairs = vocabPairs(unit);
  if (pairs.length < 4) return [];
  const rnd = seeded(seed + ':' + unit.id);
  const chosen = shuffle(pairs, rnd).slice(0, MAX_ITEMS);
  return chosen.map((p, i) => {
    const kind = i % 3 === 2 ? 'type' : i % 3 === 1 ? 'choice' : (i === 0 ? 'card' : 'choice');
    /* alternate direction: target → Hebrew, Hebrew → target */
    const toTarget = i % 2 === 1 || kind === 'type';
    const prompt = toTarget ? p.he : p.term, answer = toTarget ? p.term : p.he;
    const item = { id: p.ref + ':' + kind + (toTarget ? ':t' : ':h'), kind, dir: toTarget ? 'he-target' : 'target-he', prompt, answer, accept: accepted(answer) };
    if (kind === 'choice') {
      const others = shuffle(pairs.filter(q => q !== p), rnd).slice(0, 3).map(q => toTarget ? q.term : q.he);
      item.options = shuffle([answer, ...others], rnd);
    }
    return item;
  });
}

export function publicItem(it) {
  const out = { id: it.id, kind: it.kind, dir: it.dir, prompt: it.prompt };
  if (it.options) out.options = it.options;
  return out;
}

/* result: correct | almost (right word, an accent or a letter's case off) | wrong */
export function checkAnswer(it, given) {
  const g = normalize(given);
  const ok = it.accept.map(normalize);
  if (ok.includes(g)) return { result: 'correct', expected: it.answer };
  if (it.kind === 'type' && ok.map(stripMarks).includes(stripMarks(g))) {
    return { result: 'almost', expected: it.answer, explain: 'כמעט! שימו לב לסימן המבטא או לטילדה: ' + it.answer };
  }
  return {
    result: 'wrong', expected: it.answer,
    explain: it.dir === 'he-target' ? '"' + it.prompt + '" בשפה הנלמדת: ' + it.answer : '"' + it.prompt + '" בעברית: ' + it.answer
  };
}
