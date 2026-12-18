import Link from "next/link";
import { notFound } from "next/navigation";
import { ReplyForm } from "@/components/shop/support-forms";
import { TicketStatusBadge, TicketThread } from "@/components/shop/ticket-ui";
import { formatDateTime } from "@/lib/dhaka-time";
import { cn } from "@/lib/utils";
import { can } from "@/server/auth/authorize";
import { isAppError } from "@/server/http/errors";
import { idParam } from "@/server/modules/catalog/catalog.schema";
import {
  TICKET_CATEGORIES,
  TICKET_STATUSES,
  type TicketCategory,
} from "@/server/modules/support/support.schema";
import { getTicket, listTickets } from "@/server/modules/support/support.service";
import { param } from "@/server/web/page-params";
import { requireStaff } from "@/server/web/staff-context";
import { TicketControls } from "./ticket-actions";

/** The support desk is served on two panels: the support desk itself and operations (managers). */
export type DeskSurface = "support" | "ops";
const BASE: Record<DeskSurface, { page: string; api: string }> = {
  support: { page: "/support", api: "/api/v1/support/tickets" },
  ops: { page: "/ops/support", api: "/api/v1/ops/support/tickets" },
};

const FILTERS: { status: string; label: string }[] = [
  { status: "active", label: "Needs action" },
  { status: "open", label: "Open" },
  { status: "pending_customer", label: "Waiting for customer" },
  { status: "escalated", label: "Escalated" },
  { status: "resolved", label: "Resolved" },
  { status: "closed", label: "Closed" },
];

const PRIORITY_TEXT: Record<string, string> = {
  urgent: "text-danger-600 font-semibold",
  high: "text-warning-600 font-medium",
  normal: "text-ink-600",
  low: "text-ink-600",
};

function NoAccess() {
  return <p className="mt-4 text-body text-ink-600">Your role does not handle support requests.</p>;
}

