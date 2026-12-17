# ADR 0001 — Foundation stack

- Status: accepted
- Date: 2026-12-17

## Decision

Single Next.js (App Router) application as a modular monolith, with a separate background worker process added later. TypeScript strict mode, Tailwind CSS v4 with the Gulshan Home tokens as the only palette, Lucide icons, Vitest for unit tests, pnpm as package manager. Drizzle ORM with PostgreSQL is the data layer (added in Phase 3).

## Why

- One codebase for customer, admin, operations, store and rider surfaces keeps the team small and deployment simple (one VPS, Nginx + PM2).
- Domain modules under `src/server/modules/` keep business logic separable if a module must become its own service later.
- Drizzle was chosen over Prisma because row locks (`SELECT ... FOR UPDATE`), CHECK constraints and partial indexes are needed for orders and stock, and are first-class in Drizzle.
- Tailwind's default colours, radii and shadows are reset so only design tokens can be used.

## Consequences

- New UI must use tokens from `src/app/globals.css`; a missing token is added to the design-system skill first.
- Next.js 16 ships its own docs in `node_modules/next/dist/docs/`; check them before using new APIs.
