# New School Learning OS — Phase 1: the Cycles System

Status: design, awaiting owner approval · 2026-11-30

## 1. Intent

Today every New School course lives in Google Drive as a "digital notebook" (Google Doc),
copied by hand for every group and every two-month run ("septiembre-octubre", "– Rabi",
"Copy of …"). Nothing ties those copies together. The owner cannot see what is running,
teachers have nowhere to report back, and a student has no idea how many lessons they
have done or where to find a lesson they attended.

Phase 1 moves the notebooks into the existing site, onto a database, so that:

- there is **one master notebook per language and level**, organised by language → level;
- a **cycle** (a group's run of a level) is opened from that master and gets its own
  **living HTML notebook** that the teacher **writes in during class**, saved automatically;
- finished cycles stay as an **archive**, and a student can open the lessons **they attended**;
- the teacher has a personal area, the student has a personal area, and the owner/admin has
  **one place to track** every cycle, session, attendance and teacher feedback.

The longer vision (interactive homework, vocabulary lab, adaptive engine, AI coach, …) is
in the original brief. Interactive homework is Phase 2 and gets its own design; Phase 1
must not block it.

## 2. Goals, non-goals, anti-goals

**Goals**
1. Content model and importer that turn a Drive notebook into canonical structured content,
   keeping a link to the source. Pilot: **Spanish Level 1 · Fundamentos** (19 units), then
   every other approved template through the same importer.
2. Cycles: create from a level, schedule sessions, enrol students, record attendance.
3. Live cycle notebook: teacher writes in it during class (student answers, notes); autosave;
   the content is frozen to the master version the cycle was opened from.
4. Student area: my current cycle, lessons attended (count + list), open any attended
   lesson's notebook (read-only), archive of past cycles.
5. Teacher area: my cycles, today's session, open the live notebook, mark attendance,
   leave post-session feedback.
6. Admin area: levels and master notebooks, all cycles (running / archived), sessions held
   vs. planned, attendance, a feedback inbox, reported material issues.
7. "Courses outside cycles" (corporate — Ministry of Foreign Affairs, Joint Israel — and
   other non-cycle courses) use the same machinery but are listed **separately**.

**Non-goals (Phase 1)**: interactive homework, vocabulary lab, listening/speaking labs,
AI coach, gamification, adaptive recommendations, analytics beyond simple counts,
importing past cycles' teacher copies (agreed: later), images (see §6.6).

**Anti-goals** — failure even if it "works":
- Course content or answer keys readable by the public (the repo and GitHub Pages are public).
- A student seeing teacher-only material (teacher guidance, answer keys) or another
  group's notebook.
- A teacher losing what they typed in class.
- Silently "fixing" the source content. Errors found in the source are flagged, not edited.
- A Spanish-only system: no language-specific code paths.

## 3. Constraints and what exists

- **Stack stays**: Cloudflare Worker (`src/worker.js`) + D1 (`schema.sql`) + static assets
  from `docs/`. Auth already works: `staff_users` with roles
  `מורה | מנהל פדגוגי | אדמין | מנהלת קבלה | תלמיד`, DB-row sessions, students sign in
  with a code (`student_codes`). Guards in `functions/_staff.js` (`currentStaff`,
  `requireAdmin`, …). E2E suite: `npm test` (`scripts/e2e*.mjs`).
- **Public repo**: no real course content is committed. Real content goes straight into
  D1. Tests use small synthetic fixtures.
- **No Cloudflare access from the build environment**: everything is built and tested
  locally (`wrangler dev`, local D1). Deploying and applying the schema to production
  is one documented command the owner runs.
- **No file storage yet** (no R2). Images are not imported in Phase 1 (§6.6).
- The existing dashboard page (`Teacher Dashboard v2.dc.html`, 660 KB, dc-runtime) is
  not extended for this; the new areas are separate lightweight pages that share the same
  login/session and link to and from the dashboard.

## 4. Approaches considered

| | Approach | Trade-off | |
|---|---|---|---|
| A | **Extend the existing Worker + D1 portal**; content imported into D1; one shared HTML notebook renderer; new lightweight pages | Reuses accounts, roles, code login, tests; content protected behind login; repo stays public safely | **Chosen** |
| B | Generate static HTML files per notebook | Fast, but no access control (answers public), no attendance/progress | Rejected |
| C | New separate app (e.g. Next.js + Supabase) | Modern, but duplicates accounts and discards a working production system | Rejected |

## 5. Decisions made with the owner

- Approach A.
- Order: Cycles system first, interactive homework second.
- Master templates are the ones marked ★ in the inventory (§8); practice notebooks
  ("Cahier de pratique", "מחברת תרגול") belong to their level.
- Corporate and other non-cycle courses go into the system, in a separate place.
- Past cycles' teacher copies are imported later, not now.
- Teachers write inside the notebook during class, and it is all saved.
- The notebook is HTML, and past cycles form an archive students can access for the
  lessons they attended.

## 6. Design

### 6.1 Content hierarchy

```
Language ─ Level ─ Template (master notebook, versioned) ─ Unit ─ Section ─ Block
                        │
                        └── Cycle (frozen copy of one template version)
                               ├── Sessions (date, unit taught, held/cancelled)
                               ├── Enrolments (students)
                               ├── Attendance (session × student)
                               ├── Entries (what the teacher wrote, per field)
                               └── Feedback (per session)
```

Units in the New School method are **independent and can be taught in any order**
(source: notebook §00 "שיטת הסייקלים"), so a session points at a unit by id; there is no
fixed unit sequence per cycle. The level's own order is the default suggestion.

**Language config** (row per language, no code per language): `code` (es, it, fr, de, en, ar),
`name_he`, `dir` (ltr/rtl), `font_stack`, `explain_lang` (he), `mori_url` (nullable).

**Level**: `language_code`, `slug` (`es-1`), `title` ("Nivel 1 · Fundamentos"),
`cefr` (nullable, e.g. A1 — shown only when set, never claimed), `sort`.

### 6.2 Canonical content (blocks)

A template version is one JSON document:

```json
{ "units": [ { "id": "u01", "n": 1, "title": "Charla informal", "title_he": "שיחת חולין",
    "skills": ["Hacer preguntas", "Oraciones descriptivas"], "quizlet": "https://…",
    "sections": [ { "id": "u01-s03", "kind": "activity", "title": "Actividad 1: …",
        "meta": "PREGUNTAS · 20 MINUTOS · EN PAREJAS",
        "blocks": [ … ] } ] } ],
  "intro": [ … ], "source": { "drive_id": "…", "title": "…", "imported_at": 0 } }
```

Section kinds (from the real notebook structure): `intro_round`, `warmup`, `activity`,
`grammar`, `vocabulary`, `homework`, `review`, `answers`, `teacher_note`, `other`.

Block types: `heading`, `paragraph`, `list`, `table`, `example`, `callout`
(BANCO DE PREGUNTAS / MARCO DE ORACIONES / CONSEJO), `dialogue`, `vocab_table`
(term ↔ Hebrew), `prompt` (a question with **writable answer slots**), `writable`
(free notes area), `image_missing` (placeholder with link to source), `link`.

Every block carries:
- `id` — stable, deterministic from position (`u01-s03-b04`), so entries survive re-import
  of the same template version;
- `audience` — `all` | `teacher`. Teacher-only: "PARA EL PROFESOR" boxes, `answers`
  sections, teacher instructions. **The server strips teacher blocks before sending a
  notebook to a student**, never the client;
- `lang` — the language of the text (`es`, `he`, …) so mixed Hebrew/Spanish lines render
  with correct direction (`dir="auto"` + `lang`);
- `src` — line/anchor reference into the source document.

**Writable slots**: where the source has "Respuesta del estudiante 1/2/3", "Escribe la
pregunta", "Respuesta", the importer emits a `prompt` block with N `slots`
(`{id, label}`). Each section also gets one `writable` "class notes" area. This is what the
teacher types into during class.

### 6.3 Templates and versions

Mirrors the proven `training_modules` pattern: `draft` JSON, `published` JSON, `rev`,
`published_rev`, plus `template_versions` snapshots (save / publish / restore). Import
writes a new draft; an admin reviews it in the renderer and publishes. **Quality flags**
found by the importer or by hand (e.g. Spanish N1 U1: "Estudio inglés" in a Spanish
notebook; "¿Está casado?" among tú questions; answer key uses ¿Cuál/¿Cuántos not taught
in the unit's question-word table) are stored as `content_flags` rows (template, block id,
note, status open/resolved) — visible to admin/teachers, never auto-fixed.

### 6.4 Cycles, sessions, attendance

- `cycles`: `id`, `kind` (`cycle` | `corporate` | `course` — the last two are "outside
  cycles" and listed separately), `level_id`, `template_id`, `template_rev` (frozen),
  `content` (frozen JSON copy of that published version — the archive guarantee),
  `title` ("ספרדית 1 · ספטמבר–אוקטובר · שלישי 18:00"), `teacher_id`, `start_date`,
  `end_date`, `status` (`planned` | `running` | `archived`), `client` (for corporate).
- `cycle_students`: (`cycle_id`, `user_id`) — `user_id` is a `staff_users` row with role
  `תלמיד` (existing student accounts and codes).
- `cycle_sessions`: `id`, `cycle_id`, `n`, `date`, `unit_id` (nullable until chosen),
  `status` (`planned` | `held` | `cancelled`).
- `attendance`: (`session_id`, `user_id`, `present` 0/1, `marked_by`, `marked_at`).
- A cycle can hold a unit in more than one session (the method revisits); entries are
  keyed per **session**, not per unit.

### 6.5 The live notebook (teacher writes during class)

- `cycle_entries`: (`session_id`, `block_id`, `slot_id`, `value` text, `rev`,
  `updated_by`, `updated_at`), primary key (`session_id`, `block_id`, `slot_id`).
  One row per field → two people editing different fields never overwrite each other.
- Client autosaves each changed field ~1.5 s after typing stops and on blur/page hide;
  a status line shows "נשמר · 18:42" / "שומר…" / "לא נשמר — מנסה שוב". Unsaved values are
  mirrored to `localStorage` and replayed after reconnect, so a dropped Wi-Fi in class
  loses nothing.
- Optimistic lock per field: save sends the `rev` it started from; on conflict the server
  returns the current value and the client shows both (no silent overwrite).
- Who can write: the cycle's teacher, `מנהל פדגוגי`, `אדמין`. Writing is open while the
  cycle is `running`; once `archived` the notebook is read-only for everyone.
- Students read the entries of sessions they attended (that is the point: they see what
  the class produced). Entries are not visible to other cycles.

### 6.6 Images

The source docs are 1–25 MB because of embedded images. Phase 1 imports **text only**; each
image becomes an `image_missing` block that says so and links to the source doc (teachers
and admin only — students see a neutral "תמונה מהמחברת" placeholder without a Drive link).
Moving images to Cloudflare R2 is a follow-up once the owner enables R2.

### 6.7 Feedback from teachers

`session_feedback`: one per session per teacher — `how_it_went` (short text),
`material_issue` (0/1) + `material_note` + optional `block_id` (which creates a
`content_flags` row so it reaches the template), `student_notes` (JSON
`[{user_id, note}]`, staff-only), `created_at`. The teacher is prompted for it when they
mark a session held. Admin sees an inbox: newest first, filter by teacher / level / issues.

### 6.8 Areas (pages)

New static pages under `docs/` (the Worker already serves `docs/`), plain HTML +
ES modules, no build step, sharing one stylesheet built on the existing Broadsheet tokens
(`--color-*`, Source Serif 4 / Frank Ruhl Libre stack) and one notebook renderer:

- `docs/app/index.html` — routes by role after `GET /api/staff/auth/me`; signed-out users
  go to the existing login.
- **Student** — "where am I": current cycle, sessions attended (n of m held), next session,
  list of attended lessons → notebook (read-only, teacher blocks removed by the server),
  archive of past cycles.
- **Teacher** — my cycles; today's session card; open live notebook; attendance sheet
  (one tap per student); feedback form; "presentation mode" for the big screen
  (larger type, one section at a time).
- **Admin** — languages & levels; templates (import status, preview, publish, flags);
  cycles (create from level, assign teacher, sessions, students; running / outside-cycle /
  archive tabs); overview (per cycle: sessions held/planned, attendance %, last feedback,
  open issues); feedback inbox.
- The existing dashboard gets a link to the new area; nothing in it is removed.

Mobile-first, RTL by default, keyboard-navigable, visible focus, `prefers-reduced-motion`
respected, contrast checked (WCAG 2.2 AA target, verified with axe in the browser tests).

### 6.9 API (all under `/api/learn/*`, every route checks the session server-side)

| route | who |
|---|---|
| `GET languages`, `GET levels` | signed in |
| `GET/POST templates`, `GET/PATCH templates/:id`, `POST templates/:id/publish`, `GET templates/:id/versions`, `POST templates/:id/restore` | admin, מנהל פדגוגי |
| `POST templates/:id/import` (body: canonical JSON from the importer) | admin |
| `GET/POST cycles`, `GET/PATCH cycles/:id`, `POST cycles/:id/students`, `POST cycles/:id/sessions` | admin, מנהל פדגוגי (teacher: read own) |
| `GET sessions/:id/notebook` | teacher of cycle, admin, מנהל פדגוגי, or a student **present** at that session (teacher blocks stripped) |
| `PUT sessions/:id/entries` (batch of `{block_id, slot_id, value, rev}`) | teacher of cycle, admin, מנהל פדגוגי; cycle running |
| `PUT sessions/:id/attendance`, `PATCH sessions/:id` (status, unit) | teacher of cycle, admin |
| `POST sessions/:id/feedback`, `GET feedback` | teacher of cycle / admin |
| `GET me/learning` | student: cycles, attended sessions, counts |
| `GET overview` | admin, מנהל פדגוגי |
| `GET/POST flags`, `PATCH flags/:id` | staff |

Input validation on every write (lengths, enums, ids); entries capped (e.g. 4 000 chars per
slot); JSON body size capped; same-origin cookie (`SameSite`) as today, plus an
`Origin` check on writes.

### 6.10 Importer

`scripts/import-notebook.mjs <source> --language es --level es-1 [--push]`:
- input: the Markdown export Drive produces for a Doc/DOCX (as already obtained for
  Spanish N1), or a `.docx` read directly;
- splits on `# Unidad NN · …` / `## N.M …` headings, classifies sections by heading and
  keywords (Ronda, Calentamiento, Actividad, Vocabulario, Tarea, Respuestas, Hebrew grammar
  headings), parses tables into `table` / `vocab_table`, turns answer placeholders into
  slots, marks "PARA EL PROFESOR" and answer sections `audience: teacher`;
- writes canonical JSON to a **gitignored** `content/` folder and prints a report:
  units found, sections per kind, slots, unclassified fragments, suspected source errors;
- `--push` sends it to `POST /api/learn/templates/:id/import` with an admin session.
The heuristics are tuned on Spanish N1 first; each further template is imported, its
report reviewed, and the parser adjusted (never the source) until the report is clean.

### 6.11 Testing

- Extend `npm test` with a `learn` suite on synthetic fixtures: template publish/restore,
  cycle snapshot frozen after master edit, attendance-gated student access, teacher-block
  stripping, cross-cycle isolation, entry conflicts, archive read-only, role refusals.
- Importer unit tests on a synthetic notebook covering every section and block kind.
- Playwright walk-through (mobile + desktop, RTL): student, teacher (type → reload →
  value persists; offline → reconnect → saved), admin; axe accessibility check.

### 6.12 Settled details (builder's calls, open to the owner's correction)

1. **Real source for the pilot**: the Spanish N1 Markdown export already exists in the
   build environment's scratch area (fetched from Drive). The importer is tuned against
   it, kept outside git; synthetic fixtures cover the tests.
2. **Entry visibility**: every slot has `visibility` — `class` (default: student answers,
   class notes; readable by students present at that session) or `staff` (each section
   also gets a "private teacher note" slot; never sent to students). Entries on
   `audience: teacher` blocks are always `staff`. Filtering happens on the server.
3. **A session's notebook = the unit taught in that session**, plus the cycle header.
   The template `intro` (method explanation) is shown on the cycle page. A session with no
   unit yet shows "the unit for this lesson hasn't been chosen"; students see only `held`
   sessions they were present at.
4. **Practice notebooks** are a second template per level (`kind = practice`), linked to
   the level. Phase 1 imports only the main notebooks; practice templates are imported
   with Phase 2 (interactive homework), which is where they are used.
5. **Outside-cycle courses**: `levels` and `cycles.level_id` allow a course without a
   level; a corporate course has its own template (`templates.level_id` nullable,
   `kind = course`) and otherwise uses students, sessions, attendance, entries and
   feedback exactly like a cycle.
6. **Substitutes**: `cycle_sessions.teacher_id` (nullable) overrides the cycle teacher
   for one session; that teacher can write, take attendance and leave feedback for it.
7. **Archiving** is manual (admin, or suggested once `end_date` passes); an admin can
   reopen. Students keep access to attended lessons as long as their account exists.
8. **Enrolment**: students are existing `תלמיד` accounts; the admin cycle screen can
   create missing student accounts from a pasted list of names (codes issued with the
   existing code mechanism). No migration of in-page demo data.

## 7. Left to the builder

File layout under `functions/api/learn/`, table/column naming details, exact UI layout and
microcopy within the Broadsheet system, debounce timing, presentation-mode details, how the
overview is laid out, importer heuristics, seed data for local dev (synthetic only).

## 8. Template inventory (approved ★)

| Language | Level | Master (Drive) |
|---|---|---|
| Spanish | 1 | ★ Cuaderno digital 2026 – Espanol Nivel 1 Fundamentos (+ מחברת תרגול – ספרדית רמה 1) |
| Spanish | 2 | ★ Espanol Nivel 2 – Cuaderno de trabajo |
| Spanish | 3 | ★ Cuaderno digital español – Nível 3 |
| Italian | 1 | ★ New School · Italiano A1 · Quaderno digitale 2026 |
| Italian | 2 | ★ Quaderno digitale – Corso de Italiano livello 2 |
| Italian | 3 | Quaderno digitale – Corso de Italiano livello 3 / Livello 3 zip (to confirm which) |
| French | 1–3 | ★ New School · Français niveau 1/2/3 · Cahier digital 2026 (+ Cahier de pratique zips) |
| German | 1–3 | ★ German Foundations · Conversational German · German Level 3 |
| English | 1–3 | ★ English Foundations 2026 · Conversational English · Notebook – English level 3 |
| Arabic | 1–3 | ★ מחברת דיגיטלית – ערבית רמה 1/2/3 (level 3 looks incomplete) |
| Outside cycles | — | French A1-A2 – Ministry of Foreign Affairs · מחברת גרמנית משרד החוץ · Joint Israel A1-A2 / B1-B2 |

## 9. Dependencies on the owner

- Running the production schema migration and deploy (command provided).
- Enabling Cloudflare R2 for images (optional; Phase 1 works without).
- Mori chatbot link (optional; homework text shows without it).
- The real list of current groups/students can be entered through the admin area.
