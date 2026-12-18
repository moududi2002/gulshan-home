/**
 * Background worker: outbox delivery, SMS, payment checks, approval and payment timeouts,
 * cart cleanup.
 * Usage: pnpm worker   (run one or more copies next to the web app, e.g. under PM2)
 * Stops cleanly on SIGINT / SIGTERM after the current pass.
 */
import { existsSync } from "node:fs";
import { closeDb, getDb } from "../src/server/db/client";
import { runHousekeeping, runTick, workerDepsFromEnv } from "../src/server/worker/jobs";

const TICK_MS = Number(process.env.WORKER_TICK_MS ?? 5_000);
const HOUSEKEEPING_MS = 10 * 60_000;

/** True when a pass did something (any count above zero) or reported an error. */
const busy = (v: unknown): boolean =>
  typeof v === "number"
    ? v > 0
    : typeof v === "string"
      ? true
      : v !== null && typeof v === "object" && Object.values(v).some(busy);

async function main() {
  if (!process.env.DATABASE_URL && existsSync(".env.local")) process.loadEnvFile(".env.local");
  const db = getDb();
  // Read once: a missing or invalid gateway setting stops the worker at start, not mid-run.
  const deps = workerDepsFromEnv();
  let stopping = false;
  const stop = () => {
    stopping = true;
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);

  let lastHousekeeping = 0;
  console.log(`worker started (tick ${TICK_MS} ms)`);
  while (!stopping) {
    const started = Date.now();
    const tick = await runTick(db, new Date(), deps);
    if (started - lastHousekeeping >= HOUSEKEEPING_MS) {
      lastHousekeeping = started;
      try {
        Object.assign(tick, await runHousekeeping(db));
      } catch (err) {
        tick.housekeeping = { error: err instanceof Error ? err.message : String(err) };
      }
    }
    if (busy(tick)) {
      console.log(new Date().toISOString(), JSON.stringify(tick));
    }
    const wait = Math.max(0, TICK_MS - (Date.now() - started));
    await new Promise((r) => setTimeout(r, wait));
  }
  await closeDb();
  console.log("worker stopped");
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
