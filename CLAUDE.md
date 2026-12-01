# Legwork

A local job finder and application tracker. One Node server (`server/`), one web page (`public/`), one
SQLite file (`data/legwork.db`). No dependencies to install. `npm start` serves http://localhost:4173 and
`npm test` runs the tests offline.

## Working with the user

- "Set me up" or a first visit: use the `setup` skill (`.claude/skills/setup/SKILL.md`).
- "Apply to jobs", "next application", "give me 10 applications": use the `apply` skill
  (`.claude/skills/apply/SKILL.md`).

## Rules that always hold

- Never press Submit on an application. The user reviews and submits.
- Never type a password, SSN, date of birth or bank detail. The user does that.
- Never invent experience, skills or answers. If the profile doesn't say, leave it blank and report it.
- Personal files (`data/*.db`, `applications/`, any resume) are gitignored. Never commit them or send them
  anywhere other than the employer form being filled.
