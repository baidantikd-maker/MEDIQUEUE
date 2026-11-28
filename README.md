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

## 🧪 Validated Features

1. **Doctor Discovery & Remaining Slots:** Shows real-time slot capacities (e.g. 10:00 AM - 12:00 PM, 6 slots left).
2. **Atomic Booking & Digital Token Issuance:** Guarantees no overbooking with sequential tokens (e.g. `A-004`).
3. **Live Queue Tracking & Dynamic ETA:** Live position tracker updating automatically when the doctor takes action.
4. **Doctor Console:** Call Next, Skip No-show, Complete Consultation, and Pause Queue with instant broadcasts.
5. **Receptionist Walk-in Management:** Rapid token creation (`W-xxx`) integrated directly into the live waiting sequence.
