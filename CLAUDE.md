# Working in this repository

- `docs/DECISIONS.md` outranks every other document. A new product decision goes at its end.
- Read `docs/DESIGN.md`, starting with G1.1, and `docs/UI-PATTERNS.md` before touching a
  screen. The phones also follow `docs/MOBILE-DESIGN.md`, and colours `docs/THEMING.md`.
- **Every change people can see goes through the `design-review` skill**
  (`.claude/skills/design-review/SKILL.md`) before it merges, on the website, Android and
  iPhone. Read it before you design the screen, not after. The pull request needs a
  "Design review" section, and a check looks for it.
- **deslop-ui applies to every screen too.** Read `.claude/skills/deslop-ui/SKILL.md`. When it
  isn't there, run `node scripts/fetch-deslop-ui.mjs`. Our own documents win where they differ.
- Nothing is cluttered. One main action, everything once, plain rows, and something taken
  away for whatever is added.
- The repository is public: sample data only, in code, pictures and pull requests.
- `pnpm gate` runs the repository checks, types, lint and tests.
