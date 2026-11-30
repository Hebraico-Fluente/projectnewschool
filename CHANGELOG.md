# Changelog

## Unreleased — Learn area, Phase 1 (cycles system)

- Master notebooks per language and level, imported from Drive (.docx or Markdown export) with a report; draft → publish, versions, restore; material flags.
- Cycles and courses outside the cycles, opened as frozen copies of a published notebook; students (pasted names → accounts with entry codes), sessions, substitutes, archive/reopen.
- Live session notebook: teachers write during class, autosaved per field with conflict handling and an offline queue; students read only the lessons they attended.
- Attendance, teacher feedback after each lesson (material issues become flags), student summary, teacher home, admin overview and feedback inbox.
- New pages under `/app/`; links from the dashboard. Schema additions only.
- Tests: unit (`npm run test:unit`), learn e2e (in `npm test`), browser (`npm run test:browser`).

## Interactive homework (Phase 2, first part)

- Every lesson a student attended has homework built from the unit's vocabulary (word and translation as printed in the notebook): multiple choice, write the translation (an accent slip counts as "almost", with a note), and self-assessed flashcards.
- Answers are checked on the server; the answer is never sent before the student answers. Every answer gets feedback; the round ends with a summary (what went well, what to practise) and a round on the mistakes only.
- Teachers see, per lesson, who did the homework and the class's most common mistakes.
- New table `homework_attempts`.
