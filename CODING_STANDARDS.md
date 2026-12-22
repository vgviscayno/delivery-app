# Coding standards

Judgement calls for review. Mechanical rules live in tooling (`pnpm check` for Biome, `pnpm knip` for unused files, exports and dependencies, `pnpm db:lint` for the database gates), so they are not repeated here.

## Database

- **A migration that changes who can see something re-reads every `app.access_matrix` note that describes it.** That includes notes on neighbouring objects: a view that now shows unavailable Products makes a note on `dispatcher_category_products` saying only the dispatcher sees them false. `pnpm db:lint` checks that each row exists, not that its note is still true, so this is on the reviewer.

## Mobile apps

- **Work tied to signing out runs only on a real sign-out:** the user's own, the server's (`onSignedOut`), or a resume that finds no stored session. A resume that throws (offline, a server hiccup) lands on the same signed-out screen but is not a sign-out, so it leaves the cart, push token and the rest alone. The customer app's `Session` in `apps/customer/src/App.tsx` is the example.
- **State that more than one screen reads or must respect lives in their nearest shared owner,** not in one of the screens. That covers the catalog the shop and checkout both price from, and anything guarding the cart, such as its idempotency key or an unconfirmed submission (`apps/customer/src/use-cart.ts`). A modal's local state ends when it closes, so whatever must outlive it belongs higher up.

## Edge Functions

- **A 4xx is an answer about the request; the function's own failure is a 5xx.** A dependency that errors (an RPC, Mapbox) answers 500, because clients read anything below 500 as "the server decided" and act on it as final. `isOutcomeUnknown` in `packages/api-client/src/orders.ts` is where the customer app draws that line.

## Docs

- **A ticket decision that changes an ADR updates `docs/adr/` in the same PR,** so every ADR on disk is true today. Otherwise the ADR and the code disagree, and review reports the gap as a code breach: PR #167 updated ADRs 0004 and 0015 but left 0003's "never silently" standing against #65's decision 5.
  - **The decision still stands but is refined or extended:** edit the ADR in place, citing the issue, and correct the text that is no longer true rather than leaving it above an amendment.
  - **The decision is reversed or replaced:** write a new ADR with the old approach in its Considered options ("we did this, and dropped it, because…"), delete the old ADR, and fix every reference to it. ADR 0013 replaced the native Kotlin decision this way.
- **A decision with no ADR gets a new one when it is hard to reverse and would surprise a reader,** as #65's choice to place Orders through an Edge Function did (ADR 0023).
- **`GLOSSARY.md` describes the domain as it is meant to be.** Code may be stricter for now when an open issue retires the restriction and the ticket says so: #65 refuses `today_closed` until #69's gate 1 lifts it. Report the gap only when no such issue exists.
