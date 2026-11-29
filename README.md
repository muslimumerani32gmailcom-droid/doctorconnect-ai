# DoctorConnect AI — Smart Online Doctor Finder

A responsive healthcare directory and appointment manager with an AI specialty-guidance feature.

## Problem statement
Patients and families can find it difficult to identify a suitable medical specialist and keep track of consultation requests. DoctorConnect AI brings doctor discovery, appointment organization, and basic care-navigation guidance into one accessible application.

## Who it helps
Patients and families who want to browse doctor profiles, request appointments, and understand which type of specialist they may want to consult.

## Solution and features
- Account signup and login with bcryptjs password hashing and JWT authentication.
- Public searchable doctor directory, with authenticated create, read, update, and delete operations.
- Appointment create, read, update, and delete operations, scoped to the authenticated account.
- Input validation and readable API errors.
- AI specialty guidance powered by Cloudflare Workers AI.
- Responsive React interface for desktop and mobile.

**Collections:** `users` (authentication), `doctors` (full CRUD), and `appointments` (full CRUD). The assignment's two required CRUD collections are doctors and appointments.

## Tech stack
- Frontend: React, Vite, React Router, Lucide icons, CSS.
- Backend: Node.js-compatible Hono application on Cloudflare Workers.
- Database: MongoDB Atlas.
- AI: Cloudflare Workers AI model `@cf/meta/llama-3.1-8b-instruct`.

## AI feature
The signed-in user enters a short description of a health concern. The API sends it to Workers AI with instructions to suggest relevant medical specialties in cautious, plain language. The prompt prohibits diagnosis and prescriptions and directs possible emergency symptoms to immediate emergency care. The output is informational only and can be inaccurate; it is not a substitute for a qualified clinician.

## Screenshots
Add screenshots of the running/deployed application before final submission. Suggested captures: landing page, doctor directory, appointment manager, AI guidance result, mobile layout.

## Live links
- Frontend: **Not deployed yet**
- Backend API: **Not deployed yet**
- GitHub: https://github.com/muslimumerani32gmailcom-droid/doctorconnect-ai

## Run locally
Requirements: Node.js 20+, npm, a MongoDB Atlas database, and a Cloudflare account with Workers AI access.

### 1. Backend
```bash
cd server
npm install
cp .dev.vars.example .dev.vars
```
Edit `.dev.vars` and set a real Atlas connection string and a long random JWT secret, then:
```bash
npm run dev
```
The local API normally runs at `http://localhost:8787`.

### 2. Frontend
In a second terminal:
```bash
cd client
npm install
cp .env.example .env
npm run dev
```
Set `VITE_API_URL=http://localhost:8787` in `.env`. Open the Vite URL printed in the terminal.

## Environment variables
Backend:
- `MONGODB_URI` — Atlas connection string (secret).
- `JWT_SECRET` — long random signing secret (secret).
- `ALLOWED_ORIGIN` — exact frontend origin for CORS.
- `AI` — Cloudflare Workers AI binding configured in `server/wrangler.toml`.

Frontend:
- `VITE_API_URL` — backend API base URL.

Never commit `.env`, `.dev.vars`, credentials, or production secrets. The committed example files contain placeholders only.

## Deploy
### Cloudflare Workers API
From `server/`:
```bash
npm install
npx wrangler login
npx wrangler secret put MONGODB_URI
npx wrangler secret put JWT_SECRET
npm run deploy
```
Set the Worker variable `ALLOWED_ORIGIN` to the exact deployed frontend origin. The AI binding is declared in `wrangler.toml`.

### Frontend on Cloudflare Pages or Vercel
- Project/root directory: `client`
- Build command: `npm run build`
- Output directory: `dist`
- Environment variable: `VITE_API_URL=https://YOUR-WORKER.workers.dev`
- Redeploy after setting the environment variable.

**Important runtime check:** before relying on the deployed API, test MongoDB connectivity from your actual Cloudflare Worker deployment. MongoDB's Node driver requires compatible outbound TLS/socket behavior; verify this in the current Workers runtime and account. A successful local connection alone does not prove the Worker can connect to Atlas.

## API routes
- `GET /health`
- `POST /api/auth/signup`
- `POST /api/auth/login`
- `GET /api/auth/me` (JWT)
- `GET /api/doctors`
- `POST /api/doctors`, `PUT /api/doctors/:id`, `DELETE /api/doctors/:id` (JWT)
- `GET /api/appointments`, `POST /api/appointments`, `PUT /api/appointments/:id`, `DELETE /api/appointments/:id` (JWT)
- `POST /api/ai/specialty` (JWT)

## Viva preparation
- Passwords are hashed with bcryptjs and are not stored in plaintext.
- The API signs JWTs after successful signup/login; protected routes verify the Bearer token.
- Hono routes validate inputs before database writes.
- Appointment queries and mutations include the authenticated user's ID to prevent cross-account access.
- The AI endpoint sends the symptom description to Workers AI with a safety-focused prompt and returns general specialty guidance.

## Medical disclaimer
DoctorConnect AI is an academic demonstration, not a clinical service. AI output is not medical advice, diagnosis, or treatment. For emergencies, contact local emergency services or visit an emergency department immediately.
