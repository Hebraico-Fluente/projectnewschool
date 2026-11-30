# Cycles System (Phase 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move New School's Drive notebooks into the existing Worker + D1 site as versioned master notebooks per language/level, from which cycles are opened as frozen, living HTML notebooks that teachers write in during class, with student, teacher and admin areas.

**Architecture:** A new `/api/learn/*` area with its own router (same pattern as `functions/api/staff/training.js`), reusing the `staff_users` accounts, DB-row sessions and guards from `functions/_staff.js`. Pure content logic (validation, stripping, entry visibility) lives in a dependency-free module unit-tested with `node --test`. The front end is static ES-module pages under `docs/app/` with one shared notebook renderer; no build step.

**Tech Stack:** Cloudflare Workers + D1 (SQLite), vanilla JS ES modules, `node:test`, existing e2e harness (`scripts/e2e.mjs`), Playwright (pre-installed) + axe-core for browser checks.

**Spec:** `docs/superpowers/specs/2026-11-30-cycles-system-design.md` (read §6 and §6.12 before any task).

## Global Constraints

- No real course content in git (public repo). Real imports go to gitignored `content/` and D1 only. Fixtures are synthetic.
- Roles are the existing Hebrew strings: teacher `מורה`, manager roles `אדמין` + `מנהל פדגוגי` (= `MANAGER_ROLES` in `functions/_training.js`), student `תלמיד`, reception `מנהלת קבלה` (no access to this area).
- Every endpoint checks the session server-side (`currentStaff`); the client hiding something is never the guard. Teacher-only blocks and `staff` entries are removed on the server.
- Error bodies follow the house shape `{ ok:false, error:'<Hebrew message>' }`; success `{ ok:true, ... }`.
- No language-specific code paths: direction/font come from the `languages` row; mixed text uses `lang` + `dir="auto"`.
- UI: Hebrew RTL, Broadsheet tokens (`--color-*`, `--font-serif` as in `docs/index.html`), mobile-first, keyboard reachable, visible focus, `prefers-reduced-motion` respected, WCAG 2.2 AA target checked with axe.
- Source errors are flagged (`content_flags`), never edited away.
- Limits: entry value ≤ 4000 chars; import body ≤ 2 MB; titles ≤ 200 chars.
- Commit after each task with the session attribution trailer; push to `claude/sleepy-edison-67x9g0`.

## Review Focus

1. A teacher types in class, Wi-Fi drops, they keep typing and reload — nothing is lost (localStorage queue replayed). Pinned in Task 8's browser test.
2. Two staff save the same slot from stale revs — the second gets a 409 with the current value, nothing silently overwritten. Pinned in Task 6.
3. A student present at session 1 but absent at session 2 asks for session 2's notebook by id — 403. A student of another cycle — 403. Pinned in Task 6.
4. Editing and republishing the master after a cycle opened does not change the cycle's notebook or break existing entries' block ids. Pinned in Task 5.
5. Mixed Hebrew/Spanish lines and an Arabic (RTL) template render in the right direction. Pinned in Task 8.

---

### Task 1: Schema, learn router skeleton, test harness

**Files:**
- Modify: `schema.sql` (append "learn" section)
- Create: `functions/_learn.js`, `functions/api/learn/router.js`, `scripts/e2e-learn.mjs`
- Modify: `src/worker.js` (hand `/api/learn/*` to the router, like training), `scripts/e2e.mjs` (call `learnSuite` after `trainingSuite`), `package.json` (add `"test:unit": "node --test tests/"`)
- Move: `docs/superpowers/` → `superpowers/` at repo root (docs/ is the public web root), update the spec/plan path references.

