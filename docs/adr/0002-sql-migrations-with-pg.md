# ADR-0002: Plain SQL migrations with `pg` instead of an ORM

Status: accepted (implementation phase, December 2026). Complements [ADR-0001](0001-technology-stack.md).

## Context
The core reliability requirement (NFR-07) depends on PostgreSQL features: a GiST **exclusion constraint** over
`tstzrange` (`btree_gist`), **partial unique indexes**, `FOR UPDATE` locks in a fixed order and set-based updates.

## Options
| Option | For | Against |
|---|---|---|
| Prisma | typed client, migrations | no native support for exclusion constraints/range types; would need raw SQL anyway |
| TypeORM | decorators, Nest integration | range/exclusion support only through raw migrations; leaky entity abstractions around locking |
| `pg` + SQL files (chosen) | the schema *is* the specification; every constraint visible and reviewable; explicit transactions and lock order | hand-written queries and row mapping |

## Decision
Use `pg` with a small `Database` provider (`query`, `tx`) and ordered `*.sql` migrations applied once under an advisory lock
(`src/db/migrate.ts`). Business rules that can be pure are kept free of I/O (`booking-rules.ts`, `slots.ts`,
`signature.ts`) and unit-tested; invariants are additionally enforced by the database.

## Consequences
Positive: concurrency guarantees are proven by tests against the real database (P-02). Negative: queries are not type-checked
against the schema; mitigation is the integration test suite (90 % statement coverage).
