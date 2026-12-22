---
name: implement
description: "Implement a piece of work based on a spec or set of tickets."
disable-model-invocation: true
---

Implement the work described by the user in the spec or tickets.

If the user passes a ticket reference, fetch it (and its spec, if any) from the issue tracker and state its title before starting. If the reference is ambiguous, ask.

Before you change any file, be on the ticket's branch, named `<type>/<n>-<slug>` with a type such as `feat`, `chore` or `docs` (`feat/116-products-grid`, `chore/88-milestone-pacing`). If you are not, create it: cut from the branch of an open ticket that blocks this one, or else from the up-to-date default branch.

Call the Skill tool with "tdd" where possible, at pre-agreed seams.

When you propose the seams, list every **conflict** you found between the ticket, its parent spec, any prototype it points to, and the current code, each with the reading you would take. The seams are agreed once the user has settled every conflict.

Run typechecking regularly, single test files regularly, and the full test suite once at the end.

Once done, commit your work to the current branch.

Then call the Skill tool with "code-review" to review all commits made in this session. Commit any fixes on top. When a fix changes behaviour, run `code-review` again from the commit before it. Done when a review leads to no further behaviour change. List every known defect you leave in the PR body, however rare.

If you open a PR, write its body with the `pr` skill and add `Closes #<n>`. GitHub acts on `Closes` only when the PR merges into the default branch, so a PR stacked on a blocker's branch closes its ticket only once it is retargeted there.