**Interfaces — Produces:**
- Tables (all `IF NOT EXISTS`, ids TEXT, times INTEGER ms):
  - `languages(code PK, name_he, dir CHECK in ('ltr','rtl'), font_stack, explain_lang DEFAULT 'he', mori_url, sort)` seeded with `INSERT OR IGNORE`: es ספרדית ltr, it איטלקית ltr, fr צרפתית ltr, de גרמנית ltr, en אנגלית ltr, ar ערבית rtl.
  - `levels(id PK, language_code, slug UNIQUE, title, cefr, sort, created_at)`
  - `templates(id PK, level_id NULL, language_code, kind CHECK in ('main','practice','course'), title, source_json, draft, published NULL, rev, published_rev, published_at, updated_at, updated_by)`
  - `template_versions(id PK, template_id, rev, kind CHECK in ('import','save','publish','restore'), snapshot, by_name, created_at)`
  - `content_flags(id PK, template_id, block_id, note, origin CHECK in ('import','teacher','admin'), status CHECK in ('open','resolved'), by_name, created_at, resolved_at)`
  - `cycles(id PK, kind CHECK in ('cycle','corporate','course'), level_id NULL, template_id, template_rev, content, title, client, teacher_id, start_date, end_date, status CHECK in ('planned','running','archived'), created_at, updated_at)`
  - `cycle_students(cycle_id, user_id, added_at, PK(cycle_id,user_id))`
  - `cycle_sessions(id PK, cycle_id, n, date, unit_id NULL, teacher_id NULL, status CHECK in ('planned','held','cancelled'), updated_at)`
  - `attendance(session_id, user_id, present, marked_by, marked_at, PK(session_id,user_id))`
  - `cycle_entries(session_id, block_id, slot_id, value, rev, updated_by, updated_at, PK(session_id,block_id,slot_id))`
  - `session_feedback(session_id, teacher_id, how_it_went, material_issue, material_note, block_id, student_notes, created_at, updated_at, PK(session_id,teacher_id))`
  - indexes on `cycles(teacher_id)`, `cycle_sessions(cycle_id)`, `cycle_students(user_id)`, `attendance(user_id)`.
- `functions/_learn.js`: `requireSignedIn(request, env) -> {user}|{res}`, `requireManager(request, env)` (re-export from `_training.js`), `isManager(u)`, `isTeacherOf(user, cycle, session?) -> boolean` (cycle.teacher_id, or session.teacher_id substitute, or manager), `bad(error, status=400)`, `notFound(what)`, `checkOrigin(request) -> Response|null` (writes with a foreign `Origin` → 403).
- `functions/api/learn/router.js`: `export const PREFIX = '/api/learn'`, `export async function handle(request, env, path)`; route table of `[method, RegExp, handler]`.
- `scripts/e2e-learn.mjs`: `export async function learnSuite({ call, ok, admin, student })`.

- [ ] **Step 1: Write failing e2e checks** in `learnSuite`: `GET /api/learn/languages` signed out → 401; with `student` cookie → 200 and `languages.length === 6` and the `ar` row has `dir === 'rtl'`; `GET /api/learn/nope` → 404; reception account (create like `e2e-training.mjs` `mk`) → 403 on `GET /api/learn/languages`.
- [ ] **Step 2:** `npm install && npm test` → the new checks fail (404 for every learn route).
- [ ] **Step 3:** Append schema, write `_learn.js`, router with `GET languages` and `GET levels`, hook into `src/worker.js`.
- [ ] **Step 4:** `npm test` → all old checks plus the new ones pass.
- [ ] **Step 5:** Commit `"Learn: schema, router and test harness"`.

### Task 2: Content model module (pure, unit-tested)

**Files:**
- Create: `functions/_content.js`, `tests/content.test.mjs`, `tests/fixtures/template-small.json` (synthetic: 2 units, every section kind and block type, one teacher-only callout, one answers section, prompts with slots, Hebrew+Spanish mixed lines)

**Interfaces — Produces:**
- Constants `SECTION_KINDS` (spec §6.2), `BLOCK_TYPES` (spec §6.2), `SLOT_VIS = ['class','staff']`.
- `validateTemplate(doc) -> { ok: boolean, problems: string[] }` — checks unique block/slot ids, known kinds/types, `audience` in `all|teacher`, every unit has `id`,`n`,`title`, size ≤ 2 MB.
- `ensureSectionNotes(doc) -> doc` — adds, per section, a `writable` block `<sectionId>-notes` with slots `class` (visibility `class`, label "הערות לכיתה") and `private` (visibility `staff`, label "הערה פרטית למורה") if missing. Idempotent.
- `findUnit(doc, unitId) -> unit|null`
- `unitForStudent(unit) -> unit` — deep copy without `audience:'teacher'` blocks, without sections of kind `answers`/`teacher_note`, with `staff` slots removed, and with `image_missing` blocks' `src`/Drive link removed.
- `slotVisibility(doc, blockId, slotId) -> 'class'|'staff'|null` — `staff` if the block is teacher-only.
- `entriesForStudent(doc, entries) -> entries` — keeps only entries whose slot visibility is `class`.

