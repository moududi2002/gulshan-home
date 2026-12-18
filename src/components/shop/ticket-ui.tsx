import { CheckCircle2, Clock, MessageCircle, TriangleAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatDateTime } from "@/lib/dhaka-time";
import { cn } from "@/lib/utils";

type Status = "open" | "in_progress" | "pending_customer" | "escalated" | "resolved" | "closed";

const CUSTOMER_LABEL: Record<Status, string> = {
  open: "Waiting for our team",
  in_progress: "We are on it",
  pending_customer: "Waiting for your reply",
  escalated: "With a senior team member",
  resolved: "Resolved",
  closed: "Closed",
};
const STAFF_LABEL: Record<Status, string> = {
  open: "Open",
  in_progress: "In progress",
  pending_customer: "Waiting for customer",
  escalated: "Escalated",
  resolved: "Resolved",
  closed: "Closed",
};

/** Ticket status as text plus icon (never colour alone). */
export function TicketStatusBadge({ status, staff = false }: { status: string; staff?: boolean }) {
  const s = status as Status;
  const tone =
    s === "resolved" || s === "closed"
      ? "success"
      : s === "pending_customer"
        ? "warning"
        : s === "escalated"
          ? "danger"
          : "info";
  const Icon =
    tone === "success"
      ? CheckCircle2
      : tone === "warning"
        ? MessageCircle
        : tone === "danger"
          ? TriangleAlert
          : Clock;
  return (
    <Badge tone={tone}>
      <Icon aria-hidden="true" />
      {(staff ? STAFF_LABEL : CUSTOMER_LABEL)[s] ?? status}
    </Badge>
  );
}

export type ThreadMessage = {
  id: string;
  body: string;
  createdAt: Date | string;
  fromCustomer: boolean;
  isInternal?: boolean;
  authorName?: string | null;
};

/** The conversation, oldest first. Customer messages sit on the right in the customer's view. */
export function TicketThread({ messages, staff = false }: { messages: ThreadMessage[]; staff?: boolean }) {
  return (
    <ol className="space-y-3">
      {messages.map((m) => {
        const mine = staff ? !m.fromCustomer : m.fromCustomer;
        const who = m.fromCustomer
          ? staff
            ? "Customer"
            : "You"
          : staff
            ? (m.authorName ?? "Staff")
            : "Gulshan Home support";
        return (
          <li key={m.id} className={cn("flex", mine ? "justify-end" : "justify-start")}>
            <div
              className={cn(
                "max-w-[85%] rounded-lg border p-4",
                m.isInternal
                  ? "border-dashed border-saffron-500 bg-saffron-100"
                  : mine
                    ? "border-green-100 bg-green-50"
                    : "border-stone-200 bg-white",
              )}
            >
              <p className="text-caption text-ink-600">
                <span className="font-medium text-ink-900">{who}</span>
                {m.isInternal ? " · internal note" : ""} · {formatDateTime(m.createdAt)}
              </p>
              <p className="mt-1 text-body break-words whitespace-pre-line">{m.body}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
