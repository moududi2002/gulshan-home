# Gulshan Home

Hyperlocal groceries and daily essentials delivery for Gulshan 1, Gulshan 2 and Banani, Dhaka.

- Product requirements and architecture: [`docs/PRD.md`](docs/PRD.md)
- Architecture decisions: [`docs/adr/`](docs/adr/)
- Project rules for Claude: [`.claude/skills/`](.claude/skills/)

## Stack

Next.js (App Router) · TypeScript · Tailwind CSS v4 · Lucide · Vitest · (coming next) Drizzle ORM + PostgreSQL, Zod, Playwright.

## Getting started

Requirements: Node.js 22+ and pnpm 10 (`corepack enable`).

```bash
pnpm install
cp .env.example .env.local
pnpm dev            # http://localhost:3000
```

Design tokens and base components can be reviewed at `/styleguide` (not indexed).

## Scripts

| Command          | What it does                 |
| ---------------- | ---------------------------- |
| `pnpm dev`       | Start the development server |
| `pnpm build`     | Production build             |
| `pnpm lint`      | ESLint                       |
| `pnpm typecheck` | TypeScript check             |
| `pnpm test`      | Unit tests (Vitest)          |
| `pnpm format`    | Format with Prettier         |

## Rules that matter

- Money is integer paisa everywhere. Format only at display time with `formatPaisa`.
- Use design tokens only (see `src/app/globals.css`). Tailwind's default palette is disabled on purpose.
- Never commit secrets. Only `.env.example` is tracked.