- [ ] **Step 1: Write failing tests** in `tests/content.test.mjs`: fixture validates `ok:true`; duplicate block id → problem mentioning the id; `ensureSectionNotes` twice yields identical JSON; `unitForStudent` output contains no block with `audience:'teacher'`, no `answers` section, no slot with visibility `staff`, no `drive.google.com` substring; `entriesForStudent` drops a `private` slot entry and an entry on a teacher block, keeps a `class` entry.
- [ ] **Step 2:** `npm run test:unit` → fails (module missing).
- [ ] **Step 3:** Implement `functions/_content.js` (no imports from Worker-only modules so `node --test` can load it).
- [ ] **Step 4:** `npm run test:unit` → pass.
- [ ] **Step 5:** Commit `"Learn: canonical content model"`.

### Task 3: Notebook importer

**Files:**
- Create: `scripts/lib/parse-notebook.mjs`, `scripts/import-notebook.mjs`, `tests/parse-notebook.test.mjs`, `tests/fixtures/notebook-sample.md` (synthetic notebook written in the same Markdown shape Drive exports: `# Unidad 01 · …`, `## 1.3 Actividad 1: …`, pipe tables, `Respuesta del estudiante 1`, `Escribe la pregunta`, a `PARA EL PROFESOR` box, `## Respuestas תשובות`, a `QUIZLET [x ↗](url)` line, a Hebrew grammar section, a vocab table, an image-only line)

**Interfaces:**
- Consumes: `validateTemplate`, `ensureSectionNotes` (Task 2).
- Produces: `parseNotebook(markdown: string, { language: string, sourceTitle: string, driveId: string }) -> { doc, report }` where `report = { units, sectionsByKind: {kind: n}, slots, unclassified: [{line, text}], suspects: [{blockId, note}] }`. Ids: unit `uNN`, section `uNN-sMM`, block `uNN-sMM-bKK`, slot `s1..sN` — deterministic from position.
- CLI: `node scripts/import-notebook.mjs <file.md> --language es --level es-1 --title "…" --drive <id> [--out content/es-1.json] [--push http://127.0.0.1:8787 --user <u> --pass <p>]` — prints the report; `--push` logs in and calls `POST /api/learn/templates/import` (Task 4).

Parsing rules (the decisions the implementer cannot infer):
- Unit starts at `^# Unidad (\d+) · (.+)$`; content before the first unit heading after the TOC, under `# …cycles…`, becomes `doc.intro`.
- Section starts at `^## (\d+\.\d+)\s+(.+)$` or `^## Respuestas`; a heading ending in `(continuación)`/`(המשך)` is merged into the previous section with the same number.
- Section kind by heading keyword: `Ronda`→`intro_round`; `Preguntas de (calentamiento|preparación)`→`warmup`; `Actividad`→`activity`; `Vocabulario`→`vocabulary`; `Tarea`/`Práctica adicional`→`homework`; `Respuestas`→`answers` (audience teacher); `חזרה ·` paragraph block → `review`; heading with Hebrew letters only → `grammar`; else `other` (+ `unclassified` entry).
- Unit header lines (`Nivel`, `Habilidades`, `Tema`, `QUIZLET [..](url)`, "Las 2 habilidades…") fill `unit.skills` / `unit.quizlet`; `Fecha` / `Participantes` lines become one `writable` block on the unit header.
- Answer placeholders: consecutive lines matching `^Respuesta( del estudiante \d+)?$` or `^Escribe la pregunta$` attach as slots to the preceding numbered question → one `prompt` block.
- A table whose single cell starts with `PARA EL PROFESOR` → `callout` with `audience:'teacher'`; starting with `BANCO DE PREGUNTAS`/`MARCO DE ORACIONES`/`CONSEJO` → `callout` (all).
- Two-column table under a `Vocabulario` section → `vocab_table` rows `{term, he}`; other tables → `table`.
- `EJEMPLO`/`POR EJEMPLO` followed by lines → `example`. `Estudiante A | …` tables → `dialogue`.
- Unescape Markdown escapes (`\!`, `\_`, `\[`); collapse `\_\_\_` runs to `____`.
- `lang` per block: `he` if the text has Hebrew letters and no Latin words, the template language if Latin only, `mixed` otherwise.
- Suspects heuristic (flag only): for language `es`, a word from `inglés|English` inside a Spanish example sentence; reported, not changed.

