# DoctorConnect AI

A responsive MERN-style healthcare directory and appointment manager built for the final project.

## Problem
Patients can struggle to find an appropriate doctor and keep track of visits. DoctorConnect AI provides a searchable doctor directory, appointment management, and AI-powered general specialty guidance.

## Audience
Patients and families looking for a doctor or organizing consultations.

## Features
- Signup/login with bcrypt password hashing and JWT.
- Doctor directory with create, read, update, delete.
- Appointments with create, read, update, delete; records are scoped to the signed-in user.
- AI specialty guidance through Cloudflare Workers AI. It is informational, not a diagnosis or prescription.
- Responsive React interface.

## Stack
React + Vite, Hono on Cloudflare Workers, MongoDB Atlas, Cloudflare Workers AI.

## Setup
Backend: cd server; npm install; copy .dev.vars.example to .dev.vars; fill in MONGODB_URI and JWT_SECRET; npm run dev.
Frontend: cd client; npm install; copy .env.example to .env; set VITE_API_URL=http://localhost:8787; npm run dev.

## Deployment
Deploy server with Wrangler after adding MONGODB_URI and JWT_SECRET as Worker secrets and setting ALLOWED_ORIGIN. Deploy client to Cloudflare Pages or Vercel with root client, build command npm run build, output dist, and VITE_API_URL set to the Worker URL.

## Important deployment note
Verify MongoDB Node-driver outbound TLS/socket compatibility in the Cloudflare Workers runtime for your account before claiming production readiness. Add real screenshots and deployed URLs before submission. Never commit secrets.

## Viva
Passwords are hashed with bcryptjs. JWTs authenticate protected routes. Hono validates input and accesses MongoDB collections. The AI route asks Workers AI for general specialty guidance and includes emergency/safety instructions.

Medical disclaimer: for emergencies seek immediate local emergency care. AI output can be wrong and must not replace a qualified clinician.
