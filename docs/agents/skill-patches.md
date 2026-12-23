# Skill Patches

Four `mattpocock/skills` files under `.agents/skills/` carry local paragraphs. `npx skills update -p -y` rewrites a skill only when its upstream content changed, and replaces the whole folder without merging, so an update that rewrites one of these skills drops its local changes.

| File | The local change | Why |
| --- | --- | --- |
| `implement/SKILL.md` | The seam proposal lists every conflict between ticket, parent spec, prototype and code. | Retro on #62. |
| `implement/SKILL.md` | Before changing any file, be on the ticket's `<type>/<n>-<slug>` branch, cut from an open blocker's branch or the default branch. | The #130 session committed to `main` (#151). |
| `implement/SKILL.md` | A PR body comes from `pr` and carries `Closes #<n>`. | Merging the #130 work left nothing to close the ticket (#151). |
| `implement/SKILL.md` | A fix that changes behaviour is reviewed again from the commit before it, until a review leads to no further behaviour change. Known defects left in go in the PR body. | A fix made after #171's review added a race that nobody reviewed and the PR left out (#172). |
| `code-review/SKILL.md` | Speculative Generality moves from the smell baseline to the Spec brief's (b). | The Standards agent never sees the spec, so it flagged `saveAddress`, which #130 asked for, as unneeded. |
| `code-review/SKILL.md` | The Standards brief requires a cited file and rule, or a named baseline smell, for every finding; Aggregate drops the rest and reports how many. | In #130 the Standards agent passed off a capitalisation habit inferred from `apps/customer/src/form.tsx` as a standard (#150). |
| `pr/SKILL.md` | Evidence counts a test as "before" only once it was watched failing, against the base commit or in the TDD loop's red run; a test passing on both sides is listed apart as a regression guard. | #167's body listed two tests as failing on the old code that pass on both sides. |
| `ask-matt/PHASE-BOUNDARIES.md` | The session log stays a primary source after `/clear`, so `/retro <log>` runs after clearing. | Retro on #62. Upstream's `ask-matt/SKILL.md` now says most of this. |

When an update rewrites any of these skills, `git diff` the file and reapply each row's change: restore a deleted paragraph, or redo a move or edit. Done when each change is back, or retired (row deleted here) because upstream now says the same thing.