- [ ] **Step 1: Write failing tests**: fixture → `report.units === 2`; every section kind present in `sectionsByKind`; `Respuesta del estudiante 1..3` under question 1 becomes one `prompt` with 3 slots; the `PARA EL PROFESOR` callout has `audience:'teacher'`; vocab table rows equal the fixture pairs; `(continuación)` merged (section count as expected); `validateTemplate(doc).ok === true`; parsing twice gives identical JSON (stable ids).
- [ ] **Step 2:** `npm run test:unit` → fails.
- [ ] **Step 3:** Implement `parse-notebook.mjs` + CLI.
- [ ] **Step 4:** `npm run test:unit` → pass.
- [ ] **Step 5: Real pilot dry run**: `node scripts/import-notebook.mjs <scratchpad>/sources/nivel1-fundamentos.md --language es --level es-1 --title "Cuaderno digital 2026 - Espanol Nivel 1 Fundamentos" --drive 1Ae-fTkBcAHz1R4YoPQOPUhv4GyhiIGqm --out content/es-1.json`. Expected: `units: 19` (or the true count, with the shortfall explained), `unclassified` reviewed one by one — fix the parser (never the source) until every remaining unclassified fragment is genuinely `other`. Record the final report numbers in the commit message. `content/` stays untracked.
- [ ] **Step 6:** Commit `"Learn: notebook importer"`.

### Task 4: Templates API (import, publish, versions, flags)

**Files:** Create `functions/api/learn/templates.js`; modify router; extend `scripts/e2e-learn.mjs`.

**Interfaces:**
- Consumes: Task 1 guards; `validateTemplate`, `ensureSectionNotes`.
- Produces routes (managers only unless noted):
  - `POST /api/learn/levels` `{language_code, slug, title, cefr?}`; `GET /api/learn/levels` (signed in).
  - `POST /api/learn/templates/import` `{templateId?, levelId?, languageCode, kind, title, doc, report}` → creates template if no id, else replaces its draft; bumps `rev`; writes `template_versions(kind='import')`; inserts `content_flags(origin='import')` for `report.suspects`. 413 if body > 2 MB; 422 `{problems}` if invalid.
  - `GET /api/learn/templates` (managers + teachers: list without docs); `GET /api/learn/templates/:id` (managers: draft + published + flags).
  - `POST /api/learn/templates/:id/publish` `{rev}` → 409 if `rev` ≠ current; copies draft to `published`, `published_rev=rev`.
  - `GET /api/learn/templates/:id/versions`; `POST /api/learn/templates/:id/restore` `{versionId}` → new draft rev from snapshot.
  - `GET /api/learn/flags?templateId=`; `POST /api/learn/flags` `{templateId, blockId, note}` (staff: teacher/manager, origin by role); `PATCH /api/learn/flags/:id` `{status}` (managers).

