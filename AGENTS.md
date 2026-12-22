# delivery-app

After each edit, run `pnpm test:affected`: every package reruns only the tests whose loaded files changed since their last run. Verify changes with `pnpm verify`, the same steps as CI's TypeScript job: Biome, the comment ratchet, Knip, build, typecheck, test. Code carries no comments (ADR 0014): `/delete-comments` shrinks `comments-baseline.json`, and `pnpm comments:update` locks a deletion in. `pnpm fix` applies Biome's safe fixes. While working on a database change, run one pgTAP file with `pnpm test:db:file supabase/tests/<name>_test.sql`: it applies pending migrations and rolls everything back, without a reset. Database changes also need `pnpm test:db` as the final check (it resets the local database) and `pnpm db:lint`; run `pnpm db:types` after it, since it reads the running database, not the migration files.

Expo packages sit a patch or two behind latest: the local `safe-chain` wrapper holds back fresh releases. When `expo install` asks for one, pin the newest compatible `~x.y.0` it allows and carry on; the gap is expected, not a caveat to report.

## Agent skills

### Issue tracker

Issues and specs live as GitHub issues, managed via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five canonical triage roles, used verbatim as label strings. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context — one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

### Skill patches

A skills update that rewrites `implement`, `code-review`, `pr` or `ask-matt` deletes local paragraphs. See `docs/agents/skill-patches.md`.
