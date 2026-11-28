# MediQueue (Know your slot. Know your queue. Know your time.)

> **Team RADIANS** · RCC Institute of Information Technology  
> Real-time consultation queue visibility layer for clinics, doctors, and patients.

---

## 🚀 Overview

MediQueue eliminates waiting room anxiety and overcrowding through a live, event-driven queue tracking system:
- **Patients** discover doctors, view real-time remaining slots, book slots, receive instant digital tokens, track their live queue position, and see dynamic Estimated Waiting Times (ETA).
- **Doctors** manage their live consultation flow with one-click actions: **Call Next**, **Start Consultation**, **Mark Complete**, **Skip / No-Show**, and **Pause/Resume Queue**.
- **Receptionists** issue walk-in tokens (`W-xxx`) that immediately integrate into the active queue sequence without disrupting booked patients.
- **Queue Engine** dynamically updates wait times: $\text{ETA} = \text{Patients Ahead} \times \text{Average Duration}$, broadcasting live sync updates across all connected devices in $<100\text{ ms}$.

---

## 🛠️ Tech Stack

- **Frontend:** React 19, Vite, TypeScript, Tailwind CSS v4, Lucide React icons, Socket.IO Client.
- **Backend:** Node.js, Express.js REST API (`/api/v1`), Socket.IO Gateway.
- **Database Architecture:** PostgreSQL Schema (Prisma ORM) with atomic capacity locking and queue persistence.

---

## 📦 Directory Structure

```text
MediQueue1/
├── client/                     # Vite + React 19 Frontend PWA
│   ├── src/
│   │   ├── components/
│   │   │   ├── PatientView.tsx      # Doctor selection, live remaining slots, booking
│   │   │   ├── QueueTracker.tsx     # Real-time digital token card, ETA, alerts
│   │   │   ├── DoctorDashboard.tsx  # Call next, complete, skip, pause/resume
│   │   │   └── ReceptionistView.tsx # Front desk walk-in token generation
│   │   ├── hooks/
│   │   │   └── useQueueSocket.ts    # Socket.IO subscription and reconnection logic
│   │   ├── types.ts                 # Full domain and queue state definitions
│   │   ├── App.tsx                  # Global navigation and role switching tabs
│   │   └── main.tsx
│   ├── package.json
│   ├── vite.config.ts
│   └── tsconfig.json
│
├── server/                     # Express & Socket.IO Backend
│   ├── src/
│   │   ├── db.ts               # In-memory persistent database store & seed data
│   │   ├── queueEngine.ts      # Queue state machine, atomic booking, ETA calculations
│   │   ├── server.ts           # REST endpoints (/api/v1) & Socket.IO rooms
│   │   └── types.ts            # Data contracts
│   ├── package.json
│   └── tsconfig.json
│
└── package.json                # Root orchestrator
```

---

## ⚡ How to Run

### 1. Configure the database and authentication secret

Copy `server/.env.example` to `server/.env`. Set a PostgreSQL `DATABASE_URL` and a unique random `JWT_SECRET` containing at least 32 characters. For a local demo only, set `DEMO_MODE=true`.

### 2. Install, migrate, and seed

```bash
cd MEDIQUEUE
npm install
npm run db:generate
npm run db:migrate
npm run db:seed
npm run dev
```

The Vite client runs at `http://localhost:5173`; the API and Socket.IO server run at `http://localhost:5000`. To check database connectivity, open `http://localhost:5000/health`.

For a local demo, seeded staff password is `password123`; patient OTP is `123456`. The seeded administrator is `admin@mediqueue.local`. Demo credentials and the fixed OTP must not be used in production. Real patient SMS delivery requires configuring an OTP provider; without `DEMO_MODE=true`, the server does not expose the demo OTP.

For Supabase, use the Session Pooler connection URI (port 5432) in `DATABASE_URL`. Set `VITE_API_URL` to the backend origin only when the client and server are deployed separately; local development uses the Vite proxy.

### Rebuild after changing the Prisma schema

```bash
npm run db:generate
npm run db:migrate
npm run build
```

### Feature status

The active client uses server-side JWT sessions and Prisma/PostgreSQL for patient booking, staff queue actions, booking requests, admin clinic/doctor review, and live token tracking. Admin approvals update the records that control patient discovery and staff access. The waiting-room display is available inside a verified staff session and only shows token numbers, never patient names or contact details.

The client includes phone OTP sign-in, doctor staff registration with pending verification, doctor/receptionist login, admin login, clinic/doctor search by concern, appointment requests and cancellation, patient booking history, live queue ETA and turn alerts, walk-in tokens, call/start/complete/skip/pause operations, and staff-only waiting-room display. Receptionist accounts are provisioned by clinic administration; self-registration is disabled by the backend.

Admin review is database-backed. Clinic approval is required before a doctor profile attached to that clinic can be approved. The admin assigns the doctor's first future date, hours, and capacity; approval and schedule creation are one database transaction. The admin queue and review APIs require an authenticated administrator role.

The API exposes `/health`, `/api/v1/auth/*`, `/api/v1/clinics`, `/api/v1/doctors`, `/api/v1/bookings`, `/api/v1/requests`, `/api/v1/queues`, and `/api/v1/admin/registrations` routes. Queue mutations and snapshots are scoped to the authenticated patient/staff account, and Socket.IO connections require a valid JWT.

See [INTEGRATION_GUIDE.md](INTEGRATION_GUIDE.md) for the feature walkthrough, route list, role behavior, and troubleshooting notes.