- [ ] **Step 1: Failing e2e checks**: teacher → 403 on import; invalid doc → 422 with `problems`; import small fixture (read `tests/fixtures/template-small.json` from the suite) → 201 with `rev:1`; publish with stale rev → 409; publish → 200; import again → `rev:2`, `published_rev` still 1; versions list has 3 rows; restore v1 → `rev:3`; a teacher can POST a flag, cannot PATCH it; manager resolves it.
- [ ] **Step 2:** `npm test` → new checks fail.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test` → pass.
- [ ] **Step 5:** Commit `"Learn: templates API"`.

### Task 5: Cycles API (frozen content, students, sessions, archive)

**Files:** Create `functions/api/learn/cycles.js`; modify router; extend e2e.

**Interfaces:**
- Produces (managers write; the cycle's teacher reads own; students read nothing here):
  - `POST /api/learn/cycles` `{kind, templateId, levelId?, title, client?, teacherId, startDate, endDate}` → 422 if template has never been published; stores `template_rev = published_rev` and `content = ensureSectionNotes(published)`; status `planned`.
  - `GET /api/learn/cycles?kind=&status=` (managers: all; teacher: where `teacher_id` = me or any session `teacher_id` = me). `GET /api/learn/cycles/:id` → cycle header, intro, unit list `[{id,n,title}]`, sessions, students (no content blobs).
  - `PATCH /api/learn/cycles/:id` `{title?, teacherId?, startDate?, endDate?, status?}` — `archived`→`running` allowed (reopen).
  - `POST /api/learn/cycles/:id/students` `{userIds?: string[], newNames?: string[]}` — `newNames` creates `תלמיד` accounts (reuse the user-creation path in `functions/api/staff/users.js`; random email `student-<id>@students.invalid`), returns `{added, created:[{id,name}]}`; codes are issued by the existing `/api/staff/users/:id/code`. `DELETE /api/learn/cycles/:id/students/:userId`.
  - `POST /api/learn/cycles/:id/sessions` `{date, unitId?, teacherId?}` → `n` = next number; `PATCH /api/learn/sessions/:id` `{date?, unitId?, teacherId?, status?}` (teacher of cycle may set `unitId`/`status`; managers all). `unitId` must exist in the cycle's content → else 422.

- [ ] **Step 1: Failing e2e checks**: cycle from unpublished template → 422; create cycle → its `content` equals the published doc plus notes blocks; republish the template with a changed unit title → `GET cycle` still shows the old title (Review Focus 4); teacher sees own cycle, another teacher gets 403 / not in list; `newNames:['תלמיד בדיקה']` creates a `תלמיד` account; sessions numbered 1,2; `unitId:'u99'` → 422; archive then reopen works; reception → 403.
- [ ] **Step 2–4:** fail → implement → pass (`npm test`).
- [ ] **Step 5:** Commit `"Learn: cycles API"`.

### Task 6: Session notebook, entries, attendance

**Files:** Create `functions/api/learn/sessions.js`; modify router; extend e2e.

**Interfaces:**
- Consumes: `findUnit`, `unitForStudent`, `entriesForStudent`, `slotVisibility`, `isTeacherOf`.
- Produces:
  - `GET /api/learn/sessions/:id/notebook` → `{ ok, cycle:{id,title,status,language:{code,dir,font_stack}}, session:{id,n,date,status,unitId}, unit|null, entries:[{blockId,slotId,value,rev,updatedAt}], canWrite }`. Staff of the cycle: full unit + all entries. Student: only if enrolled **and** `attendance.present=1` **and** session `held` → stripped unit + `class` entries, `canWrite:false`; otherwise 403. `unit:null` when no unit chosen.
  - `PUT /api/learn/sessions/:id/entries` `{ entries:[{blockId, slotId, value, rev}] }` (≤ 50 per call) → per entry: unknown block/slot → 422; `rev` ≠ stored rev → collected into `conflicts:[{blockId,slotId,value,rev}]` and not written; else upsert with `rev+1`. Response `{ ok, saved:[{blockId,slotId,rev,updatedAt}], conflicts }`, status 200 even with conflicts, 409 only if every entry conflicted. Refused (403) when cycle `archived` or caller not teacher-of/manager. Value > 4000 chars → 422.
  - `PUT /api/learn/sessions/:id/attendance` `{ marks:[{userId, present}] }` → only enrolled students; returns the sheet.
  - `GET /api/learn/sessions/:id/attendance` (staff of cycle).

- [ ] **Step 1: Failing e2e checks** (Review Focus 2, 3): teacher writes slot → rev 1; stale rev from a second manager → `conflicts` contains current value; student present at held session 1 reads it, sees `class` entries and no `private` entry, no teacher-only block id; same student absent at session 2 → 403; enrolled in another cycle → 403; planned (not held) session → 403 for students; archived cycle → PUT entries 403, GET still 200; substitute teacher (session `teacherId`) can write that session only; 4001-char value → 422.
- [ ] **Step 2–4:** fail → implement → pass.
- [ ] **Step 5:** Commit `"Learn: live session notebook and attendance"`.

### Task 7: Feedback, student summary, overview

**Files:** Create `functions/api/learn/insights.js`; modify router; extend e2e.

**Interfaces — Produces:**
- `POST /api/learn/sessions/:id/feedback` `{howItWent, materialIssue, materialNote?, blockId?, studentNotes?:[{userId,note}]}` (teacher of session/cycle; upsert per teacher) — `materialIssue` with `blockId` also inserts `content_flags(origin='teacher')` on the cycle's template.
- `GET /api/learn/feedback?teacherId=&levelId=&issues=1` (managers) newest first, with cycle title, session n/date, teacher name.
- `GET /api/learn/me/learning` (student) → `{ current:[cycleSummary], archived:[cycleSummary] }`, `cycleSummary = { id, title, language, status, held, attended, next:{date}|null, sessions:[{id,n,date,unitTitle}] (attended + held only) }`.
- `GET /api/learn/me/teaching` (teacher) → my cycles with `today` session (date = today, Asia/Jerusalem) and sessions awaiting feedback.
- `GET /api/learn/overview` (managers) → per running cycle `{id,title,kind,teacher,planned,held,attendancePct,lastFeedbackAt,openFlags}` plus totals.

- [ ] **Step 1: Failing e2e checks**: feedback by a non-teacher → 403; feedback with issue+blockId creates an open flag; student `me/learning` shows `held:2, attended:1` and lists only the attended session; archived cycle appears under `archived`; overview `attendancePct` matches the marks; student → 403 on overview.
- [ ] **Step 2–4:** fail → implement → pass.
- [ ] **Step 5:** Commit `"Learn: feedback, summaries and overview"`.

### Task 8: App shell and notebook renderer (with autosave)

**Files:**
- Create: `docs/app/index.html`, `docs/app/app.css`, `docs/app/api.js`, `docs/app/router.js`, `docs/app/notebook.js`, `docs/app/autosave.js`, `tests/browser/notebook.spec.mjs` (Playwright, run by `node tests/browser/run.mjs` which boots `wrangler dev` like `scripts/e2e.mjs` and seeds via the API with the small fixture + an Arabic-direction fixture `tests/fixtures/template-rtl.json`)
- Modify: `package.json` (`"test:browser": "node tests/browser/run.mjs"`), `Teacher Dashboard v2.dc.html` + `Teacher Mobile.dc.html` (one nav link "מחברות וסייקלים" → `/app/`), rebuild `docs/` with `npm run build`.

**Interfaces:**
- `api.js`: `api(path, {method, body}) -> Promise<{ok, status, body}>` (same-origin, JSON, never throws on HTTP errors).
- `router.js`: hash routes `#/` (role home), `#/cycle/:id`, `#/session/:id`, `#/admin/...`; reads `GET /api/staff/auth/me`, sends signed-out users to `/dashboard`.
- `notebook.js`: `renderNotebook(container, { unit, entries, canWrite, language, presentation:boolean }) -> { destroy() }` — renders every block type of spec §6.2; `prompt`/`writable` slots become `<textarea>` with `<label>`s when `canWrite`, read-only text otherwise; root gets `dir` from language, each block `lang` + `dir="auto"`.
- `autosave.js`: `createAutosave({ sessionId, api, storage = localStorage, delay = 1500 }) -> { change(blockId, slotId, value), flush(), status$ (callback registration: onStatus(fn)) }` — debounced batch PUT; pending map persisted to `storage` key `ns-learn-pending:<sessionId>` before sending; cleared per saved entry; replay on construct and on `online`; conflicts surfaced through `onConflict(fn)` (UI shows "השינוי שלך" vs "הערך השמור" and lets the teacher pick).
- Status copy: `שומר…` / `נשמר · HH:MM` / `לא נשמר — מנסה שוב`.

