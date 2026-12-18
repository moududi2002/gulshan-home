import { getConfiguredSmsSender, type SmsSender } from "../auth/sms";
import type { Database } from "../db/client";
import type { EmailSender } from "../integrations/smtp";
import { deliverQueuedEmail, getConfiguredEmailSender } from "../notify/email";
import { deliverQueuedSms } from "../notify/sms";
import {
  getPaystationGateway,
  type PaystationGateway,
  reconcilePaystationPayments,
} from "../modules/payments/paystation.service";
import { pruneExpiredGuestCarts } from "../modules/cart/cart.service";
import { pruneTracking } from "../modules/delivery/tracking.service";
import { expireUnpaidOrders } from "../modules/orders/transition.service";
import { expireSubstitutions } from "../modules/sourcing/substitution.service";
import { dispatchOutbox, releaseStuck } from "./outbox";

export type WorkerDeps = {
  sms: SmsSender | null;
  paystation: PaystationGateway | null;
  email?: EmailSender | null;
};

/** Gateways from the environment (tests pass their own). */
export function workerDepsFromEnv(): WorkerDeps {
  return {
    sms: getConfiguredSmsSender(),
    paystation: getPaystationGateway(),
    email: getConfiguredEmailSender(),
  };
}

/** One pass of every background job. Each job is safe to run again or on several workers. */
export async function runTick(db: Database, now = new Date(), deps: WorkerDeps = workerDepsFromEnv()) {
  const result: Record<string, unknown> = {};
  const jobs: [string, () => Promise<unknown>][] = [
    ["releasedStuck", () => releaseStuck(db, now)],
    ["expiredSubstitutions", () => expireSubstitutions(db, now)],
    // Ask the gateway about open payments first, so a paid order is never timed out.
    ["reconciledPayments", () => reconcilePaystationPayments(db, deps.paystation, now)],
    ["expiredUnpaidOrders", () => expireUnpaidOrders(db, now)],
    ["outbox", () => dispatchOutbox(db, now)],
    // After the outbox, so messages queued by this pass go out in the same pass.
    ["sms", () => deliverQueuedSms(db, deps.sms, now)],
    ["email", () => deliverQueuedEmail(db, deps.email ?? null, now)],
  ];
  for (const [name, job] of jobs) {
    try {
      result[name] = await job();
    } catch (err) {
      // One broken job must not stop the others.
      result[name] = { error: err instanceof Error ? err.message : String(err) };
    }
  }
  return result;
}

/** Slow housekeeping, run every few minutes. */
export async function runHousekeeping(db: Database, now = new Date()) {
  return {
    prunedGuestCarts: await pruneExpiredGuestCarts(db, now),
    prunedTrackingPoints: await pruneTracking(db, now),
  };
}
