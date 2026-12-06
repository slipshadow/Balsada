# Hermes Agent skills and plugins (vendored)

Copied unchanged from https://github.com/NousResearch/hermes-agent at commit
`d1e3afb569eb874563052cbef95d34bdcb5bab2b` (2026-12-05).

- `skills/` (44) and `optional-skills/` (141): `SKILL.md` folders. Balsada loads them with `backend/skills.py`.
- `plugins/` (20): native Hermes plugins. They are kept for reference and future porting. Most need
  the Hermes runtime and don't run inside Balsada.

## Licences
- Hermes Agent: MIT, Copyright (c) 2025 Nous Research (see `LICENSE`).
- Some skills and plugins carry their own licence file or a `license:` field in `SKILL.md`. Those terms
  apply to that folder: most are MIT with other copyright holders, 9 skills are Apache-2.0, and
  `plugins/security-guidance` is Apache-2.0. Keep every `LICENSE*` file when redistributing.