- [ ] **Step 1: Failing browser tests**: teacher opens a session, types in a slot, waits for `נשמר`, reloads → text present; go offline (`context.setOffline(true)`), type, reload, go online → text saved on server (Review Focus 1); a student sees no textarea and no teacher-only callout; Arabic fixture root has `dir="rtl"`, a Spanish line inside Hebrew text keeps `dir="auto"` (Review Focus 5); axe: no serious/critical violations on the notebook page, at 390×844 and 1280×800.
- [ ] **Step 2:** `npm run test:browser` → fails.
- [ ] **Step 3:** Implement shell, renderer, autosave, styles.
- [ ] **Step 4:** `npm run test:browser` → pass; `npm test` still passes.
- [ ] **Step 5:** Commit `"Learn: app shell, notebook renderer, autosave"`.

### Task 9: Student and teacher areas

**Files:** Create `docs/app/student.js`, `docs/app/teacher.js`, `docs/app/present.js`; extend `tests/browser/` with `areas.spec.mjs`.

**Interfaces:** Consumes `me/learning`, `me/teaching`, `cycles/:id`, `sessions/:id/notebook|attendance|feedback`, `renderNotebook`, `createAutosave`.
- Student home answers "where am I / what next / how far": current cycle card (attended n of held m, next session date), list of attended lessons → notebook, "ארכיון" list of archived cycles. Empty state when not enrolled anywhere.
- Teacher home: today's session card (open notebook · attendance · feedback), my cycles; cycle page with sessions (choose unit per session from the unit list), attendance sheet (one toggle per student, saved immediately), feedback form shown after marking a session `held`; presentation mode (`present.js`): one section per screen, large type, arrow keys / swipe, teacher-only blocks shown only when "הצג הערות מורה" is on.

