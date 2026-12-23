# Diagrams added with the implementation

The context, use-case and component diagrams are maintained as draw.io files in [`/diagrams`](../../diagrams).
The diagrams below were added while implementing the backend and are written as **Mermaid text** so they are editable,
diff-able in Git and rendered by GitHub. They describe the system **as built** (see [implementation status](../13-implementation-status.md)).

| Diagram | Purpose | Source of truth |
|---|---|---|
| [ER diagram](er-diagram.md) | Tables, keys, relations and the integrity constraints that enforce NFR-07 | `backend/src/db/migrations/001_init.sql` |
| [Booking and payment sequence](sequence-booking-payment.md) | Request → accept → checkout → signed callback, with failure branches | `bookings.service.ts`, `payments.service.ts` |
| [Booking state diagram](state-booking.md) | Allowed lifecycle transitions and their guards | `booking-rules.ts` |
| [Deployment diagram](deployment.md) | Docker Compose nodes, ports and storage | `docker-compose.yml` |

Each diagram page explains its purpose, main elements, the design reason, alternatives and limitations, as required by
section 2.5 of the methodical guidelines.
