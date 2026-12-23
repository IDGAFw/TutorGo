# Implementation status (readiness checkpoint, December 2026)

Prepared 2 December 2026 for the *readiness assessment* stage of the methodical guidelines (section 4, Table 4.1): main system
structure implemented, FR/NFR documented, design diagrams, main user scenarios and API, demonstrable intermediate version.

This page replaces the statement in the README/status documents that "authentication, search, booking, payments and backend
are planned". They are now implemented as described below. Statuses are deliberately conservative: *Done* means implemented
**and** covered by an automated test that was executed; anything not executed is listed under "Not verified".

## How to run and verify

```sh
# whole stack (db + api + web), needs Docker
docker compose up --build            # web http://localhost:8080, API http://localhost:3000, Swagger /docs

# or without Docker: PostgreSQL 15+ required for the API
cd backend && cp .env.example .env && npm ci
npm run migrate && npm run seed      # demo accounts, password Demo12345!
npm run start:dev
cd ../tutor-platform && npm ci && npm run dev

# tests (start their own isolated embedded PostgreSQL; no Docker needed)
cd backend
npm test                             # 26 unit tests
npm run test:e2e                     # 28 integration/race tests
npm run test:cov                     # both + coverage
P02_REPEATS=20 npm run test:e2e      # race tests at the repetition count of the verification plan
npm run load:p01                     # NFR-01 load measurement (5 min at 10 req/s)
```

Demo accounts created by `npm run seed` (local use only): `admin@`, `student@`, `anna@`, `mikhail@`, `dana@tutorgo.kz`,
password `Demo12345!`.

## Results actually obtained (authoring environment)

| Check | Result |
|---|---|
| Unit + integration tests | 54 tests in 9 suites, all passed (P-02 run with 20 repetitions) |
| Statement coverage | 90.6 % overall; `bookings.service.ts` 90.9 %, `payments.service.ts` 88.9 % (target NFR-09: ≥ 70 %) |
| P-01 search latency | 1 000 tutors / 10 000 bookings, 10 req/s for 300 s after 30 s warm-up: **p50 7.7 ms / p95 14.4 ms / p99 22.5 ms** (max 50 ms), 0 errors in 2 981 requests; threshold p95 ≤ 500 ms; raw data: [`evidence/p01-result.json`](evidence/p01-result.json) |
| P-02 races | 50 parallel booking requests for one slot → exactly 1 `201` and 49 `409` in 20/20 rounds; 50 parallel retries with one idempotency key → 1 booking; 50 duplicate payment callbacks → 1 success; payment-vs-cancel race never produced "cancelled + paid" |
| Frontend | `tsc -b`, `eslint`, `vite build` pass |

The P-01 figure was measured on a small shared sandbox (1 vCPU Xeon 2.1 GHz, 4 GB RAM) with API and database on the same
machine. **Repeat it on the team's development machine before the defense** and keep that file as the evidence.

## Requirement traceability

| ID | Status | Implementation | Automated test |
|---|---|---|---|
| FR-01 | Done | `auth/auth.service.ts` (bcrypt, case-insensitive unique email, admin cannot self-register) | T-01 `auth.e2e-spec.ts` |
| FR-02 | Done | 15-min JWT access token + rotating, revocable refresh sessions (only SHA-256 of the token stored) | T-02 |
| FR-03 | Done | `RolesGuard`; ownership checks return 404 for non-participants | T-03 |
| FR-04 | Done | `PUT /tutor/me/profile`; meeting link hidden from public profile | T-04 `catalog.e2e-spec.ts` |
| FR-05 | Done | `PUT /tutor/me/subjects` | T-05 |
| FR-06 | Done | magic-byte type check (PDF/JPEG/PNG), 10 MB limit, random object keys, owner/admin-only download, `nosniff`, audited decisions | T-06 / S-03 `documents.e2e-spec.ts` |
| FR-07 | Done | `GET /tutors` with subject, price, rating, format, verified, exact `availableOn`; deterministic ordering and pagination | T-07 |
| FR-08 | Done | weekly windows + time off, slot generation in the tutor's time zone (`tutors/slots.ts`) | T-08 + `slots.spec.ts` |
| FR-09 | Done | exclusion constraint + idempotency key + availability validation | T-09, P-02 |
| FR-10 | Done | `bookings.service.ts`, guards in `booking-rules.ts` | T-10 + `booking-rules.spec.ts` |
| FR-11 | Done (sandbox) | signed webhook, event deduplication, amount check, late-payment reconciliation | T-11, P-02 |
| FR-12 | Done | one review per completed booking, rating recalculated | T-12 |
| FR-13 | Done | `/favorites` | T-13 |
| FR-14 | Done (REST) | `/bookings/:id/messages`; **polling, no WebSocket** | T-14 |
| FR-15 | Done (in-app) | `notifications` with dedup key; **no e-mail/push** | T-15 |
| FR-16 | Done (records) | payout row per paid completed booking, admin advances status; **no real money transfer** | T-16 |
| FR-17 | Done | deactivation blocks login/refresh/access token at once; audit log | T-17 |
| FR-18 | Partly | landing kept; invented statistics and sample tutors replaced by real API data | not re-tested at 360–1920 px |
| FR-19 | **Not implemented** (Could) | — | — |
| NFR-01 | Measured in sandbox | indexes, single SQL query per page | P-01 |
| NFR-02 | Done | bcrypt, no plaintext, uniform login error | S-01 |
| NFR-03 | Partly | validation whitelist, RBAC, ownership, parameterised SQL, error hygiene; the ASVS subset checklist is not yet written down | S-02, T-03 |
| NFR-04 | Partly | `.env.example` only, documents via authorised endpoint; storage is a local volume, no malware scan | S-03 |
| NFR-05 | **Not measured** | SUS / task-success study not yet run | — |
| NFR-06 | **Not verified** | Tailwind responsive classes used; not re-tested after changes | — |
| NFR-07 | Done | database constraints + transactions | P-02 |
| NFR-08 | Partly | Russian UI, prices in KZT; Kazakh UI absent | — |
| NFR-09 | Done | coverage above; `.github/workflows/ci.yml` runs lint, typecheck, tests, build (workflow not yet executed on GitHub) | C-01 |
| NFR-10 | **Not verified** | `docker-compose.yml` and Dockerfiles written, **never executed** (no Docker in the authoring environment) | D-01 |

## Bugs found by the new tests and fixed

1. An expired booking that the tutor tried to accept stayed `pending` because the release was rolled back together with the
   error; the release is now committed before the `409` is returned.
2. Availability windows ending at `24:00` were stored as `23:59:59` and rejected lessons ending at local midnight.

## Not verified / known limitations (state these openly at the defense)

- The web UI was **not** exercised in a real browser during authoring (only type-check, lint and build). Do a manual walk-through
  of: register → search → book → tutor accepts → pay (sandbox) → complete → review, and the tutor/admin screens.
- Docker Compose files have not been run; the first `docker compose up --build` may need small fixes.
- Payment provider is a sandbox adapter; refunds are only recorded as `refund_pending` + reconciliation items.
- Tokens are kept in `localStorage` (XSS exposure) — acceptable for the MVP, to be discussed as a risk.
- The frontend assumes tutors work in Asia/Almaty (UTC+5); the API itself stores a time zone per tutor.
- `availableOn` search evaluates at most 500 candidates in application code.
- Usability study, baseline comparison and interview-based evidence from the verification plan are still to be done by the team.
