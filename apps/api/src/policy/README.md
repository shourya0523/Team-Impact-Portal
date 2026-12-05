# Policy: hard rules as pure functions

The hard product rules (CLAUDE.md, PRD §2, §5, §6) are decided by **pure functions over plain
rows**. Both backends call the same function, so the mock (`src/mock`) and the real routes
(`src/routes`) can't drift apart on a rule:

```
mock route  ──► facts looked up in MockWorld ──┐
                                               ├──► policy function ──► decision
real route  ──► facts looked up with SQL ──────┘
```

- A policy function takes plain data (`{ role, teamIds }`, `{ kind, teamId }`, …), never a
  `MockWorld`, a `Db` or a request, and returns a decision (a boolean, a reason, a filtered list).
  No I/O, and no clock unless it is passed in.
- The caller does the lookups. On the real side that is a query: keep its `WHERE` as tight as the
  rule (a child or teen row must never reach a recruiter query at all), then call the function on
  the rows as well, so the rule is applied in one place even if a query is loosened later.
- Each rule has a unit test next to it (`*.test.ts`). The route-level hard-rule tests in
  `src/test/hard-rules.test.ts` run on both backends (`src/test/README.md`).

## Where a rule goes

- **`packages/contracts/src/policy.ts` (`can()`)**: who can see and do what, when clients also
  need the answer (to hide a button). Most visibility rules already live there: cards, contacts,
  communities, rosters, content. The mock builds its facts in `src/mock/policy.ts`; real routes
  build the same `Actor` and `*Facts` objects from rows (`routes/context.ts` has `actorOf`).
- **`src/policy/` (here)**: server-only rules clients never evaluate, and rules moved out of
  `src/mock/world.ts` and `src/mock/*.ts` before their area is ported.

## Moving a rule out of the mock (before porting an area)

1. Write the pure function here, with the facts it needs as plain fields, and a unit test.
2. Make the mock call it, building the facts from `MockWorld`. Keep the mock's own method as a thin
   wrapper when it has many call sites.
3. Run the mock tests: nothing should change.
4. The real route builds the same facts from its query and calls the same function.

Worked example: `teen-visibility.ts`. `MockWorld.teenOutsideTeam(authorId, community)` now looks
up the author's role and team ids and calls `teenOutsideTeam(author, place)`. The real feed and
comment routes pass the author's current team memberships and the community row.
