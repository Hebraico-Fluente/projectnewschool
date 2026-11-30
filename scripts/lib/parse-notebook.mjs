/* Drive notebook (Markdown export) → canonical template document.

   The digital notebooks share one layout across languages:
     # Unidad NN · Title           a unit
     ## N.M Heading                a section (Ronda, Preguntas, Actividad, …)
     single-cell tables            boxed callouts (BANCO DE PREGUNTAS, PARA EL PROFESOR…)
     "Respuesta del estudiante 1"  a space the teacher fills in during class
   This turns that into the block model of functions/_content.js. It never
   edits the source text: what looks wrong is reported as a suspect.

   Ids are positional (u01, u01-s03, u01-s03-b04) so re-importing the same
   source gives the same ids, and entries written against them survive. */

/* Section notes blocks are added when a cycle opens (ensureSectionNotes), not here. */

const HEB = /[֐-׿]/;
const LATIN_WORD = /[A-Za-zÀ-ÿ]{2,}/;
const UNIT_RE = /^# Unidad (\d+)\s*·\s*(.+)$/;
const H1_RE = /^# (.+)$/;
const SECTION_RE = /^## (?:(\d+\.\d+)\s+)?(.+)$/;
const NUMBERED_RE = /^(\d+)\.\s+(.+)$/;
const ETAPA_RE = /^Etapa \d+\b/;
const PLACEHOLDER_RE = /^(Respuesta( del estudiante \d+)?|Escribe la pregunta)$/;
const QUIZLET_RE = /^QUIZLET \[(.+?)\s*↗?\]\((\S+?)\)/;
const EXAMPLE_LABEL_RE = /^(POR )?EJEMPLOS?( DEL PROFESOR)?$/;
const REVIEW_RE = /^חזרה · /;
const CONTINUATION_RE = /\((continuación|המשך|ejemplo|hoja de trabajo|referencia)\)\s*$/i;
const TEACHER_LABEL_RE = /^PARA EL PROFESOR/;

