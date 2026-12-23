# Sequence: booking request, acceptance and sandbox payment

**Purpose.** Show the order of interactions of the riskiest scenario (FR-09 – FR-11) including timeouts and repeated callbacks.

```mermaid
sequenceDiagram
    autonumber
    actor S as Student
    participant API as TutorGo API
    participant DB as PostgreSQL
    participant PP as Payment provider (sandbox)
    actor T as Tutor

    S->>API: POST /bookings (tutorId, start, clientRequestKey)
    API->>DB: release expired holds; check availability, time off
    API->>DB: INSERT booking (status=pending, expires_at=now+24h)
    alt slot overlaps an active booking
        DB-->>API: exclusion violation
        API-->>S: 409 slot already taken
    else free
        API-->>S: 201 pending
        API->>DB: notification for tutor
    end

    T->>API: POST /bookings/{id}/accept
    API->>DB: tutor_accepted_at=now, expires_at=now+15min (status stays pending)
    API->>DB: notification for student

    S->>API: POST /payments/checkout
    API->>DB: INSERT payment (pending) — reused if already pending
    API-->>S: paymentId, amount

    S->>PP: pay (sandbox: POST /payments/{id}/sandbox-pay)
    PP->>API: POST /payments/webhook (body + X-Signature HMAC-SHA256)
    API->>API: verify signature on raw body
    alt invalid signature
        API-->>PP: 401, nothing written
    else valid
        API->>DB: BEGIN; INSERT payment_events (event id)
        alt event id already seen
            API-->>PP: 200 duplicate (no side effects)
        else new event
            API->>DB: lock booking, then payment
            alt booking still payable and amount matches
                API->>DB: payment=success, booking=confirmed, meeting link disclosed
                API->>DB: notifications for both users
            else cancelled / expired / amount mismatch
                API->>DB: payment=refund_pending + reconciliation item
            end
            API-->>PP: 200 outcome
        end
        API->>DB: COMMIT
    end

    Note over API,DB: Background job every minute: pending bookings past expires_at → cancelled (reason "expired"), both users notified
```

**Why this design.** Acceptance does **not** confirm the booking; only a verified payment does (docs/06-requirements.md).
Callbacks are authenticated by signature over the raw body, deduplicated by provider event id inside the same transaction as
their effect, and locks are always taken in the order booking → payment to avoid deadlocks.

**Alternatives.** Confirm on acceptance and charge later (rejected: unpaid confirmed lessons); redirect-based checkout with
return-URL confirmation (rejected: return URLs can be forged — only signed server-to-server events are trusted).

**Limitations.** The provider is a sandbox adapter; real PSP onboarding, refunds and settlement are out of scope.
