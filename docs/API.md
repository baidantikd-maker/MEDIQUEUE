# MediQueue API

The REST API is served under `/api/v1`, except for `GET /health`. Protected routes use
`Authorization: Bearer <JWT>`. Routes marked **public** do not require a token; if a
token is sent, it is ignored by those routes.

## Health

| Method | Path | Access |
| --- | --- | --- |
| `GET` | `/health` | Public; checks database connectivity |

Returns `200` with `{ "status": "ok", "database": "connected" }`, or `503` if the database is unavailable.

## Authentication

| Method | Path | Access |
| --- | --- | --- |
| `POST` | `/api/v1/auth/patient/login` | Public; demo OTP delivery |
| `POST` | `/api/v1/auth/patient/verify-otp` | Public; demo OTP verification |
| `POST` | `/api/v1/auth/patient/register` | Public |
| `POST` | `/api/v1/auth/doctor/register` | Public; creates a pending doctor registration |
| `POST` | `/api/v1/auth/login` | Public; patient or staff password login |
| `POST` | `/api/v1/auth/staff/login` | Public |
| `POST` | `/api/v1/auth/admin/login` | Public |
| `POST` | `/api/v1/auth/staff/register` | Public |
| `GET` | `/api/v1/auth/me` | Authenticated |

## Public discovery

These endpoints are rate limited to 300 requests per IP per 60 seconds by default.

| Method | Path | Query parameters |
| --- | --- | --- |
| `GET` | `/api/v1/doctors` | `name`, `specialty`, `clinicId`, `city` |
| `GET` | `/api/v1/doctors/:doctorId` | — |
| `GET` | `/api/v1/clinics` | `specialty`, `city` |

Only verified doctors in verified clinics are returned. Doctor discovery responses include
`doctorId`, `queueId`, availability/queue summary fields, and a clinic summary. They omit
email, phone, password hashes, and registration numbers. A current-day queue is created when
needed, so verified doctors have a `queueId`.

## Patient bookings

| Method | Path | Access |
| --- | --- | --- |
| `GET` | `/api/v1/doctors/:doctorId/availability` | Patient |
| `POST` | `/api/v1/bookings` | Patient |
| `GET` | `/api/v1/bookings/me` | Patient; returns only the caller's bookings |
| `POST` | `/api/v1/bookings/:id/cancel` | Patient; caller's booking only |

`POST /api/v1/bookings` accepts `concern` (`Fever/Cold`, `Skin`, `Tooth pain`,
`Child's health`, or `Other`), `mode` (`HOSPITAL` or `DOCTOR`), and the applicable
`clinicId`, `doctorId`, and `slotId`.

Booking and queue-token responses include `displayCode`. It is the same formatted code as
the compatibility `token` field: booked tokens use `A-` (for example `A-024`) and walk-ins
use `W-` (for example `W-005`). A booking request that has not yet been accepted has a
`null` code until a number is assigned.

## Doctor availability

| Method | Path | Access |
| --- | --- | --- |
| `POST` | `/api/v1/doctors/me/availability` | Verified doctor; creates slots from the submitted interval |

`POST /api/v1/doctors/me/availability` accepts an ISO date and timezone-qualified ISO
`startTime`/`endTime`, plus integer `slotMinutes` (5-240) and `capacity` (1-100). The interval
must be in the future, fit within one calendar day, divide evenly into slots, and not overlap
existing availability for that doctor. The date portion of both timestamps must match `date`.
The response includes the created slots and that date's `queueId`.

## Booking requests

| Method | Path | Access |
| --- | --- | --- |
| `GET` | `/api/v1/requests?doctorId=:doctorId` | Verified doctor or receptionist managing that doctor |
| `POST` | `/api/v1/requests/:id/accept` | Verified doctor or receptionist managing that doctor |
| `POST` | `/api/v1/requests/:id/reject` | Verified doctor or receptionist managing that doctor; optional `{ "reason": "..." }` |

## Admin verification

All routes require an ADMIN bearer token.

| Method | Path |
| --- | --- |
| `GET` | `/api/v1/admin/pending` |
| `POST` | `/api/v1/admin/clinics/:id/verify` |
| `POST` | `/api/v1/admin/doctors/:id/verify` |

Verification requests use `{ "approve": boolean, "reason"?: string }`. The response includes
`verificationStatus`, `verifiedById`, `verifiedAt`, and `rejectionReason`. Approving a doctor
also idempotently creates their current-day queue and returns its `queueId`.

## Queues

Queue reads and actions use the queue's actual ID, not a doctor ID.

| Method | Path | Access |
| --- | --- | --- |
| `GET` | `/api/v1/queues/:queueId?token=:displayCode` | Patient with their token; or verified queue manager |
| `POST` | `/api/v1/queues/:queueId/call-next` | Verified doctor or receptionist managing the queue |
| `POST` | `/api/v1/queues/:queueId/entries/:entryId/start` | Verified doctor or receptionist managing the queue |
| `POST` | `/api/v1/queues/:queueId/entries/:entryId/complete` | Verified doctor or receptionist managing the queue |
| `POST` | `/api/v1/queues/:queueId/entries/:entryId/skip` | Verified doctor or receptionist managing the queue |
| `POST` | `/api/v1/queues/:queueId/pause` | Verified doctor or receptionist managing the queue |
| `POST` | `/api/v1/queues/:queueId/walk-ins` | Verified doctor or receptionist managing the queue |

The pause endpoint accepts `{ "paused": boolean, "reason"?: string }`. The walk-in endpoint
accepts `{ "patientName": string, "patientPhone"?: string }`.

## Rate limits and CORS

Authentication routes default to 10 requests per IP per 60 seconds; successes and failures
count together. Public reads default to 300 requests per IP per 60 seconds. Configure these
limits with `AUTH_RATE_LIMIT_WINDOW_MS`, `AUTH_RATE_LIMIT_MAX`,
`PUBLIC_RATE_LIMIT_WINDOW_MS`, and `PUBLIC_RATE_LIMIT_MAX`. Browser origins are controlled by
the comma-separated `CORS_ORIGINS` environment variable; requests without an `Origin` header
are allowed.

## Socket.IO

Socket.IO uses the same allowed origins and requires a JWT in the handshake auth object:
`{ "token": "<JWT>" }`. Clients join an authorized queue with `queue:join` and
`{ "queueId": "<queueId>", "token": "<displayCode>" }`; staff queue joins omit `token`.
The server emits queue snapshots/updates and turn-approaching notifications to authorized
rooms.
