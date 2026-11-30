/* pandoc's GitHub-flavoured Markdown from a .docx → the same shape as Drive's
   own Markdown export, which parse-notebook.mjs reads.

   Why: Drive's text export of a large notebook is cut off (~200K chars), so a
   full notebook has to come from the .docx. pandoc writes boxed and merged
   tables as raw HTML and keeps bold/underline/span markup; this flattens each
   HTML table into a pipe table (cell paragraphs joined with " · ") and strips
   the rest of the markup. Text is never reworded. */

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ', apos: "'" };
const decode = (s) => s.replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, e) => {
  if (ENT[e.toLowerCase()] !== undefined) return ENT[e.toLowerCase()];
  if (e[0] === '#') return String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
  return m;
});
const stripTags = (s) => s.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '');

function cellText(html) {
  const parts = html.split(/<\/p>|<\/li>|<br\s*\/?>/i).map(p => decode(stripTags(p)).replace(/\*\*/g, '').replace(/\s+/g, ' ').trim()).filter(Boolean);
  let out = '';
  for (const p of parts) {
    if (!out) { out = p; continue; }
    out += /^[·☐]/.test(p) ? ' ' + p : ' · ' + p;
  }
  return out.replace(/·\s*·/g, '·').replace(/\|/g, '/');
}

function tableToPipe(html) {
  const rows = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map(m =>
    [...m[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map(c => cellText(c[1])));
  if (!rows.length) return '';
  const width = Math.max(...rows.map(r => r.length));
  const pad = (r) => [...r, ...Array(width - r.length).fill('')];
  /* A one-column table is a box: its first row is the box's label, not a header. */
  const hasHead = /<thead/i.test(html) && rows.length > 1 && width > 1;
  const header = hasHead ? pad(rows[0]) : Array(width).fill('');
  const body = hasHead ? rows.slice(1) : rows;
  const line = (r) => '| ' + pad(r).join(' | ') + ' |';
  return [line(header), '|' + Array(width).fill(' :-: ').join('|') + '|', ...body.map(line)].join('\n');
}

/* Blockquoted italic examples ("> *Mi negocio…*"), bold bullets ("**·**")
   and emphasis markers become plain text. */
function plain(line) {
  return decode(stripTags(line))
    .replace(/^>\s?/, '')
    .replace(/\*\*/g, '')
    .replace(/(^|[\s(¿¡"“])\*(?=\S)([^*]*?\S)\*(?=$|[\s.,;:!?)"”])/g, '$1$2');
}

const splitPipe = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());
const isAlign = (line) => /^\|(\s*:?-+:?\s*\|)+\s*$/.test(line.trim());
const cleanCell = (c) => decode(stripTags(c)).replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();

/* pandoc always makes a pipe table's first row its header. A real header in
   the notebook is bold in every cell; anything else is a data row, so an
   empty header goes in front of it, as in Drive's export. */
function fixPipeTables(lines) {
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith('|') && i + 1 < lines.length && isAlign(lines[i + 1]) && (i === 0 || !lines[i - 1].startsWith('|'))) {
      const head = splitPipe(line);
      const bold = head.every(c => /^\*\*.+\*\*$/.test(c));
      const row = (cells) => '| ' + cells.map(cleanCell).join(' | ') + ' |';
      if (bold) out.push(row(head));
      else out.push('|' + head.map(() => '  ').join('|') + '|');
      out.push('|' + head.map(() => ' :-: ').join('|') + '|');
      if (!bold) out.push(row(head));
      i++;
      continue;
    }
    out.push(line.startsWith('|') && !isAlign(line) ? '| ' + splitPipe(line).map(cleanCell).join(' | ') + ' |' : line);
  }
  return out;
}

export function normalizePandoc(md) {
  const lines = md.split('\n');
  const fixed = fixPipeTables(lines).join('\n');
  return fixed
    .replace(/<table[\s\S]*?<\/table>/gi, (t) => '\n' + tableToPipe(t) + '\n')
    .split('\n')
    .map(line => line.startsWith('|') ? line : plain(line))
    .join('\n');
}
