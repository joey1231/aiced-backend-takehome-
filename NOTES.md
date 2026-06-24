# Notes feature — implementation notes

## RLS approach

Tenant isolation is enforced entirely in the database via two policies on `notes`,
so application code never filters by tenant. Both the `select` and `insert`
policies check membership with `exists (select 1 from memberships m where
m.group_id = notes.group_id and m.user_id = auth.uid())`, where `auth.uid()`
resolves to the caller's `sub` JWT claim (the same value the test harness sets).
A user can therefore only read notes from groups they belong to, and can only
create notes in those groups. The `insert` policy additionally requires
`author_id = auth.uid()`, and `author_id` defaults to `auth.uid()`, so a caller
can never author a note as someone else even if they craft the request body. The
API route follows the existing `documents` pattern — it uses the per-request
client (anon key + the caller's JWT) so RLS applies, validates input with zod
(returning 400 on bad input), and maps a Postgres RLS rejection (`42501`) to a
403. The test seeds one note per tenant as the DB owner (bypassing RLS) and then,
under `asUser`, proves Alice/Bob see only their own group, Carol (in both) sees
both, cross-tenant reads/inserts are blocked, and authorship can't be spoofed.

## How I used AI

I used Claude Code (Anthropic) as my pair-programmer for this task. I had it read
the existing migration, `documents` route, and test harness first so the new code
matched the repo's conventions, then draft `0002_notes.sql`, the `notes` route,
the test, and these notes. I reviewed every line — in particular the RLS policy
predicates, the `author_id = auth.uid()` defense-in-depth, and the error-code
mapping — and kept the policies aligned with how `helpers.ts` sets the JWT claims.