export async function TicketList({
  surface,
  searchParams,
}: {
  surface: DeskSurface;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const { db, principal } = await requireStaff(surface);
  if (!can(principal, "support:manage")) return <NoAccess />;
  const raw = param(sp.status);
  const status = (TICKET_STATUSES as readonly string[]).includes(raw ?? "")
    ? (raw as (typeof TICKET_STATUSES)[number])
    : "active";
  const q = param(sp.q)?.slice(0, 60) || undefined;
  const { items } = await listTickets(db, principal, { status, q });
  const base = BASE[surface].page;
  return (
    <>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <nav aria-label="Filter by status" className="flex gap-2 overflow-x-auto pb-1">
          {FILTERS.map((f) => {
            const on = f.status === status;
            return (
              <Link
                key={f.status}
                href={f.status === "active" ? base : `${base}?status=${f.status}`}
                aria-current={on ? "true" : undefined}
                className={cn(
                  "flex min-h-11 shrink-0 items-center rounded-full border px-3 text-body-sm",
                  on
                    ? "border-green-700 bg-green-700 text-white"
                    : "border-stone-200 bg-white hover:border-green-300",
                )}
              >
                {f.label}
              </Link>
            );
          })}
        </nav>
        <form action={base} className="ml-auto flex gap-2" role="search">
          {status !== "active" ? <input type="hidden" name="status" value={status} /> : null}
          <label className="sr-only" htmlFor="ticket-q">
            Search requests
          </label>
          <input
            id="ticket-q"
            name="q"
            defaultValue={q}
            placeholder="Ticket, order no. or phone"
            className="h-11 w-64 rounded-sm border border-stone-200 bg-white px-3 text-body outline-none focus:border-green-600 focus:outline-2 focus:outline-offset-0 focus:outline-green-600 focus:outline-solid"
          />
          <button
            type="submit"
            className="h-11 rounded-md border border-stone-200 bg-white px-4 text-body-sm font-medium hover:border-green-300"
          >
            Search
          </button>
        </form>
      </div>
      {items.length === 0 ? (
        <p className="mt-6 rounded-lg border border-dashed border-stone-400 bg-white p-8 text-center text-ink-600">
          No requests here.
        </p>
      ) : (
        <ul className="mt-4 divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white">
          {items.map((t) => (
            <li key={t.id}>
              <Link
                href={`${base}/tickets/${t.id}`}
                className="flex flex-wrap items-center justify-between gap-3 p-4 hover:bg-green-50"
              >
                <div className="min-w-0">
                  <p className="truncate text-body font-medium">{t.subject}</p>
                  <p className="text-body-sm text-ink-600 tabular-nums">
                    {t.ticketNo} · {TICKET_CATEGORIES[t.category as TicketCategory] ?? t.category}
                    {t.orderNo ? ` · ${t.orderNo}` : ""} · opened {formatDateTime(t.createdAt)}
                  </p>
                </div>
                <div className="flex items-center gap-3 text-body-sm">
                  <span className={PRIORITY_TEXT[t.priority]}>{t.priority}</span>
                  {t.escalationLevel ? <span>L{t.escalationLevel}</span> : null}
                  <TicketStatusBadge status={t.status} staff />
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export async function TicketDetail({
  surface,
  params,
}: {
  surface: DeskSurface;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { db, principal } = await requireStaff(surface);
  if (!can(principal, "support:manage")) return <NoAccess />;
  if (!idParam.safeParse(id).success) notFound();
  const { ticket: t, messages } = await getTicket(db, principal, id).catch((e) => {
    if (isAppError(e) && e.code === "not_found") notFound();
    throw e;
  });
  const { page, api } = BASE[surface];
  const orderHref =
    t.orderId && can(principal, "order:read") && surface === "ops" ? `/ops/orders/${t.orderId}` : null;
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <div className="min-w-0">
        <p className="text-body-sm text-ink-600">
          <Link href={page} className="inline-flex min-h-11 items-center hover:underline">
            Requests
          </Link>{" "}
          / {t.ticketNo}
        </p>
        <h1 className="text-h2 font-semibold">{t.subject}</h1>
        <div className="mt-2 flex flex-wrap items-center gap-3 text-body-sm text-ink-600">
          <TicketStatusBadge status={t.status} staff />
          <span>{TICKET_CATEGORIES[t.category as TicketCategory] ?? t.category}</span>
          <span>opened {formatDateTime(t.createdAt)}</span>
        </div>
        <div className="mt-6">
          <TicketThread messages={messages} staff />
        </div>
        {t.status !== "closed" ? (
          <div className="mt-6 rounded-lg border border-stone-200 bg-white p-4">
            <ReplyForm endpoint={`${api}/${t.id}/messages`} label="Reply" allowInternal />
            <p className="mt-2 text-caption text-ink-600">
              A reply (not an internal note) sends the customer an SMS.
            </p>
          </div>
        ) : null}
      </div>
      <aside className="space-y-4">
        <section aria-labelledby="cust" className="rounded-lg border border-stone-200 bg-white p-4">
          <h2 id="cust" className="text-body font-semibold">
            Customer
          </h2>
          <p className="mt-1 text-body">{t.customerName ?? "No name given"}</p>
          {t.customerPhone ? (
            <a
              href={`tel:${t.customerPhone}`}
              className="inline-flex min-h-11 items-center text-body text-green-700 tabular-nums underline"
            >
              {t.customerPhone}
            </a>
          ) : null}
          {t.orderNo ? (
            <p className="mt-2 text-body-sm">
              Order{" "}
              {orderHref ? (
                <Link href={orderHref} className="text-green-700 underline">
                  {t.orderNo}
                </Link>
              ) : (
                <span className="tabular-nums">{t.orderNo}</span>
              )}
              {t.orderStatus ? ` · ${t.orderStatus.replaceAll("_", " ")}` : ""}
            </p>
          ) : null}
        </section>
        <section aria-labelledby="handle" className="rounded-lg border border-stone-200 bg-white p-4">
          <h2 id="handle" className="mb-3 text-body font-semibold">
            Handle
          </h2>
          <TicketControls
            apiBase={`${api}/${t.id}`}
            status={t.status}
            priority={t.priority}
            escalationLevel={t.escalationLevel}
          />
        </section>
      </aside>
    </div>
  );
}
