# API reference

Machine-readable OpenAPI: [`api/openapi.json`](api/openapi.json) (regenerate with `npm run openapi -- ../docs/api/openapi.json`
in `backend/`); live Swagger UI at `http://localhost:3000/docs`. All bodies are JSON except document upload (`multipart/form-data`, field `file`).
Protected endpoints need `Authorization: Bearer <accessToken>`. Errors: `{ "statusCode", "message" }`; validation errors list the offending fields.

| Area | Endpoint | Role | Notes |
|---|---|---|---|
| Auth | `POST /auth/register` | public | role `student` or `tutor` only |
| | `POST /auth/login` | public | returns `accessToken`, `refreshToken`, `user`; rate-limited |
| | `POST /auth/refresh`, `POST /auth/logout` | public (token in body) | refresh token is single-use (rotated) |
| | `GET /auth/me` | any | |
| Catalog | `GET /subjects` | public | |
| | `GET /tutors` | public | filters `subject, minPrice, maxPrice, minRating, format, verifiedOnly, availableOn, page, pageSize` |
| | `GET /tutors/:id`, `GET /tutors/:id/slots?from&to&duration` | public | slots limited to 31 days |
| Tutor | `GET/PUT /tutor/me/profile`, `PUT /tutor/me/subjects` | tutor | |
| | `GET/PUT /tutor/me/availability`, `GET/POST /tutor/me/time-off`, `DELETE /tutor/me/time-off/:id` | tutor | |
| | `GET/POST /tutor/me/documents`, `GET /tutor/me/payouts` | tutor | upload: PDF/JPEG/PNG ≤ 10 MB |
| Bookings | `POST /bookings` | student | `clientRequestKey` makes retries idempotent; `409` if slot taken |
| | `GET /bookings`, `GET /bookings/:id` | participant | `404` for non-participants |
| | `POST /bookings/:id/accept\|decline\|complete` | tutor | |
| | `POST /bookings/:id/cancel` | participant | reason required |
| | `POST /bookings/:id/review` | student | completed bookings only, once |
| | `GET/POST /bookings/:id/messages` | participant | |
| Payments | `POST /payments/checkout` | student | accepted, unexpired bookings only |
| | `POST /payments/:id/sandbox-pay` | student | only if `PAYMENT_SANDBOX_ENABLED=true` |
| | `POST /payments/webhook` | provider | HMAC-SHA256 of raw body in `X-Signature` |
| Misc | `GET/PUT/DELETE /favorites…`, `GET /notifications`, `POST /notifications/:id/read`, `GET /health` | | |
| Admin | `GET /admin/documents`, `POST /admin/documents/:id/review` | admin | rejection needs `reason` |
| | `GET /admin/users`, `POST /admin/users/:id/(de)activate`, `POST /admin/reviews/:id/hide` | admin | audited |
| | `GET /admin/reconciliation`, `GET /admin/audit-log`, `POST /admin/payouts/:id/advance` | admin | |
