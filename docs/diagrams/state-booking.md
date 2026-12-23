# State diagram: booking lifecycle

**Purpose.** Document the allowed transitions; the guards are pure functions in
[`booking-rules.ts`](../../backend/src/bookings/booking-rules.ts) covered by unit tests.

```mermaid
stateDiagram-v2
    [*] --> pending: student requests slot (hold until tutor deadline)
    pending --> pending: tutor accepts (sets tutor_accepted_at, 15 min to pay)
    pending --> confirmed: verified successful payment (amount and currency match)
    pending --> cancelled: tutor declines / student cancels / deadline passed (expired)
    confirmed --> cancelled: either party cancels before start (payment → refund_pending)
    confirmed --> completed: tutor completes after end time (payout created once)
    cancelled --> [*]
    completed --> [*]
```

**Notes.** `pending` and `confirmed` occupy the tutor's calendar (exclusion constraint); `cancelled` and `completed` do not
block new requests. A successful payment arriving for a cancelled/expired booking never revives it; it is routed to the
reconciliation list (see the sequence diagram).
