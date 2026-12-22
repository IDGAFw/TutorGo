# ER diagram

**Purpose.** Show the persistent data model and the constraints that make booking and payment safe.
Source of truth: [`001_init.sql`](../../backend/src/db/migrations/001_init.sql).

```mermaid
erDiagram
    users ||--o{ refresh_sessions : "has"
    users ||--o| tutor_profiles : "is tutor"
    users ||--o{ bookings : "student books"
    users ||--o{ favorites : "saves"
    users ||--o{ notifications : "receives"
    users ||--o{ messages : "sends"
    users ||--o{ reviews : "writes"
    tutor_profiles ||--o{ tutor_subjects : "teaches"
    subjects ||--o{ tutor_subjects : "offered as"
    tutor_profiles ||--o{ tutor_documents : "uploads"
    tutor_profiles ||--o{ tutor_availability : "weekly windows"
    tutor_profiles ||--o{ tutor_time_off : "days off"
    tutor_profiles ||--o{ bookings : "is booked"
    tutor_profiles ||--o{ payouts : "earns"
    bookings ||--o{ payments : "paid by"
    bookings ||--o| reviews : "reviewed once"
    bookings ||--o| payouts : "one payout"
    bookings ||--o{ messages : "discussed in"
    payments ||--o{ payment_events : "callbacks"
    payments ||--o{ reconciliation_items : "needs manual action"

    users { uuid id PK
            text email "unique, case-insensitive"
            text password_hash "bcrypt"
            user_role role
            bool is_active }
    tutor_profiles { uuid user_id PK_FK
            int hourly_rate
            text timezone
            bool is_verified
            numeric rating_avg }
    bookings { uuid id PK
            uuid student_id FK
            uuid tutor_id FK
            timestamptz starts_at
            timestamptz ends_at
            booking_status status
            timestamptz tutor_accepted_at
            timestamptz expires_at
            text client_request_key "unique per student" }
    payments { uuid id PK
            uuid booking_id FK
            int amount
            payment_status status
            text provider_tx_id "unique" }
    payment_events { text provider_event_id PK "deduplication" }
    payouts { uuid id PK
            uuid booking_id "unique" }
    reviews { uuid id PK
            uuid booking_id "unique"
            smallint rating "1..5" }
```

**Main elements and the integrity rules they carry**

| Rule | Mechanism | Requirement |
|---|---|---|
| No overlapping active bookings for one tutor | `EXCLUDE USING gist (tutor_id WITH =, tstzrange(starts_at, ends_at, '[)') WITH &&) WHERE status IN ('pending','confirmed')` (needs `btree_gist`) | NFR-07, FR-09 |
| Adjacent lessons are allowed | half-open range `[)` | FR-09 |
| Retried request creates one booking | `UNIQUE (student_id, client_request_key)` | FR-09 |
| One successful payment per booking | partial unique index `payments_one_success_per_booking` | NFR-07, FR-11 |
| Repeated provider callback has no effect | `payment_events.provider_event_id` primary key | FR-11 |
| One review and one payout per booking | `UNIQUE (booking_id)` | FR-12, FR-16 |
| Rejection always has a reason | `CHECK (status <> 'rejected' OR decision_reason IS NOT NULL)` | FR-06 |

**Design reason.** The overlap rule lives in the database, not only in application code, so concurrent requests cannot
bypass it (proved by test P-02, 20 repetitions of 50 parallel requests).

**Alternatives considered.** Application-level locking or `SELECT ... FOR UPDATE` on a calendar row — rejected because it
needs every code path to cooperate; a Redis lock — rejected as an extra moving part for the MVP.

**Limitation.** A pending hold keeps the slot until `expires_at`; expired holds are released lazily on the next request for
that tutor and by a one-minute job.
