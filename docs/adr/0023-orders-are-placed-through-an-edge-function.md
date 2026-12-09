---
status: accepted
---

# Orders are placed through an Edge Function, and `submit_order` trusts only the service role

A customer places an Order by calling the `submit-order` Edge Function, not an RPC. Some submission gates can't run inside a Postgres transaction: the Delivery radius (#67) is road distance from Mapbox Directions, which needs a secret token and an HTTP call, and must fail closed. The function runs those gates first, then calls `public.submit_order` with the service-role key, so the whole Order and its Delivery are still written in one transaction.

**`submit_order` is granted to `service_role` only.** If a customer's JWT could call it, the radius gate could be skipped by calling the RPC directly. So the function takes the customer's id as an argument, and the Edge Function is the only thing that may supply it: it first asks `customer_account()` under the caller's own JWT, as every app does (ADR 0015), and a refused account gets `PT403` before the service-role key is used.

The rejected alternative was an RPC under the customer's JWT, guarded by `app.require_active_customer()` like every other customer RPC. It's simpler, but it leaves nowhere to run a gate that needs a secret. This is the same shape as ADR 0017, for a different reason: there the Admin API needs the key; here a gate does.
