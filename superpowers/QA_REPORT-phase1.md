# QA report · Phase 1 (cycles system) · 2026-11-30

## Automated

| Suite | Command | Result |
| --- | --- | --- |
| Unit: content model, importer, docx normalizer | `npm run test:unit` | 26 / 26 |
| End-to-end API (local Worker + D1) | `npm test` | 338 / 338 (229 pre-existing + 109 learn) |
| Browser (Chromium; 390px and 1280px; axe) | `npm run test:browser` | 50 / 50 (admin, areas, notebook, autosave-after-sign-out) |

Covered on purpose: stale saves (409 with the current value), a student absent / in another group / before the lesson was held (403), archived cycles read-only, republishing the master not changing an open cycle, substitute teacher scope, typing offline then closing the tab (queue replayed on reopen), RTL Arabic notebook, mixed Hebrew/Spanish lines, keyboard-only reach of the teacher home, reception refused everywhere.

## Pilot · Spanish Level 1 · Fundamentos (real notebook, local only)

Source: `Cuaderno digital 2026 - Espanol Nivel 1 Fundamentos.docx` (Drive).

- Import: **19 units**, 382 writing slots, 0 unclassified sections, 6 suspects (below). Valid.
- Docx path vs Drive's text export (units 1–15 that both contain): no words lost; the docx path separates words the export had glued ("personaEnvía"). Cosmetic difference: a few grammar tables show their Hebrew header row as the first row.
- Units 1, 2, 10 and 19 opened as teacher (390 / 1280px) and as a student who attended (390px): no page errors, no horizontal overflow; students get 0 fields and 0 teacher blocks.
- Synthetic students and teacher only; no real student data was used.

## Material issues found (flagged, not changed)

1. "inglés" inside the Spanish notebook — U1 Actividad 3 ("Estudio inglés dos veces por semana"), U1 Tarea, U4, U15 (6 places). Looks copied from the English notebook.
2. U1 Actividad 1 question bank: "¿Está casado?" (usted) among tú questions.
3. U1 answer key uses "¿Cuál…?" / "¿Cuántos…?", which are not in the unit's question-word table.

## Known limitations

- Images are not imported (need R2). Mori has no link yet. 17 more notebooks to import and review.
- `wrangler dev` cold start occasionally needs more than 60 s here; the harnesses wait 120 s.
- A fresh reviewer read the whole branch: no critical findings; two important ones (autosave dropping text after a sign-out, swapping a session unit hiding notes) are fixed with tests; seven minor ones are listed as follow-ups in the branch summary.
