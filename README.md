# Gulshan Home

Hyperlocal groceries and daily essentials delivery for Gulshan 1, Gulshan 2 and Banani, Dhaka.

- Product requirements and architecture: [`docs/PRD.md`](docs/PRD.md)
- Architecture decisions: [`docs/adr/`](docs/adr/)
- Project rules for Claude: [`.claude/skills/`](.claude/skills/)

## Stack

Next.js (App Router) · TypeScript · Tailwind CSS v4 · Lucide · Motion · Vitest · Playwright · PostgreSQL 16 + Drizzle ORM · Zod.

## Getting started

Requirements: Node.js 22+ and pnpm 10 (`corepack enable`).

```bash
pnpm install
cp .env.example .env.local   # then set DATABASE_URL and MIGRATION_DATABASE_URL
pnpm db:migrate              # create tables
pnpm db:seed                 # roles, zones, categories, settings, launch pricing
pnpm dev                     # http://localhost:3000
```

PostgreSQL 16 is required. For the app's least-privilege database role see `scripts/db/app-role.sql`; schema decisions are in [`docs/adr/0002-database-schema.md`](docs/adr/0002-database-schema.md).

Design tokens and base components can be reviewed at `/styleguide` (not indexed).

## Scripts

| Command            | What it does                                                                                                             |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| `pnpm dev`         | Start the development server                                                                                             |
| `pnpm build`       | Production build                                                                                                         |
| `pnpm lint`        | ESLint                                                                                                                   |
| `pnpm typecheck`   | TypeScript check                                                                                                         |
| `pnpm test`        | Unit tests (Vitest)                                                                                                      |
| `pnpm format`      | Format with Prettier                                                                                                     |
| `pnpm db:generate` | New migration from schema changes                                                                                        |
| `pnpm db:migrate`  | Apply migrations                                                                                                         |
| `pnpm db:seed`     | Insert reference data (idempotent)                                                                                       |
| `pnpm test:db`     | Database integration tests (needs `TEST_DATABASE_URL`, a database whose name contains `test`)                            |
| `pnpm e2e`         | Browser journeys with Playwright (needs `E2E_DATABASE_URL`, a database whose name contains `e2e` or `test`; it is reset) |

### End-to-end tests

`pnpm e2e` resets the e2e database (migrations, reference data, demo catalogue and staff), starts `next dev` on port 3200 and runs the journeys in `e2e/`: sign-in, shopping, a full Cash on Delivery order through ops, store and rider, security checks, accessibility (axe) and layout at 360 to 1440 px. Put `E2E_DATABASE_URL` in `.env.e2e.local`. Browsers: `pnpm exec playwright install chromium` once. Results and traces go to `e2e/.output/`.

## Rules that matter

- Money is integer paisa everywhere. Format only at display time with `formatPaisa`.
- Fees, thresholds and rider pay live in versioned config tables, never in code ([`docs/financial-configuration.md`](docs/financial-configuration.md)).
- Never edit an applied migration. Change `src/server/db/schema/`, run `pnpm db:generate`, commit the SQL.
- Use design tokens only (see `src/app/globals.css`). Tailwind's default palette is disabled on purpose.
- Never commit secrets. Only `.env.example` is tracked.

## Deployment

Production runbook (Bangla): [docs/deployment.md](docs/deployment.md). PM2 config in `ecosystem.config.cjs`, Nginx, scripts and env templates in `deploy/`. Health check: `GET /api/health`.