export function unescapeMd(s) {
  return s
    .replace(/\\([\\!_\[\]*.#()+\-`{}|>~])/g, '$1')
    .replace(/_{3,}/g, '____')
    .replace(/\s+$/g, '')
    .replace(/^\s+/, '');
}

function langOf(text, language) {
  const heb = HEB.test(text), lat = LATIN_WORD.test(text);
  if (heb && lat) return 'mixed';
  if (heb) return 'he';
  return language;
}

/* An all-caps layout label ("EJEMPLO", "VERBOS", "PREGUNTAS · 20 MINUTOS")
   or a short Hebrew skill banner ("המיומנות הראשונה שלמדנו · HACER PREGUNTAS"). */
function isLabel(line) {
  if (line.length > 80) return false;
  if (/^המיומנות /.test(line)) return true;
  if (/[a-záéíóúñü]/.test(line)) return false;
  if (HEB.test(line)) return false;
  return (line.match(/[A-ZÁÉÍÓÚÑÜ]/g) || []).length >= 3;
}

function classify(title) {
  if (/^Respuestas/.test(title)) return 'answers';
  if (/^Ronda/i.test(title)) return 'intro_round';
  if (/^Preguntas de (calentamiento|preparación)/i.test(title)) return 'warmup';
  if (/^Actividad/i.test(title)) return 'activity';
  if (/^Vocabulario/i.test(title)) return 'vocabulary';
  if (/^(Tarea|Práctica adicional)/i.test(title)) return 'homework';
  if (HEB.test(title) && !LATIN_WORD.test(title.replace(/\b(ser|estar|gustar|el|en)\b/g, ''))) return 'grammar';
  if (HEB.test(title)) return 'grammar';
  return 'other';
}

function splitRow(line) {
  const cells = line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|');
  return cells.map(c => unescapeMd(c.trim()));
}
const isAlignRow = (line) => /^\|(\s*:?-+:?\s*\|)+\s*$/.test(line.trim());

/* "BANCO DE PREGUNTAS· a· b" → {label, items}. The label is the leading
   run of capitals; "CONSEJOUsamos…" splits before "Us". */
function splitCallout(text) {
  const m = /^((?:[A-ZÁÉÍÓÚÑÜ0-9]{2,}[ :]?)+?)(?=[A-ZÁÉÍÓÚÑÜ][a-záéíóúñü]|[·(¿¡"“]|$)/.exec(text);
  let label = '', rest = text;
  if (m && m[1].replace(/[^A-ZÁÉÍÓÚÑÜ]/g, '').length >= 4) { label = m[1].trim(); rest = text.slice(m[0].length); }
  const items = rest.split(/[·☐]/).map(s => s.trim()).filter(Boolean);
  return { label, items };
}

export function parseNotebook(markdown, { language, sourceTitle = '', driveId = '' }) {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const doc = { intro: [], units: [], source: { drive_id: driveId, title: sourceTitle, imported_at: Date.now() } };
  const report = { units: 0, sectionsByKind: {}, slots: 0, unclassified: [], suspects: [], images: 'not in export' };

  let mode = 'preamble';          // preamble | toc | intro | unit
  let unit = null, section = null;
  let pendingLabels = [];         // labels waiting to see what follows them
  let example = null;             // an open example block collecting lines
  let table = null;               // rows of the table being read
  let introCount = 0;

  const blockList = () => (mode === 'intro' ? doc.intro : section.blocks);
  const nextId = () => {
    if (mode === 'intro') return 'intro-b' + String(++introCount).padStart(2, '0');
    section._b = (section._b || 0) + 1;
    return section.id + '-b' + String(section._b).padStart(2, '0');
  };
  const audience = () => (section && section.kind === 'answers' ? 'teacher' : 'all');
  const push = (block) => {
    const b = { id: nextId(), ...block };
    if (!b.audience) b.audience = audience();
    blockList().push(b);
    return b;
  };
  const textBlock = (type, text, extra = {}) => push({ type, lang: langOf(text, language), text, ...extra });

  const flushLabels = (asMeta) => {
    if (!pendingLabels.length) return;
    if (asMeta && section) {
      section.meta = pendingLabels.join(' · ');
    } else {
      for (const l of pendingLabels) textBlock('heading', l);
    }
    pendingLabels = [];
  };
  const closeExample = () => { example = null; };

  const newSection = (num, title, kind) => {
    const n = String(unit.sections.length).padStart(2, '0');
    section = { id: unit.id + '-s' + n, kind, title, num, blocks: [] };
    unit.sections.push(section);
    return section;
  };

  const flushTable = () => {
    if (!table) return;
    const rows = table.filter(r => !isAlignRow(r)).map(splitRow);
    table = null;
    if (!rows.length) return;
    const header = rows[0].every(c => !c) ? null : rows[0];
    const body = header ? rows.slice(1) : rows.slice(1);
    const width = rows[0].length;
    if (width === 1) {
      const text = body.map(r => r[0]).filter(Boolean).join(' · ') || (header ? header[0] : '');
      const { label, items } = splitCallout(text);
      push({ type: 'callout', lang: langOf(text, language), label, items, audience: TEACHER_LABEL_RE.test(label) || TEACHER_LABEL_RE.test(text) ? 'teacher' : audience() });
      return;
    }
    if (body.length && body.every(r => /^(Estudiante|Profesor)/.test(r[0]))) {
      push({ type: 'dialogue', lang: language, lines: body.map(r => ({ who: r[0], text: r.slice(1).filter(Boolean).join(' ') })) });
      return;
    }
    if (mode === 'unit' && section.kind === 'vocabulary' && width === 2 && !header) {
      const prev = section.blocks[section.blocks.length - 1];
      const group = prev && prev.type === 'heading' ? prev.text : '';
      if (group) section.blocks.pop(), section._b--;
      push({ type: 'vocab_table', lang: 'mixed', group, rows: body.filter(r => r[0] || r[1]).map(r => ({ term: r[0], he: r[1] })) });
      return;
    }
    const all = [header || [], ...body].flat().join(' ');
    push({ type: 'table', lang: langOf(all, language), header, rows: body });
  };

  const addPlaceholder = (label) => {
    let last = blockList()[blockList().length - 1];
    if (!last || last.type !== 'prompt') last = push({ type: 'prompt', lang: language, text: '', slots: [] });
    last.slots.push({ id: 's' + (last.slots.length + 1), label });
  };

  const finishSection = () => {
    if (!section) return;
    /* An EJEMPLO label printed at the bottom of a page, with its lines on
       the next page under another heading, would otherwise stay empty. */
    section.blocks = section.blocks.filter(b => b.type !== 'example' || b.lines.length);
    for (const b of section.blocks) {
      if (b.type === 'prompt' && !b.slots.length) { b.type = 'paragraph'; delete b.slots; }
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const line = raw.trim();

    if ((mode === 'toc' || mode === 'preamble') && !line.startsWith('# ')) continue;
    if (line.startsWith('|')) { closeExample(); if (!table) { flushLabels(false); table = []; } table.push(line); continue; }
    if (table) flushTable();
    if (!line) continue;

    let m;
    if ((m = UNIT_RE.exec(line))) {
      finishSection(); pendingLabels = []; closeExample();
      mode = 'unit';
      unit = { id: 'u' + m[1].padStart(2, '0'), n: Number(m[1]), title: unescapeMd(m[2]), skills: [], quizlet: '', sections: [] };
      doc.units.push(unit);
      newSection(null, unescapeMd(m[2]), 'other');
      section.header = true;
      continue;
    }
    if ((m = H1_RE.exec(line)) && !line.startsWith('## ')) {
      finishSection(); pendingLabels = []; closeExample();
      if (/Contenido/i.test(m[1])) { mode = 'toc'; continue; }
      if (!doc.units.length) { mode = 'intro'; continue; }
      continue;
    }
    if (mode === 'preamble' || mode === 'toc') continue;

    if ((m = SECTION_RE.exec(line)) && mode === 'unit') {
      closeExample();
      const num = m[1] || null;
      const title = unescapeMd(m[2]);
      const kind = classify(title);
      const prev = section;
      const merge = prev && num && prev.num === num && (CONTINUATION_RE.test(title) || kind === 'other' || kind === prev.kind);
      if (merge) { flushLabels(false); continue; }
      finishSection();
      const labels = pendingLabels; pendingLabels = [];
      newSection(num, title, kind);
      if (labels.length) section.meta = labels.join(' · ');
      continue;
    }

    const text = unescapeMd(line);

    if (mode === 'unit' && section.header) {
      if ((m = QUIZLET_RE.exec(text))) { unit.quizlet = m[2]; continue; }
      if ((m = /^Habilidades\s+(.+)$/.exec(text))) { unit.skills = m[1].split(/\s*\+\s*/).map(s => s.trim()).filter(Boolean); continue; }
      if ((m = /\(1\)\s*(.+?)\s+y\s+\(2\)\s*(.+)$/.exec(text))) { unit.skills = [m[1].trim(), m[2].trim()]; continue; }
      if (text === 'Fecha' || text === 'Participantes') {
        let w = section.blocks.find(b => b.type === 'writable');
        if (!w) w = push({ type: 'writable', lang: 'es', slots: [] });
        w.slots.push({ id: text === 'Fecha' ? 'fecha' : 'participantes', label: text });
        continue;
      }
    }

    if (mode === 'unit' && REVIEW_RE.test(text)) {
      finishSection(); closeExample(); pendingLabels = [];
      newSection(null, text, 'review');
      continue;
    }

    if (PLACEHOLDER_RE.test(text)) { closeExample(); flushLabels(false); addPlaceholder(text); continue; }

    if (isLabel(text)) {
      closeExample();
      if (EXAMPLE_LABEL_RE.test(text)) {
        flushLabels(false);
        example = push({ type: 'example', lang: language, label: text, lines: [] });
        continue;
      }
      if (mode === 'unit' && section.kind !== 'vocabulary' && section.blocks.length === 0 && !section.meta && !section.header) {
        section.meta = text;
        continue;
      }
      pendingLabels.push(text);
      continue;
    }

    /* A label followed by content is a heading inside the section. */
    flushLabels(false);

    if (example) {
      example.lines.push(text);
      if (example.lang !== 'mixed' && langOf(text, language) !== example.lang) example.lang = 'mixed';
      continue;
    }
    if (mode === 'unit' && (m = QUIZLET_RE.exec(text))) {
      push({ type: 'link', lang: language, text: m[1], href: m[2] });
      continue;
    }
    if (ETAPA_RE.test(text)) {
      const last = blockList()[blockList().length - 1];
      if (last && last.type === 'list' && last.etapas) last.items.push(text);
      else push({ type: 'list', lang: langOf(text, language), items: [text], etapas: true });
      continue;
    }
    if (NUMBERED_RE.test(text)) {
      push({ type: 'prompt', lang: langOf(text, language), text, slots: [] });
      continue;
    }
    textBlock('paragraph', text);
  }
  if (table) flushTable();
  finishSection();

  /* Post-pass: drop helper fields, fill the report, flag suspects. */
  for (const u of doc.units) {
    for (const s of u.sections) {
      delete s._b; delete s.num;
      if (s.header) { delete s.header; s.title = 'מידע על היחידה'; }
      for (const b of s.blocks) {
        delete b.etapas;
        if (b.slots) report.slots += b.slots.length;
        if (language === 'es' && b.lang !== 'he') {
          const body = JSON.stringify([b.text, b.items, b.lines, b.rows]);
          const hit = /\b(inglés|English)\b/i.exec(body);
          if (hit) report.suspects.push({ blockId: b.id, note: 'המילה "' + hit[0] + '" במחברת לספרדית — אולי הועתק ממחברת לאנגלית' });
        }
      }
      report.sectionsByKind[s.kind] = (report.sectionsByKind[s.kind] || 0) + 1;
      if (s.kind === 'other' && s.id.slice(-3) !== 's00') report.unclassified.push({ line: s.id, text: s.title });
    }
  }
  report.units = doc.units.length;
  return { doc, report };
}
