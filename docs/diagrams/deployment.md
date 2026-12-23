# Deployment diagram

**Purpose.** Show runtime nodes and network paths of the local/demo stack started by `docker compose up --build`.

```mermaid
flowchart LR
    Browser["Browser (React SPA)"] -->|"http://localhost:8080"| Web["web: nginx<br/>serves static build<br/>proxies /api/ → api"]
    Web -->|"/api/* → :3000"| API["api: NestJS (Node 22)<br/>REST + Swagger /docs<br/>cron: expire holds"]
    Browser -. "direct dev access :3000 (CORS allow-list)" .-> API
    API -->|"SQL, pool ≤ 20"| DB[("db: PostgreSQL 17<br/>volume dbdata")]
    API -->|"private files, 0600"| Docs[("volume docs<br/>verification documents")]
    PP["Payment provider (sandbox)"] -->|"signed webhook"| API
```

**Reason.** One origin for the browser (nginx proxy) avoids CORS in the demo; the database and document volumes are
separate so documents are never served as static files.

**Limitations.** Single instance; the expiry job assumes one API replica (with several replicas the job is still safe because
the update is idempotent, but would run redundantly). Not verified on Docker in the authoring environment — see
[implementation status](../13-implementation-status.md).
