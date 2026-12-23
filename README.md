# TutorGo

TutorGo.kz is a diploma project for a tutor marketplace in Kazakhstan. It aims to help students and parents compare tutors, check qualifications, find an available lesson slot and book a lesson. Tutors will manage profiles, availability and bookings; administrators will verify documents and moderate the platform.

## Team and supervisor

Responsibilities combine the supplied project plan and YouTrack screenshot; future backend/testing assignments remain planning proposals.

| Team member | Proposed responsibility |
|---|---|
| Muratov Zhakhangir | Frontend and UX |
| Tynbayev Maden | Backend, database and API |
| Savzikhanov Ildar | Analysis, testing and DevOps |

Supervisor: **Kamila Tanybergenova** (name supplied by the team; English transliteration). The team confirms that interviews have not yet been conducted and supervisor feedback has not been obtained.

## Scope and development status

Stage: readiness assessment (December 2026). The repository now contains a **working intermediate version**: a NestJS +
PostgreSQL REST API (`backend/`) and the React frontend (`tutor-platform/`) connected to it. Implemented: registration and
login with revocable sessions and roles; tutor profiles, subjects, weekly availability and time off; search with filters;
booking requests protected against double booking by a database constraint; tutor acceptance; sandbox payment through a signed
webhook; completion, reviews, favorites, messages, notifications, payout records; verification-document upload and admin
moderation; user deactivation with an audit log. Not implemented: FR-19 (ranking), real payments, e-mail/push notifications,
WebSocket chat, Kazakh UI, native mobile apps and video calls.

Executed checks: 54 automated tests (unit, integration, concurrency), 90.6 % statement coverage, search p95 14 ms on the
1 000-tutor / 10 000-booking dataset (sandbox machine). **Not yet verified:** the UI in a real browser, `docker compose up`,
usability study. Details, traceability and honest limitations: [implementation status](docs/13-implementation-status.md).

## Technologies

- Frontend: React, TypeScript, Vite, Tailwind CSS, Framer Motion, Lucide icons.
- Backend: NestJS 11, PostgreSQL (plain SQL migrations through `pg`, see [ADR-0002](docs/adr/0002-sql-migrations-with-pg.md)), JWT, bcrypt, Swagger/OpenAPI.
- Tests/CI: Jest, Supertest, embedded PostgreSQL for isolated integration tests, GitHub Actions.
- Infrastructure: Docker Compose (db + api + nginx-served frontend).

See the [technology comparison](docs/05-technology-comparison.md) and ADRs [0001](docs/adr/0001-technology-stack.md), [0002](docs/adr/0002-sql-migrations-with-pg.md).

## Project tracking and documentation

[YouTrack project DIP](https://tutorgo-team.youtrack.cloud/projects/DIP). Documentation belongs to [DIP-4](https://tutorgo-team.youtrack.cloud/issue/DIP-4); interactive UI implementation is [DIP-5](https://tutorgo-team.youtrack.cloud/issue/DIP-5). Actual issue IDs differ from manually typed prefixes in some titles; see the [history mapping](docs/10-project-management.md). Initial documentation was merged through [PR #3](https://github.com/IDGAFw/TutorGo/pull/3); the follow-up branch is `DIP-4-documentation`.

| Document | Contents |
|---|---|
| [Project proposal](docs/01-project-proposal.md) | Problem, users, objectives and scope |
| [Evidence of relevance](docs/02-evidence-of-relevance.md) | Desk evidence, assumptions and interview templates |
| [Literature review](docs/03-literature-review.md) | 13 source analyses: nine scientific works and four technical references |
| [Existing systems comparison](docs/04-existing-systems-comparison.md) | Four systems, eight criteria and primary source register, including BUKI Kazakhstan |
| [Technology comparison](docs/05-technology-comparison.md) | Alternatives and proposed decisions |
| [Requirements](docs/06-requirements.md) | Priorities, acceptance criteria and test identifiers |
| [Architecture](docs/07-architecture.md) | Diagrams and requirement traceability |
| [UX prototype](docs/08-ux-prototype.md) | Existing landing and six static design screens with editable sources |
| [Verification plan](docs/09-verification-plan.md) | Metrics, baseline and planned tests |
| [Project management](docs/10-project-management.md) | Proposed responsibilities, milestones and risks |
| [Supervisor feedback](docs/11-supervisor-feedback.md) | Template for actual review feedback |
| [Submission status](docs/12-submission-status.md) | Pre-defense 1 snapshot (historical) |
| [Implementation status](docs/13-implementation-status.md) | Readiness stage: what is built, tested, measured and still unverified |
| [API reference](docs/14-api-reference.md) · [OpenAPI](docs/api/openapi.json) | Endpoints, roles, errors |
| [Methodical guidelines compliance](docs/15-methodichka-compliance.md) | Checklist against the university guidelines (Russian) |
| [AI usage log](docs/16-ai-usage-log.md) · [Search protocol](docs/17-literature-search-protocol.md) | Section 3.2 / 2.4 requirements (to be completed by the team) |
| [YouTrack tasks](docs/youtrack-tasks.md) | Task texts and commit plan for the readiness stage (Russian) |
| [Diagrams (ER, sequence, state, deployment)](docs/diagrams/README.md) | Added with the implementation |
| [Third-party licences](docs/third-party-licenses.md) | Direct dependencies |

## Repository structure

- `backend/`: NestJS API, SQL migrations, seed/load scripts, unit and integration tests.
- `tutor-platform/`: frontend source and dependency/configuration files.
- `thesis/`: LaTeX skeleton of the explanatory note (to be replaced by the university template).
- `docs/`: analysis, plans, requirements, architectural decisions and evidence templates.
- `diagrams/`: editable draw.io files; `diagrams/exports/` contains PNG exports.
- `prototype/`: five workflow mockups and a mobile layout in SVG and PNG.
- `tests/`: 29 planned acceptance scenarios; execution awaits feature implementation.
- `tools/`: pinned asset renderer/generator and documentation consistency checker.

Automated feature tests will be added with implementation. The [test catalogue](tests/README.md) and verification plan describe intended tests, not completed application results.

## Run

Everything at once (needs Docker; **not yet verified on the team's machine**):

```sh
docker compose up --build        # web http://localhost:8080 · API http://localhost:3000 · Swagger http://localhost:3000/docs
```

Without Docker (Node 22+, PostgreSQL 15+):

```sh
cd backend && cp .env.example .env     # set DATABASE_URL
npm ci && npm run migrate && npm run seed && npm run start:dev      # demo accounts: admin@/student@/anna@/mikhail@/dana@tutorgo.kz, password Demo12345!
cd ../tutor-platform && npm ci && npm run dev                       # VITE_API_URL defaults to http://localhost:3000
```

Checks:

```sh
cd backend && npm run lint && npm run typecheck && npm run test:cov     # integration tests start their own embedded PostgreSQL
cd tutor-platform && npm run lint && npm run build
```

The landing no longer shows invented statistics; tutors on it come from the API. Secrets: only `.env.example` is committed.