- [ ] **Step 1: Failing browser tests**: student sees "1 מתוך 2" and only the attended lesson; teacher marks attendance, sets session held, submits feedback, sees it acknowledged; presentation mode advances with ArrowLeft (RTL next) and hides teacher blocks by default; keyboard-only path reaches every control; axe clean on both homes.
- [ ] **Step 2–4:** fail → implement → pass.
- [ ] **Step 5:** Commit `"Learn: student and teacher areas"`.

### Task 10: Admin area

**Files:** Create `docs/app/admin.js` (+ split into `admin-templates.js`, `admin-cycles.js`, `admin-overview.js` if over ~400 lines); extend browser tests `admin.spec.mjs`.

**Interfaces:** Consumes Task 4, 5, 7 routes.
- Languages & levels list; create level.
- Templates: list per language/level, import status (rev, published rev, "שינויים שלא פורסמו"), preview any unit with the renderer (teacher view), publish, versions + restore, flags list (resolve).
- Cycles: tabs "סייקלים פעילים" / "קורסים מחוץ לסייקלים" / "ארכיון"; create cycle (kind, level, template, teacher, dates, title); cycle page: students (add existing / paste names → create, show "issue code" via existing endpoint), sessions (add, date, unit, substitute), archive/reopen.
- Overview table (spec §6.8) + feedback inbox with filters.

- [ ] **Step 1: Failing browser tests**: admin creates level → imports via API in test setup → publishes in UI → creates a cycle → pastes two names → adds two sessions → archives; overview row shows planned 2 / held 0; feedback inbox shows a teacher's feedback with issue badge; a teacher navigating to `#/admin` gets the "אין הרשאה" screen (and the API 403s).
- [ ] **Step 2–4:** fail → implement → pass.
- [ ] **Step 5:** Commit `"Learn: admin area"`.

### Task 11: Spanish N1 pilot, end-to-end QA, docs

**Files:** Create `superpowers/QA_REPORT-phase1.md`, `LEARN.md` (how the area works, import procedure, deploy commands); modify `README.md` (link + file table rows), add `CHANGELOG.md`.

- [ ] **Step 1:** Import the real Spanish N1 (`content/es-1.json` from Task 3) into local D1 with `--push`, publish it, create a sample cycle with synthetic students (no real student data), walk the notebook for units 1, 2, 10 and 19 on mobile and desktop with Playwright screenshots (kept in scratchpad, not committed — real content).
- [ ] **Step 2:** Fix renderer/importer problems found (never the source); every source error found goes in as a `content_flags` row and is listed in the QA report.
- [ ] **Step 3:** `npm run test:unit && npm test && npm run test:browser` → all pass; record counts.
- [ ] **Step 4:** Write `LEARN.md` with the production steps the owner runs:
  `npx wrangler d1 execute teacher-room --remote --file=schema.sql`, `npm run deploy`, then the import command per template; and what is not done yet (images/R2, Mori link, practice notebooks, past-cycle archive import, other 17 templates).
- [ ] **Step 5:** Commit `"Learn: Spanish N1 pilot, QA report and docs"`; push.
