# MediQueue integrated app guide

`MEDIQUEUE/` is now the app to install and run. Its active client, server, Prisma schema, migrations, and seed data use one root npm workspace and one root lockfile. The sibling `MEDIQUEUE-anupam/MEDIQUEUE-anupam/` is only a preserved source reference; do not run the two copies together against the same ports.

## Start locally

1. Install Node.js and PostgreSQL, then open a terminal in `MEDIQUEUE/`.
2. Copy `server/.env.example` to `server/.env`. Fill in a reachable PostgreSQL `DATABASE_URL` and a unique random `JWT_SECRET` with at least 32 characters. Set `DEMO_MODE=true` only for a local demo.
3. Run:

   ```bash
   npm install
   npm run db:generate
   npm run db:migrate
   npm run db:seed
   npm run dev
   ```

4. Open `http://localhost:5173`. The backend health endpoint is `http://localhost:5000/health`.

For Supabase, use the Session Pooler connection string on port 5432. `npm run db:migrate` creates/updates the schema; `npm run db:seed` inserts or refreshes the demo administrator, clinic, staff, queue, slots, and example patients/tokens. The seed is idempotent for its fixed demo records.

## Roles and feature walkthrough

### Patient

- Create an account using your name, phone number, and a password of at least eight characters, then sign in with your phone number and password. Patient phone ownership is not verified by SMS.
- Browse verified clinics/doctors based on a concern, choose hospital routing or a particular doctor, and inspect future slot capacity.
- Submit a booking. Clinics configured for auto-accept assign a queue token; manual-approval clinics leave it pending until staff act.
- Cancel a pending or accepted booking, see saved bookings after reload, and open the live tracker from an accepted token.
- Track queue position/ETA and receive authenticated live updates and turn-approaching alerts. The patient snapshot filters out other patients' identifying details.

### Doctor and receptionist

- Doctors can submit a registration with their name, email, phone, specialty, medical registration number, and clinic details. Their account and clinic stay unavailable to patients until an administrator verifies them.
- Doctors and receptionists sign in with email/password. Receptionist accounts are provisioned by a clinic administrator; public self-registration is deliberately rejected by the API.
- Verified staff can review appointment requests, accept/reject them, call the next patient, start a consultation, complete or skip an entry, pause/resume the queue, and add walk-ins.
- The staff-only waiting-room display subscribes to the same live queue but shows token numbers only; it hides patient names and phone numbers.

### Administrator

- Sign in with an administrator account.
- Review pending clinics and doctors in the database-backed verification screen. A clinic must be verified before a doctor attached to it can be approved.
- Doctor approval requires an initial future date, opening/closing time, and slot capacity. Approval and creation of that doctor’s first queue/availability slot run in one database transaction, so an approved new doctor is bookable immediately.
- Approval changes the records used by patient discovery and staff authorization. The previous browser-local application list is no longer used by the active app.

## API and live events

- Auth: `POST /api/v1/auth/patient/register`, `POST /api/v1/auth/patient/login`, `POST /api/v1/auth/staff/login`, `POST /api/v1/auth/admin/login`, `POST /api/v1/auth/staff/register`, `GET /api/v1/auth/me`.
- Discovery: `GET /api/v1/clinics`, `GET /api/v1/doctors`, `GET /api/v1/doctors/:doctorId/availability`.
- Booking: `GET /api/v1/bookings/mine`, `POST /api/v1/bookings`, `POST /api/v1/bookings/:id/cancel`.
- Staff requests: `GET /api/v1/requests`, `POST /api/v1/requests/:id/accept`, `POST /api/v1/requests/:id/reject`.
- Queues: `GET /api/v1/queues/:queueId`, `POST /api/v1/queues/:queueId/call-next`, `POST /api/v1/queues/:queueId/entries/:entryId/start`, `/complete`, `/skip`, `POST /api/v1/queues/:queueId/pause`, `POST /api/v1/queues/:queueId/walk-ins`.
- Admin: `GET /api/v1/admin/registrations`, `POST /api/v1/admin/clinics/:id/review`, `POST /api/v1/admin/doctors/:id/review` (doctor approval includes the initial schedule).
- Health: `GET /health` checks PostgreSQL and returns `503` if the database is unavailable.

REST calls and Socket.IO handshake carry the user's JWT. Server middleware checks role, verification state, patient ownership, and staff clinic/doctor access before allowing protected operations. Socket clients join scoped user, clinic, doctor, patient, or queue rooms.

## Demo accounts and production notes

With `DEMO_MODE=true`, the seeded staff/admin password is `password123`; the seeded admin email is `admin@mediqueue.local`. The seeded doctor and receptionist emails are `dr.sen@apollo.com`, `dr.mukherjee@apollo.com`, and `reception@apollo.com`. `DEMO_MODE` controls demo staff passwords. Patient phone numbers are not verified, so password enrollment does not prove phone ownership. Set a strong private JWT secret and `DEMO_MODE=false` before deploying.

## Troubleshooting

- `JWT_SECRET` startup error: set a non-placeholder random value of 32+ characters in `server/.env`.
- `/health` returns 503 or the server cannot connect: check PostgreSQL is running, the `DATABASE_URL` credentials are URL-encoded, and the database accepts connections. For Supabase, use its Session Pooler URI.
- Prisma types are missing or the schema changed: run `npm run db:generate`, then `npm run db:migrate`, then `npm run build` from `MEDIQUEUE/`.
- Patient discovery is empty: the clinic and doctor must both be verified and the doctor must have future slots. Seed demo records with `npm run db:seed`.
- Staff queue says no queue is configured: check the authenticated account is linked to a clinic/doctor and that the seed or clinic setup created a queue for today.
- Vite cannot reach the API: keep both processes running via `npm run dev`; check the backend port 5000 and client proxy in `client/vite.config.ts`. For a deployed split setup, set `VITE_API_URL` to the backend origin.

## Build

```bash
npm run build
```

This builds the Vite/TypeScript client and then type-checks the Express/Prisma server. Run `npm run db:generate` once after a fresh install before building the backend.
