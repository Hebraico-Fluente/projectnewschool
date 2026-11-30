# מחברות וסייקלים · Learn area (Phase 1)

The Drive notebooks, moved into the site. Built on the existing Worker, D1,
accounts, roles and student code login. Design: `superpowers/specs/2026-11-30-cycles-system-design.md`.
Plan and decisions: `superpowers/plans/2026-11-30-cycles-system.md`.

## What it does

| Who | Where | What |
| --- | --- | --- |
| Student (`תלמיד`) | `/app/` | "הלמידה שלי": attended *n of m* lessons, next lesson, every lesson they attended (read-only notebook with what the class wrote), archive of past cycles |
| Teacher (`מורה`) | `/app/` | My cycles, today's lesson, the live notebook (types during class, autosaved, survives a dropped connection), attendance, unit per session, feedback after a held lesson, presentation mode for the big screen |
| Manager (`אדמין`, `מנהל פדגוגי`) | `/app/#/admin` | Overview of every running cycle (held/planned, attendance %, last feedback, open material issues), cycles (create, students from pasted names with entry codes, sessions, archive/reopen), master notebooks (preview, publish, versions, flags), levels, feedback inbox |

`מנהלת קבלה` has no access. The dashboard links to `/app/` ("מחברות וסייקלים" / "המחברות שלי").

## Rules the server enforces

- A cycle is a **frozen copy** of the master notebook version it was opened from. Republishing the master never changes an open or archived cycle.
- A student reads a lesson only if enrolled **and** marked present **and** the session was held. Teacher-only boxes, answer sections and private notes are removed on the server.
- Every field the teacher types into is its own row with a revision; a stale save comes back as a conflict, never a silent overwrite.
- An archived cycle is read-only.
- Problems found in the material are **flagged** (importer, teacher feedback, admin), never edited away.

## Importing a notebook

Real course content never goes into git (the repository is public). It goes straight into D1:

```bash
node scripts/import-notebook.mjs "<notebook>.docx" --language es --level es-1 \
  --title "Cuaderno digital 2026 - Espanol Nivel 1 Fundamentos" --drive <driveFileId> \
  --out content/es-1.json --push https://<domain> --user <admin> --pass <password>
```

- Use the **.docx** (download from Drive): Drive's text export cuts large notebooks off (Spanish N1 stopped in unit 16 of 19). The .docx path needs `pandoc`.
- Create the level first (admin › רמות). Without `--push` the command only prints the report.
- Read the report: units, writing slots, unclassified sections (should be 0), suspects (become open flags).
- The import is a **draft**. Preview it in admin › מחברות, then publish. Cycles open only from published notebooks.

## Deploying

Cloudflare Workers Builds is connected to this repository: every merge to `main`
builds (`npm run build`) and deploys (`npx wrangler deploy`) the `projectnewschool`
Worker. The D1 binding is the `teacher-room` database in `wrangler.toml`.

## Production steps (owner)

```bash
npx wrangler d1 execute teacher-room --remote --file=schema.sql
```

```bash
npm run deploy
```

The schema is additive (`CREATE TABLE IF NOT EXISTS`), nothing existing is altered. `STUDENT_CODE_PEPPER` must be set (it already is if student codes work) for new students to get codes.

## Tests

```bash
npm run test:unit
```

```bash
npm test
```

```bash
npm run test:browser
```

Unit (content model, importer, docx normalizer), end-to-end API (338 checks including the 229 that existed), and browser checks (Chromium, mobile and desktop, axe accessibility).

## Not done yet

- **Images**: not imported (the Drive text export has none; the .docx images need storage). Needs Cloudflare R2.
- **Mori** (homework chatbot): `languages.mori_url` exists; set it when there is a link. Until then the homework text shows as is.
- **The other 17 notebooks**: same importer, each report reviewed before publishing.
- **Practice notebooks** (`Cahier de pratique`, `מחברת תרגול`): with Phase 2 (interactive homework).
- **Past cycles' teacher copies** in Drive: import later, as agreed.
- Interactive homework, vocabulary lab, AI coach and the rest of the long vision: later phases.
