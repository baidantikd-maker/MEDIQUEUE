# MediQueue (Know your slot. Know your queue. Know your time.)

> **Team RADIANS** · RCC Institute of Information Technology  
> Real-time consultation queue visibility layer for clinics, doctors, and patients.

---

## 🚀 Overview

MediQueue eliminates waiting room anxiety and overcrowding through a live, event-driven queue tracking system:
- **Patients** choose a concern for specialty routing, book through a verified clinic with automatic doctor assignment or select a verified doctor and slot, then follow their request, token, and live queue ETA.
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
│   │   ├── App.tsx                  # Session and role-based app routing
│   │   └── main.tsx
│   ├── package.json
│   ├── vite.config.ts
│   └── tsconfig.json
│
├── server/                     # Express & Socket.IO Backend
│   ├── src/
│   │   ├── queueEngine.ts      # Prisma-backed queue transactions and ETA calculations
│   │   ├── server.ts           # REST endpoints (/api/v1) & Socket.IO rooms
│   │   ├── auth.ts             # JWT authentication and role enforcement
│   │   ├── lib/
│   │   │   ├── prisma.ts       # Shared Prisma singleton and pool settings
│   │   │   └── retryDatabase.ts # Retry handling for transient DB errors
│   │   └── types.ts            # Data contracts
│     ├── prisma/
│     │   ├── schema.prisma     # PostgreSQL data model
│     │   ├── migrations/       # Database migrations
│     │   └── seed.ts           # Demo users, clinics, queues, and tokens
│   ├── package.json
│   └── tsconfig.json
│
└── package.json                # Root orchestrator
```

---

## ⚡ How to Run

### 1. Start the Backend Server
```bash
cd server
npm install
npm run dev
# Server will run on http://localhost:5000 with REST API & Socket.IO
```

### 2. Start the Vite + React Client
```bash
cd client
npm install
npm run dev
# Client will launch on http://localhost:5173
```

### 3. Or Run Both Concurrently from Root
```bash
npm run dev
```

---

## 🔐 Authentication API (demo)

The backend exposes patient OTP login and separate staff/admin password login under `/api/v1/auth`:

- `POST /patient/login` with `{ "phone": "+91..." }`, then `POST /patient/verify-otp` with the phone and demo OTP `123456`.
- `POST /staff/login` with email and password.
- `POST /admin/login` with email and password.
- `GET /me` with `Authorization: Bearer <token>` to inspect a valid session.

Set a unique, random `JWT_SECRET` of at least 32 characters in `server/.env`; the server refuses to start with a missing or placeholder secret. For local demos only, set `DEMO_MODE=true`; this enables the fixed patient OTP `123456` and seeded staff password `password123`. The admin email is `admin@mediqueue.local`; other seed emails are listed in `server/prisma/seed.ts`. With `DEMO_MODE=false`, the mock OTP and seeded password are rejected, and seeding removes demo password hashes.

Protected doctor discovery, booking, queue REST endpoints, and Socket.IO queue rooms require a valid session and role. Patient snapshots omit other patients' identifying details. Clinics, doctors, slots, queues, and tokens are persisted in PostgreSQL through Prisma. Booking capacity checks, request decisions, token assignment, and queue actions use database transactions.

Patient booking uses `GET /api/v1/clinics?specialty=`, `GET /api/v1/doctors?name=&specialty=`, and `POST /api/v1/bookings`. Clinics default to `autoAccept=true`, which assigns a token immediately; with `autoAccept=false`, the booking remains `REQUESTED` until a verified doctor or receptionist accepts or rejects it. Requests and token updates are delivered over authenticated Socket.IO rooms. Staff use `GET /api/v1/requests?doctorId=`, `POST /api/v1/requests/:id/accept`, and `POST /api/v1/requests/:id/reject`.

For Supabase, set `DATABASE_URL` to the shared **Session Pooler** URI (port `5432`), not the direct database URI. The Prisma singleton applies `connection_limit=5`, `pool_timeout=30`, and `connect_timeout=30`. `GET /health` checks the database with `SELECT 1` and returns `503` if it is unavailable.

The client uses the Vite proxy when `VITE_API_URL` is unset. Set `VITE_API_URL` to the backend origin (without `/api/v1`) for deployed builds.

## 🧪 Validated Features

1. **Verified clinic and doctor discovery:** Routes concerns to a specialty and lists verified facilities and doctors with upcoming slot capacity.
2. **Atomic appointment requests:** Counts requested and accepted bookings against capacity; auto-accept clinics issue a token immediately, while staff accept/reject requests at manual-approval clinics.
3. **Live Queue Tracking & Dynamic ETA:** Live position tracker updating automatically when the doctor takes action.
4. **Doctor Console:** Call Next, Skip No-show, Complete Consultation, and Pause Queue with instant broadcasts.
5. **Receptionist Walk-in Management:** Rapid token creation (`W-xxx`) integrated directly into the live waiting sequence.
